#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

BUCKET=$(terraform -chdir=../infrastructure output -raw bucket_name)
DIST_ID=$(terraform -chdir=../infrastructure output -raw cloudfront_distribution_id)
# The CMS lives on a second distribution over the same bucket, so a change to
# public/cms/** is invisible until THAT one is invalidated too. Its default
# behavior uses CachingOptimized (24h TTL), which is long enough for a stale
# sign-in page to look like a failed deploy.
CMS_DIST_ID=$(terraform -chdir=../infrastructure output -raw cms_distribution_id)

echo "==> Building"
yarn build

# Nothing is sent to data/: the user replaces and deletes those files through the
# editing page, and this computer's copies would bring back or overwrite them.
# One file at a time goes there, with scripts/upload-file.sh.

# A single sync of the pages: HTML, Astro CSS/JS bundles, sitemap, robots. Small
# files, compared on size and mtime (Astro resets mtimes on every build), so all
# of them are sent again each time. Never add --size-only: HTML whose only change
# is the hashed CSS filename keeps the same size, so it would be skipped while
# --delete removes the old bundle it points at, leaving live pages with a 403
# stylesheet. The --exclude flag keeps --delete away from data/.
echo "==> Syncing HTML + bundles"
aws s3 sync dist/ "s3://$BUCKET/" --delete --exclude "data/*"

for dist in "$DIST_ID" "$CMS_DIST_ID"; do
  echo "==> Invalidating CloudFront /* on $dist"
  aws cloudfront create-invalidation \
    --distribution-id "$dist" \
    --paths "/*" \
    --output text > /dev/null
done

echo "==> Done: https://$(terraform -chdir=../infrastructure output -raw cloudfront_domain)/"
