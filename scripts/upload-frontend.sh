#!/usr/bin/env bash
# Uploads frontend/dist to the bucket of one environment. Used by CI and scripts/deploy.sh.
# Usage: scripts/upload-frontend.sh dev|prod     (needs `npm run build -w frontend` and an applied environment)
set -euo pipefail

ENV=${1:?usage: scripts/upload-frontend.sh dev|prod}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
DIST="$ROOT/frontend/dist"
BUCKET=$(terraform -chdir="$ROOT/infra/envs/$ENV" output -raw frontend_bucket)

# config.json stays as written by Terraform. shortcut: no --delete, old hashed assets stay so open tabs keep working; clean up if the bucket grows.
# shortcut: icons in public/ are unhashed but cached as immutable; give them a new name if they change.
aws s3 sync "$DIST" "s3://$BUCKET" --exclude config.json --exclude index.html \
  --exclude manifest.webmanifest --exclude sw.js --exclude push-sw.js --exclude registerSW.js \
  --cache-control "public,max-age=31536000,immutable"
aws s3 cp "$DIST/index.html" "s3://$BUCKET/index.html" --cache-control "no-cache"
# Service worker (#35): unhashed names; cached as immutable, clients would never get a new app version.
for f in push-sw.js sw.js registerSW.js; do
  aws s3 cp "$DIST/$f" "s3://$BUCKET/$f" --cache-control "no-cache"
done
# Unhashed name: must not be cached as immutable; S3 does not know the type of .webmanifest.
aws s3 cp "$DIST/manifest.webmanifest" "s3://$BUCKET/manifest.webmanifest" \
  --cache-control "no-cache" --content-type "application/manifest+json"
