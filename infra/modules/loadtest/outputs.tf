# Read by scripts/loadtest.sh
output "repository_url" {
  value = aws_ecr_repository.k6.repository_url
}

output "cluster" {
  value = aws_ecs_cluster.this.name
}

output "task_definition" {
  value = aws_ecs_task_definition.k6.family
}

output "subnet_ids" {
  value = aws_subnet.public[*].id
}

output "security_group_id" {
  value = aws_security_group.k6.id
}

output "log_group" {
  value = aws_cloudwatch_log_group.k6.name
}
