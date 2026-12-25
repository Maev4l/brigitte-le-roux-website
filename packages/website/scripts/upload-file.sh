#!/usr/bin/env bash
set -euo pipefail

# Send one file of public/data/ to the site: `yarn upload <name>`.
#
# A file that is already on the site is replaced only after a yes, and is first
# copied to the archive of the private bucket, where the editing page also keeps
# what it replaces. PUBLIC_DATA_DIR names another folder to take the file from.

cd "$(dirname "$0")/.."

NAME=${1:-}
DIR=${PUBLIC_DATA_DIR:-public/data}

# data/ is flat: a path would create a file that no page of the site expects.
case "$NAME" in
  ''|*/*)
    echo "Usage: $0 <name of a file in $DIR>" >&2
    exit 2
    ;;
esac
if [ ! -f "$DIR/$NAME" ]; then
  echo "No such file: $DIR/$NAME" >&2
  exit 2
fi

BUCKET=$(terraform -chdir=../infrastructure output -raw bucket_name)
DIST_ID=$(terraform -chdir=../infrastructure output -raw cloudfront_distribution_id)
PRIVATE_BUCKET=$(terraform -chdir=../infrastructure output -raw editor_private_bucket_name)

ERRORS=$(mktemp)
trap 'rm -f "$ERRORS"' EXIT

if CURRENT=$(aws s3api head-object --bucket "$BUCKET" --key "data/$NAME" \
  --query '[ContentLength, LastModified]' --output text 2>"$ERRORS"); then
  read -r SIZE DATE <<< "$CURRENT"
  SHOWN_SIZE=$(node --input-type=module -e \
    'import { formatSize } from "./src/lib/data-files.mjs"; console.log(formatSize(Number(process.argv[1])))' \
    "$SIZE")
  printf '%s est déjà sur le site (%s, modifié le %s). Le remplacer ? [o/N] ' \
    "$NAME" "$SHOWN_SIZE" "${DATE%%T*}"
  # No answer at all, as with a closed input, is a no.
  read -r ANSWER || ANSWER=''
  if [ "$ANSWER" != o ] && [ "$ANSWER" != oui ]; then
    echo "==> Nothing sent"
    exit 0
  fi
  echo "==> Archiving the current file"
  # set -e stops here if the copy fails: nothing is replaced without its copy.
  aws s3 cp "s3://$BUCKET/data/$NAME" \
    "s3://$PRIVATE_BUCKET/archives/$(date -u +%Y-%m-%dT%H-%M-%SZ)/$NAME"
elif ! grep -q '(404)' "$ERRORS"; then
  # Only "not found" means a new file. Any other failure could hide a file that
  # would then be overwritten without being asked about or archived.
  cat "$ERRORS" >&2
  exit 1
fi

# Computed before sending, so that a failure here leaves the site untouched.
ADDRESSES=$(node --input-type=module -e \
  'import { cachePathsOf } from "./src/lib/data-files.mjs"; console.log([...new Set(cachePathsOf(process.argv[1]))].join(" "))' \
  "$NAME")
# An encoded address holds no space, so spaces separate them.
read -r -a PATHS <<< "$ADDRESSES"

echo "==> Sending $NAME"
aws s3 cp "$DIR/$NAME" "s3://$BUCKET/data/$NAME"

echo "==> Clearing the cached copies on $DIST_ID"
aws cloudfront create-invalidation \
  --distribution-id "$DIST_ID" \
  --paths "${PATHS[@]}" \
  --output text > /dev/null

echo "==> Done"
