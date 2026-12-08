terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
    tls = {
      source  = "hashicorp/tls"
      version = "~> 4.0"
    }
  }

  # Bucket is account-specific (splan-tfstate-<account-id>), passed at init: see README.
  backend "s3" {
    key          = "envs/dev/terraform.tfstate"
    region       = "eu-central-1"
    use_lockfile = true
  }
}

provider "aws" {
  region = "eu-central-1"

  default_tags {
    tags = {
      Project     = "splan"
      Environment = "dev"
      ManagedBy   = "terraform"
    }
  }
}

# Raised only for a load test run (#30): terraform apply -var throttle_rate_limit=2000 -var throttle_burst_limit=4000,
# then apply again without -var (or the next CI deploy) restores the default.
variable "throttle_rate_limit" {
  type    = number
  default = 200
}

variable "throttle_burst_limit" {
  type    = number
  default = 400
}

module "app" {
  source = "../../modules/app"

  env = "dev"
  # loadtest.example.com: k6 users, seeded without mail (M4 runs against dev).
  allowed_email_domains = ["hs-heilbronn.de", "loadtest.example.com"]
  throttle_rate_limit   = var.throttle_rate_limit
  throttle_burst_limit  = var.throttle_burst_limit
  local_dev             = true
  loadtest_client       = true # k6 logs in with USER_PASSWORD_AUTH (#29)
}

output "api_url" {
  value = module.app.api_url
}

output "frontend_url" {
  value = module.app.frontend_url
}

output "frontend_bucket" {
  value = module.app.frontend_bucket
}

output "table_name" {
  value = module.app.table_name
}

output "user_pool_id" {
  value = module.app.user_pool_id
}

output "loadtest_client_id" {
  value = module.app.loadtest_client_id
}

output "dashboard_url" {
  value = module.app.dashboard_url
}

# k6 load generator (#28), only in the reference account (ADR 0012); load tests run against dev.
data "aws_caller_identity" "current" {}

module "loadtest" {
  source = "../../modules/loadtest"
  count  = data.aws_caller_identity.current.account_id == "048861330600" ? 1 : 0

  env = "dev"
}

# Read by scripts/loadtest.sh; null in other accounts.
output "loadtest" {
  value = one(module.loadtest[*])
}

# Resources moved into modules/app (#24); keeps the existing dev resources instead of recreating them.
moved {
  from = module.api
  to   = module.app.module.api
}
moved {
  from = module.auth
  to   = module.app.module.auth
}
moved {
  from = module.data
  to   = module.app.module.data
}
moved {
  from = module.frontend
  to   = module.app.module.frontend
}
moved {
  from = module.monitoring
  to   = module.app.module.monitoring
}
