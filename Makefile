# Root convenience targets for the monorepo. These only delegate into the
# per-package tooling (Astro site via `yarn --cwd`, Lambdas via `make -C`,
# Terraform via `-chdir`) — there is no root-level JS package, so a Makefile
# is a better fit than a package.json full of npm scripts.
#
# Target names mirror the former npm script names with `:` replaced by `-`
# (e.g. `frontend:deploy` -> `frontend-deploy`).
#
# Pass extra flags to the frontend pull via ARGS, e.g.:
#   make frontend-pull ARGS="--dry-run"
#   make frontend-pull ARGS="--delete"

ARGS ?=

.PHONY: frontend-dev frontend-build frontend-pull frontend-deploy frontend-upload \
        backend-build backend-deploy editor-deploy infra-plan infra-apply \
        check-website check-functions check-editor-function check-editor check-infra

frontend-dev:
	yarn --cwd packages/website dev

frontend-build:
	yarn --cwd packages/website build

frontend-pull:
	yarn --cwd packages/website pull $(ARGS)

frontend-deploy:
	yarn --cwd packages/website deploy

# One file of packages/website/public/data/: make frontend-upload FILE=<name>
frontend-upload:
	yarn --cwd packages/website upload "$(FILE)"

backend-build:
	$(MAKE) -C packages/functions build

# Build the Lambda bundles first, then apply the infra that references them.
backend-deploy: backend-build infra-apply

# Build the page with the pool ids of Terraform, sync it, invalidate.
editor-deploy:
	packages/editor/scripts/deploy.sh

infra-plan:
	terraform -chdir=packages/infrastructure plan

infra-apply:
	terraform -chdir=packages/infrastructure apply -auto-approve

# Checks: each one installs first, so it works in a fresh clone.
check-website:
	yarn --cwd packages/website install --frozen-lockfile
	yarn --cwd packages/website test:schema
	yarn --cwd packages/website test:rules
	yarn --cwd packages/website test:cms-auth
	yarn --cwd packages/website test:scripts
	yarn --cwd packages/website build

check-functions:
	yarn --cwd packages/functions/github-gateway install --frozen-lockfile
	yarn --cwd packages/functions/github-gateway lint
	yarn --cwd packages/functions/media-manager install --frozen-lockfile
	yarn --cwd packages/functions/media-manager lint

check-editor-function:
	yarn --cwd packages/functions/editor install --frozen-lockfile
	yarn --cwd packages/functions/editor lint
	yarn --cwd packages/functions/editor test
	yarn --cwd packages/functions/editor build

check-editor:
	yarn --cwd packages/editor install --frozen-lockfile
	yarn --cwd packages/editor lint
	yarn --cwd packages/editor test
	yarn --cwd packages/editor build

# The bundles must exist: Terraform hashes them, also in validate.
# An empty CLI configuration keeps a personal ~/.terraformrc (mirrors,
# dev overrides) from blocking the provider download; set
# TF_CLI_CONFIG_FILE to use another one.
check-infra: export TF_CLI_CONFIG_FILE ?= /dev/null
check-infra: export TF_DATA_DIR := .terraform/validate
check-infra: backend-build
	terraform -chdir=packages/infrastructure init -backend=false -input=false
	terraform -chdir=packages/infrastructure validate
