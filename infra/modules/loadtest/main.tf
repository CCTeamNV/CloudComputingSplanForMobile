# k6 load generator on Fargate, only running during a test (ADR 0002).
# Idle cost: none except ECR storage. No NAT gateway, no load balancer: tasks get a public IP in a public subnet.

data "aws_region" "current" {}

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  prefix = "splan-${var.env}-loadtest"
}

# --- Network: public subnets only, egress to the internet (API, CloudFront, Cognito, ECR) ---

resource "aws_vpc" "this" {
  cidr_block           = "10.50.0.0/16"
  enable_dns_hostnames = true
  tags                 = { Name = local.prefix }
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = local.prefix }
}

resource "aws_subnet" "public" {
  count = 2

  vpc_id                  = aws_vpc.this.id
  cidr_block              = cidrsubnet(aws_vpc.this.cidr_block, 8, count.index)
  availability_zone       = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = true
  tags                    = { Name = "${local.prefix}-public-${count.index}" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = { Name = local.prefix }
}

resource "aws_route_table_association" "public" {
  count = 2

  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# No inbound rules: k6 only calls out.
resource "aws_security_group" "k6" {
  name        = local.prefix
  description = "k6 tasks: outbound HTTPS only"
  vpc_id      = aws_vpc.this.id

  egress {
    description = "HTTPS to API Gateway, CloudFront, Cognito and ECR"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# --- Image ---

resource "aws_ecr_repository" "k6" {
  name                 = local.prefix
  image_tag_mutability = "MUTABLE" # scripts/loadtest.sh pushes :latest
  force_delete         = true      # terraform destroy removes the images too
}

resource "aws_ecr_lifecycle_policy" "k6" {
  repository = aws_ecr_repository.k6.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 3 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 3 }
      action       = { type = "expire" }
    }]
  })
}

# --- ECS ---

resource "aws_ecs_cluster" "this" {
  name = local.prefix
}

resource "aws_cloudwatch_log_group" "k6" {
  name              = "/ecs/${local.prefix}"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "ecs_tasks_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Execution role: pull the image and write logs. There is no task role: k6 itself needs no AWS permissions.
resource "aws_iam_role" "execution" {
  name               = "${local.prefix}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

data "aws_iam_policy_document" "execution" {
  statement {
    # GetAuthorizationToken has no resource-level permissions.
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    actions   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
    resources = [aws_ecr_repository.k6.arn]
  }
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.k6.arn}:*"]
  }
}

resource "aws_iam_role_policy" "execution" {
  name   = "ecr-pull-and-logs"
  role   = aws_iam_role.execution.id
  policy = data.aws_iam_policy_document.execution.json
}

resource "aws_ecs_task_definition" "k6" {
  family                   = local.prefix
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = aws_iam_role.execution.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64" # Graviton: cheaper per vCPU; the image is built for arm64
  }

  # Script and target come from run-task overrides (scripts/loadtest.sh).
  container_definitions = jsonencode([{
    name      = "k6"
    image     = "${aws_ecr_repository.k6.repository_url}:latest"
    essential = true
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.k6.name
        awslogs-region        = data.aws_region.current.region
        awslogs-stream-prefix = "k6"
      }
    }
  }])
}
