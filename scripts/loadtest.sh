#!/usr/bin/env bash
# Builds the k6 image, pushes it to ECR and starts N Fargate tasks against dev (#28).
# Usage: scripts/loadtest.sh <tasks> [script.js]     e.g. scripts/loadtest.sh 3
# Needs: AWS credentials for the reference account, Docker, jq; `terraform init` in infra/envs/dev.
set -euo pipefail

TASKS=${1:?usage: scripts/loadtest.sh <tasks> [script.js]}
SCRIPT=${2:-smoke.js}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
[[ -f "$ROOT/loadtest/$SCRIPT" ]] || { echo "loadtest/$SCRIPT not found" >&2; exit 1; }

tf() { terraform -chdir="$ROOT/infra/envs/dev" output "$@"; }
LT=$(tf -json loadtest)
[[ "$LT" != null ]] || { echo "no loadtest module in this account (reference account only)" >&2; exit 1; }
get() { jq -r "$1" <<<"$LT"; }
REPO=$(get .repository_url)

aws ecr get-login-password | docker login --username AWS --password-stdin "${REPO%%/*}"
docker build --platform linux/arm64 -t "$REPO:latest" "$ROOT/loadtest"
docker push "$REPO:latest"

OVERRIDES=$(jq -n --arg script "$SCRIPT" --arg api "$(tf -raw api_url)" --arg web "$(tf -raw frontend_url)" \
  --arg tasks "$TASKS" '{containerOverrides: [{name: "k6", command: [$script], environment: [
    {name: "API_URL", value: $api}, {name: "FRONTEND_URL", value: $web}, {name: "TASKS", value: $tasks}]}]}')
NETWORK="awsvpcConfiguration={subnets=[$(get '.subnet_ids | join(",")')],securityGroups=[$(get .security_group_id)],assignPublicIp=ENABLED}"

# run-task starts at most 10 tasks per call.
for ((left = TASKS; left > 0; left -= 10)); do
  aws ecs run-task --cluster "$(get .cluster)" --task-definition "$(get .task_definition)" --launch-type FARGATE \
    --count $((left < 10 ? left : 10)) --network-configuration "$NETWORK" --overrides "$OVERRIDES" \
    --query 'tasks[].taskArn' --output text
done

echo "Started $TASKS task(s) with $SCRIPT. Follow the output:"
echo "  aws logs tail $(get .log_group) --follow --since 5m"
