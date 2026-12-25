# Editing page: owner's guide

The editing page is at `https://edition.brigitte-le-roux.com`. This guide covers what the
owner does: deploying, managing accounts, tuning the assistant and checking a deployment.
`<address>` stands for the address a person signs in with.

## Before the first deployment

The page uses the site's ACM certificate in `us-east-1` (CloudFront serves the page). Its
main domain must be `brigitte-le-roux.com`, it must also cover `*.brigitte-le-roux.com`, and
it must be `ISSUED`. Without the wildcard, creating the distribution fails.

## Deploying

```bash
make backend-deploy   # builds the function bundles, then terraform apply
make editor-deploy    # builds the page with the pool ids from Terraform, syncs it, invalidates CloudFront
```

`make backend-deploy` must come first: `make editor-deploy` reads the user pool, the bucket
and the distribution from Terraform's outputs.

Checks before deploying:

```bash
make check-editor-function
make check-editor
make check-infra
```

### Running the page locally with sample data

```bash
yarn --cwd packages/editor install --frozen-lockfile
yarn --cwd packages/editor dev
```

The page is at `http://localhost:4322/?etat=accueil`. Without `?etat=` it would try to sign
in against the real pool, so always pass a state. The state picker lists every screen
(`accueil`, `travail`, `pret`, `publie`, `limite`, and so on). Development states are left
out of the production build.

## Creating an account

Nobody can sign up by themselves. Create the account, then set a permanent password so that
the first sign-in goes straight to linking the phone (no forced password change):

```bash
POOL_ID=$(terraform -chdir=packages/infrastructure output -raw editor_user_pool_id)

aws cognito-idp admin-create-user \
  --region eu-central-1 \
  --user-pool-id "$POOL_ID" \
  --username <address> \
  --user-attributes Name=email,Value=<address> Name=email_verified,Value=true \
  --message-action SUPPRESS

aws cognito-idp admin-set-user-password \
  --region eu-central-1 \
  --user-pool-id "$POOL_ID" \
  --username <address> \
  --password '<a password of at least 14 characters, with upper and lower case, digit and symbol>' \
  --permanent
```

Give the password to the person in person, not by e-mail. At the first sign-in the page
shows a QR code to link an authenticator app on their own phone, then asks for the 6-digit
code.

There is one account per person: the owner's own, for testing, and the user's, set up at the
handover with the app on the user's phone. The draft and the conversation belong to the site,
not to an account. Only the page's settings ("Réglages", what the Enter key does) are kept per
account.

## Looking after accounts

The page has no password reset: accounts are the owner's to manage.

```bash
POOL_ID=$(terraform -chdir=packages/infrastructure output -raw editor_user_pool_id)
```

- **Forgotten password:** set a new permanent password, with the second command above. The
  phone stays linked.
- **Lost or replaced phone:** delete the account and create it again. The draft and the
  conversation are kept, because they belong to the site; only the account's settings go back
  to their default.

  ```bash
  aws cognito-idp admin-delete-user --region eu-central-1 --user-pool-id "$POOL_ID" --username <address>
  ```

  Then create it again as above. The pool has deletion protection, but that protects the pool,
  not its users.
- **After the handover, disable the owner's own account:**

  ```bash
  aws cognito-idp admin-disable-user --region eu-central-1 --user-pool-id "$POOL_ID" --username <address>
  ```

  `admin-enable-user` turns it back on.
- Cognito's own lockout applies: after five wrong passwords the account is blocked for a
  second, then twice as long after each further one, up to about 15 minutes. No action needed.

## Changing the model or the daily limit

Both are Terraform variables in `packages/infrastructure/variables.tf`:

- `editor_model_id`: the EU inference profile id, `eu.anthropic.claude-sonnet-4-6` today.
- `editor_daily_message_limit`: messages per day, 100 today.

Run the trial requests against a model before switching to it. They are about 20 realistic
French requests, run against the real model on a copy of the content kept in memory. Nothing
reaches the repository or the site:

```bash
MODEL_ID=eu.anthropic.claude-sonnet-4-6 yarn --cwd packages/functions/editor evals
MODEL_ID=<profile id> yarn --cwd packages/functions/editor evals <part of a name>
```

They need AWS credentials that may call the model. Each request prints `PASS` or `FAIL` and
the tokens spent. If some fail, improve `packages/functions/editor/instructions.md` first,
then try another model. Run them again whenever the model or the instructions change.

Then change the default of `editor_model_id` in `variables.tf` and run `make backend-deploy`.
The role's permissions follow `editor_model_id`, so nothing else needs editing.

## Files on the site

The user replaces and deletes files through the page. `make frontend-deploy` sends nothing to
`data/`. To send one file from the local `packages/website/public/data/`:

```bash
make frontend-upload FILE=<file name>
```

If the file is already on the site, it asks before replacing it (answer `o` or `oui`) and
archives the old one first. It then clears CloudFront's cached copies. Run
`make frontend-pull` before editing a local copy: the user may have changed the file since.

### Putting a replaced or deleted file back

Every file that the page or `make frontend-upload` replaces or deletes is first copied to
`archives/<date and time, UTC>/<file name>` in the page's private bucket, and kept there for
365 days. Only the owner can put one back. Find the version, fetch it over the local copy,
then send it:

```bash
PRIVATE_BUCKET=$(terraform -chdir=packages/infrastructure output -raw editor_private_bucket_name)
aws s3 ls "s3://$PRIVATE_BUCKET/archives/" --recursive | grep -F "<file name>"
aws s3 cp "s3://$PRIVATE_BUCKET/archives/<date>/<file name>" "packages/website/public/data/<file name>"
make frontend-upload FILE="<file name>"
```

A deleted file comes back without its links: add them again through the page.

### Removing a file by hand

The user can ask the assistant to delete any file that no page uses, which keeps a copy in the
archive. Removing one by hand keeps no copy. First make sure that no page still links to it,
then delete it from the site bucket, from git if it is tracked, and from the local
`packages/website/public/data/` of every contributor, and invalidate:

```bash
BUCKET=$(terraform -chdir=packages/infrastructure output -raw bucket_name)
rm -f "packages/website/public/data/<file name>"
aws s3 rm "s3://$BUCKET/data/<file name>"
aws cloudfront create-invalidation \
  --distribution-id "$(terraform -chdir=packages/infrastructure output -raw cloudfront_distribution_id)" \
  --paths "/data/<file name>"
```

## Checks by hand after a deployment

1. **Sign in on a real Windows PC**, the first time (QR code, then code) and again on a later
   visit (password, then code). Use the user's browser.
2. **The password alone opens nothing.** Sign in with the password and stop before the code:
   no session. Then call Cognito directly with the password only and check that no tokens are
   returned:

   ```bash
   aws cognito-idp initiate-auth --region eu-central-1 \
     --client-id "$(terraform -chdir=packages/infrastructure output -raw editor_user_pool_client_id)" \
     --auth-flow USER_PASSWORD_AUTH \
     --auth-parameters USERNAME=<address>,PASSWORD=<password>
   ```

   It must be refused (the client allows only SRP and refresh), and a session started with SRP
   must end in a code challenge, never in tokens.
3. **One real change.** Ask for a small change, check it under the answer, click
   "Publier", wait until the page says the site is updated and look at the public page.
   Then ask for the opposite change and publish it.
4. **Progress keeps arriving for more than a minute.** Send a request that takes the assistant
   a while (several changes, or a file) and check that the page keeps showing that work is
   going on, with no cut at 30 seconds.
5. **The daily cleaning runs without an error.** Invoke it once and read the logs:

   ```bash
   aws lambda invoke --region eu-central-1 \
     --function-name brigitte-le-roux-website-editor \
     --cli-binary-format raw-in-base64-out \
     --payload '{"job":"sweep"}' "$HOME/tmp/sweep-out.json"
   cat "$HOME/tmp/sweep-out.json"
   aws logs tail /aws/lambda/brigitte-le-roux-website-editor --region eu-central-1 --since 10m
   ```

   Also check the next day that the scheduled run (`brigitte-le-roux-website-editor-sweep`)
   left no `error` event in the logs.

6. **Replacing, deleting and restoring a file**, with a file made for the test. Publish it
   with a link and open it in a browser. Attach a new version under the same name, accept the
   replacement, publish, and check that the same address shows the new one in that browser.
   Remove the link, accept the deletion, publish, and check that the address answers "not
   found". Put the file back from the archive as above, then delete it again through the page.

Logs hold action names, outcomes, durations and token counts, never messages, tokens or
upload links.
