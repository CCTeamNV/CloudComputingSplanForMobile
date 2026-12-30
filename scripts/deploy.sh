#!/usr/bin/env bash
# Sets up or updates the whole app in the AWS account of the current credentials; safe to run again.
# Usage: scripts/deploy.sh [dev|prod]     (default: dev; Terraform asks before it changes anything)
set -euo pipefail

ENV=${1:-dev}
[[ "$ENV" == dev || "$ENV" == prod ]] || { echo "usage: scripts/deploy.sh [dev|prod]" >&2; exit 1; }
cd "$(dirname "$0")/.."
export AWS_REGION=eu-central-1

for tool in node npm terraform aws curl; do
  command -v "$tool" >/dev/null || { echo "$tool is missing, see Setup in README.md" >&2; exit 1; }
done
ACCOUNT=$(aws sts get-caller-identity --query Account --output text) ||
  { echo "No valid AWS credentials: sign in first (e.g. aws login)" >&2; exit 1; }
echo "==> Deploying $ENV to AWS account $ACCOUNT ($AWS_REGION)"

# Asked first, so the run does not stop at the seed after minutes of deploying.
SEED_PASSWORD=${SEED_PASSWORD:-$(sed -n 's/^SEED_PASSWORD=//p' .env 2>/dev/null || true)}
if [[ -z "$SEED_PASSWORD" ]]; then
  read -rsp "Password for the demo users (min. 12 chars, upper and lower case, digit): " SEED_PASSWORD
  echo
fi
[[ ${#SEED_PASSWORD} -ge 12 && "$SEED_PASSWORD" =~ [[:lower:]] && "$SEED_PASSWORD" =~ [[:upper:]] && "$SEED_PASSWORD" =~ [[:digit:]] ]] ||
  { echo "Password too weak: min. 12 chars, upper and lower case, digit" >&2; exit 1; }

echo "==> Building"
npm ci
npm run build -w backend
npm run build -w frontend

STATE_BUCKET="splan-tfstate-$ACCOUNT"
if ! aws s3api head-bucket --bucket "$STATE_BUCKET" >/dev/null 2>&1 ||
  ! aws sns get-topic-attributes --topic-arn "arn:aws:sns:$AWS_REGION:$ACCOUNT:splan-alerts" >/dev/null 2>&1; then
  echo "==> Bootstrap: state bucket, budget, alarm topic"
  terraform -chdir=infra/bootstrap init -input=false
  # No CI roles: they would give this GitHub repo admin access to the account.
  terraform -chdir=infra/bootstrap apply -var github_subject_prefix=
fi

echo "==> Infrastructure"
terraform -chdir="infra/envs/$ENV" init -input=false -reconfigure -backend-config="bucket=$STATE_BUCKET"
terraform -chdir="infra/envs/$ENV" apply

echo "==> Frontend"
scripts/upload-frontend.sh "$ENV"

echo "==> Demo data"
SEED_PASSWORD="$SEED_PASSWORD" npm run seed -- --env "$ENV"

API_URL=$(terraform -chdir="infra/envs/$ENV" output -raw api_url)
APP_URL=$(terraform -chdir="infra/envs/$ENV" output -raw frontend_url)
curl --fail --silent --show-error --retry 3 -o /dev/null "$API_URL/health"
curl --fail --silent --show-error --retry 3 -o /dev/null "$APP_URL/config.json"
echo
echo "Done: $APP_URL"
echo "Sign in as admin@loadtest.example.com, dozent.beispiel@loadtest.example.com or k6-001@loadtest.example.com"
echo "with the demo password."
