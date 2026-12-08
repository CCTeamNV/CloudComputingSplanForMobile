variable "env" {
  description = "Environment the load test targets; used in resource names."
  type        = string
}

variable "cpu" {
  description = "Fargate vCPU units per k6 task (1024 = 1 vCPU)."
  type        = number
  default     = 2048
}

variable "memory" {
  description = "Fargate memory per k6 task in MiB; k6 needs roughly 1-2 MiB per VU."
  type        = number
  default     = 4096
}

variable "log_retention_days" {
  description = "Retention of the k6 output (summary per task)."
  type        = number
  default     = 30
}
