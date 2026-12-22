#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

INFRA=../infrastructure
BUCKET=$(terraform -chdir="$INFRA" output -raw editor_page_bucket_name)
DIST_ID=$(terraform -chdir="$INFRA" output -raw editor_distribution_id)
POOL_ID=$(terraform -chdir="$INFRA" output -raw editor_user_pool_id)
CLIENT_ID=$(terraform -chdir="$INFRA" output -raw editor_user_pool_client_id)

echo "==> Installing"
yarn install --frozen-lockfile

echo "==> Building"
VITE_USER_POOL_ID="$POOL_ID" VITE_USER_POOL_CLIENT_ID="$CLIENT_ID" yarn build

echo "==> Syncing to s3://$BUCKET"
aws s3 sync dist/ "s3://$BUCKET/" --delete

# index.html names the hashed bundles: it must never be served stale.
echo "==> Setting Cache-Control on index.html"
aws s3 cp dist/index.html "s3://$BUCKET/index.html" \
  --cache-control "no-cache" \
  --content-type "text/html; charset=utf-8"

echo "==> Invalidating CloudFront /* on $DIST_ID"
aws cloudfront create-invalidation \
  --distribution-id "$DIST_ID" \
  --paths "/*" \
  --output text > /dev/null

echo "==> Done: $(terraform -chdir="$INFRA" output -raw editor_url)"
