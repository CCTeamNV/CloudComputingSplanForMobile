#!/usr/bin/env bash
# Builds the k6 image, pushes it to ECR and starts N Fargate tasks against dev (#28).
# Usage: scripts/loadtest.sh <tasks> [script.js]     e.g. scripts/loadtest.sh 3
#        PEAK_VUS=2000 USERS=10 scripts/loadtest.sh 4 semesterstart.js   (PEAK_VUS is split across the tasks)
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

# Test user password from the environment or .env (read, not sourced).
SEED_PASSWORD=${SEED_PASSWORD:-$(sed -n 's/^SEED_PASSWORD=//p' "$ROOT/.env" 2>/dev/null || true)}

aws ecr get-login-password | docker login --username AWS --password-stdin "${REPO%%/*}"
docker build --platform linux/arm64 -t "$REPO:latest" "$ROOT/loadtest"
docker push "$REPO:latest"

# shortcut: the password travels as a run-task override, visible to account admins in DescribeTasks; it only opens
# seeded test users in dev. Move it to SSM (secrets in the task definition) if real accounts are ever used.
overrides() { jq -n --arg script "$SCRIPT" '{containerOverrides: [{name: "k6", command: [$script],
  environment: ($ARGS.named | del(.script) | to_entries | map(select(.value != "")) | map({name: .key, value}))}]}' \
  --arg API_URL "$(tf -raw api_url)" --arg FRONTEND_URL "$(tf -raw frontend_url)" --arg TASKS "$TASKS" \
  --arg COGNITO_CLIENT_ID "$(tf -raw loadtest_client_id)" --arg SEED_PASSWORD "$SEED_PASSWORD" \
  --arg USERS "${USERS:-}" --arg PEAK_VUS "${PEAK_VUS:-}" --arg RAMP "${RAMP:-}" --arg HOLD "${HOLD:-}" \
  --arg SPIKE_FACTOR "${SPIKE_FACTOR:-}" --arg TASK_INDEX "$1"; }
NETWORK="awsvpcConfiguration={subnets=[$(get '.subnet_ids | join(",")')],securityGroups=[$(get .security_group_id)],assignPublicIp=ENABLED}"

# One run-task call per task: each gets its TASK_INDEX, so the tasks split the test users instead of sharing them.
for ((i = 0; i < TASKS; i++)); do
  aws ecs run-task --cluster "$(get .cluster)" --task-definition "$(get .task_definition)" --launch-type FARGATE \
    --network-configuration "$NETWORK" --overrides "$(overrides "$i")" --query 'tasks[].taskArn' --output text
done

echo "Started $TASKS task(s) with $SCRIPT. Follow the output:"
echo "  aws logs tail $(get .log_group) --follow --since 5m"
