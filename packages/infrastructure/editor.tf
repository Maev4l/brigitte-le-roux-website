# ---------------------------------------------------------------------------
# Editing page at edition.brigitte-le-roux.com: its own sign-in (Cognito),
# its private bucket, its function (Lambda Web Adapter + Hono, streamed) and
# the distribution in front of the page and the function.
# ---------------------------------------------------------------------------

locals {
  editor_domain = "edition.${var.domain_name}"

  editorZip    = "../functions/editor/dist/editor.zip"
  editorBundle = "../functions/editor/dist/index.mjs"

  # Foundation model behind the EU inference profile.
  editor_foundation_model_id = trimprefix(var.editor_model_id, "eu.")
  editor_model_regions = [
    "eu-central-1",
    "eu-north-1",
    "eu-south-1",
    "eu-south-2",
    "eu-west-1",
    "eu-west-3",
  ]
  account_id = data.aws_caller_identity.current.account_id

  editor_inference_profile_arn = "arn:aws:bedrock:${var.aws_region}:${local.account_id}:inference-profile/${var.editor_model_id}"
}

# ---- Sign-in ----------------------------------------------------------------

# Separate from the CMS pool: the second step is set for a whole pool.
resource "aws_cognito_user_pool" "editor" {
  name = "brigitte-le-roux-website-editor"

  username_attributes      = ["email"]
  auto_verified_attributes = ["email"]
  mfa_configuration        = "ON"
  user_pool_tier           = "LITE"
  deletion_protection      = "ACTIVE"

  username_configuration {
    case_sensitive = false
  }

  software_token_mfa_configuration {
    enabled = true
  }

  admin_create_user_config {
    allow_admin_create_user_only = true
  }

  password_policy {
    minimum_length                   = 14
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = true
    require_uppercase                = true
    temporary_password_validity_days = 7
  }

  account_recovery_setting {
    recovery_mechanism {
      name     = "admin_only"
      priority = 1
    }
  }
}

resource "aws_cognito_user_pool_client" "editor" {
  name            = "brigitte-le-roux-website-editor-spa"
  user_pool_id    = aws_cognito_user_pool.editor.id
  generate_secret = false

  explicit_auth_flows = [
    "ALLOW_USER_SRP_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
  ]

  prevent_user_existence_errors = "ENABLED"
  enable_token_revocation       = true
  auth_session_validity         = 15

  # A session lasts 12 hours at most, not the usual year: the user signs in at
  # every visit, and a stolen refresh token must not outlive the working day.
  refresh_token_validity = 12
  access_token_validity  = 15
  id_token_validity      = 15
  token_validity_units {
    refresh_token = "hours"
    access_token  = "minutes"
    id_token      = "minutes"
  }
}

# ---- Buckets (neither is the site bucket, whose content is public) ----------

resource "aws_s3_bucket" "editor" {
  bucket        = "${var.bucket_name}-editor-${local.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "editor" {
  bucket                  = aws_s3_bucket.editor.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "editor" {
  bucket = aws_s3_bucket.editor.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "editor" {
  bucket = aws_s3_bucket.editor.id

  rule {
    id     = "abort-incomplete-multipart-uploads"
    status = "Enabled"
    filter {}
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  # Replaced and deleted files stay recoverable for a year, then go: the bucket
  # is not versioned, so expiry removes them for good.
  rule {
    id     = "delete-old-archives"
    status = "Enabled"
    filter {
      prefix = "archives/"
    }
    expiration {
      days = 365
    }
  }
}

# The page uploads files straight to the bucket with signed links.
resource "aws_s3_bucket_cors_configuration" "editor" {
  bucket = aws_s3_bucket.editor.id

  cors_rule {
    allowed_origins = ["https://${local.editor_domain}"]
    allowed_methods = ["PUT"]
    allowed_headers = ["*"]
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket" "editor_page" {
  bucket        = "${var.bucket_name}-editor-page-${local.account_id}"
  force_destroy = true
}

resource "aws_s3_bucket_public_access_block" "editor_page" {
  bucket                  = aws_s3_bucket.editor_page.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "editor_page" {
  bucket = aws_s3_bucket.editor_page.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

data "aws_iam_policy_document" "editor_page" {
  statement {
    sid       = "AllowCloudFrontReadFromOAC"
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.editor_page.arn}/*"]
    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.editor.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "editor_page" {
  bucket = aws_s3_bucket.editor_page.id
  policy = data.aws_iam_policy_document.editor_page.json
}

# ---- Function ---------------------------------------------------------------

module "editor" {
  source = "github.com/Maev4l/terraform-modules//modules/lambda-function?ref=v1.8.1"

  function_name = "brigitte-le-roux-website-editor"
  architecture  = "arm64"
  memory_size   = 1024
  timeout       = 900

  additional_policy_arns = [aws_iam_policy.editor.arn]

  zip = {
    filename = local.editorZip
    runtime  = "nodejs24.x"
    handler  = "run.sh"
    hash     = filebase64sha256(local.editorBundle)
  }

  layers = [local.lwa_layer_arn]

  environment_variables = {
    AWS_LAMBDA_EXEC_WRAPPER  = "/opt/bootstrap"
    AWS_LWA_INVOKE_MODE      = "response_stream"
    PORT                     = "8080"
    PRIVATE_BUCKET           = aws_s3_bucket.editor.id
    SITE_BUCKET              = aws_s3_bucket.site.id
    SITE_DISTRIBUTION_ID     = aws_cloudfront_distribution.site.id
    SITE_ORIGIN              = "https://${var.domain_name}"
    GITHUB_REPO              = "Maev4l/brigitte-le-roux-website"
    GITHUB_APP_SECRETS_PARAM = "brigitte-le-roux-website.github-app-secrets"
    USER_POOL_ID             = aws_cognito_user_pool.editor.id
    USER_POOL_CLIENT_ID      = aws_cognito_user_pool_client.editor.id
    MODEL_ID                 = var.editor_model_id
    DAILY_MESSAGE_LIMIT      = tostring(var.editor_daily_message_limit)
  }
}

resource "aws_lambda_function_url" "editor" {
  function_name      = module.editor.function_name
  authorization_type = "AWS_IAM"
  invoke_mode        = "RESPONSE_STREAM"
}

# Daily cleaning of old conversations and files.
resource "aws_cloudwatch_event_rule" "editor_sweep" {
  name                = "brigitte-le-roux-website-editor-sweep"
  description         = "Daily cleaning of the editing page's private bucket"
  schedule_expression = "rate(1 day)"
}

resource "aws_cloudwatch_event_target" "editor_sweep" {
  rule  = aws_cloudwatch_event_rule.editor_sweep.name
  arn   = module.editor.function_arn
  input = jsonencode({ job = "sweep" })
}

resource "aws_lambda_permission" "editor_sweep" {
  statement_id  = "AllowEventBridgeSweep"
  action        = "lambda:InvokeFunction"
  function_name = module.editor.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.editor_sweep.arn
}

# ---- Role -------------------------------------------------------------------

data "aws_iam_policy_document" "editor" {
  statement {
    sid     = "InvokeModelViaProfile"
    effect  = "Allow"
    actions = ["bedrock:InvokeModel"]
    resources = [
      local.editor_inference_profile_arn,
    ]
  }
  statement {
    sid       = "InvokeModelFoundation"
    effect    = "Allow"
    actions   = ["bedrock:InvokeModel"]
    resources = [for r in local.editor_model_regions : "arn:aws:bedrock:${r}::foundation-model/${local.editor_foundation_model_id}"]
    condition {
      test     = "StringEquals"
      variable = "bedrock:InferenceProfileArn"
      values   = [local.editor_inference_profile_arn]
    }
  }
  statement {
    sid       = "ReadGitHubApp"
    effect    = "Allow"
    actions   = ["ssm:GetParameter"]
    resources = ["arn:aws:ssm:${var.aws_region}:${local.account_id}:parameter/brigitte-le-roux-website.github-app-secrets"]
  }
  statement {
    sid       = "DecryptGitHubApp"
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = ["arn:aws:kms:${var.aws_region}:${local.account_id}:alias/aws/ssm"]
  }
  statement {
    sid       = "PrivateBucketList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.editor.arn]
  }
  statement {
    sid    = "PrivateBucketObjects"
    effect = "Allow"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
      "s3:AbortMultipartUpload",
      "s3:ListMultipartUploadParts",
    ]
    resources = ["${aws_s3_bucket.editor.arn}/*"]
  }
  # The archive is the only way back after a replacement or a deletion, and the
  # bucket is not versioned: the function, reachable from the internet, must not
  # be able to erase it. Expiry by the lifecycle rule is not affected.
  statement {
    sid       = "KeepArchives"
    effect    = "Deny"
    actions   = ["s3:DeleteObject"]
    resources = ["${aws_s3_bucket.editor.arn}/archives/*"]
  }
  # Writing over an archived file erases it too: only a write conditional on the
  # key being free is left. The multipart calls that start a copy and send its
  # parts take no such condition, and create no object by themselves.
  statement {
    sid       = "KeepArchivesFromOverwrite"
    effect    = "Deny"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.editor.arn}/archives/*"]
    condition {
      test     = "Null"
      variable = "s3:if-none-match"
      values   = ["true"]
    }
    condition {
      test     = "Bool"
      variable = "s3:ObjectCreationOperation"
      values   = ["true"]
    }
  }
  statement {
    sid       = "SiteBucketList"
    effect    = "Allow"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.site.arn]
    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["data/", "data/*"]
    }
  }
  statement {
    sid    = "SiteBucketData"
    effect = "Allow"
    actions = [
      # To archive a file, and because S3 requires it to replace or delete only
      # a given version of it. These files are public anyway.
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
      "s3:AbortMultipartUpload",
    ]
    resources = ["${aws_s3_bucket.site.arn}/data/*"]
  }
  # A replaced or deleted file must not be served from CloudFront's copies.
  statement {
    sid       = "ClearSiteCache"
    effect    = "Allow"
    actions   = ["cloudfront:CreateInvalidation"]
    resources = [aws_cloudfront_distribution.site.arn]
  }
}

resource "aws_iam_policy" "editor" {
  name        = "brigitte-le-roux-website-editor"
  description = "editor Lambda: model, GitHub App secret, private bucket, data/ of the site bucket"
  policy      = data.aws_iam_policy_document.editor.json
}

# ---- Distribution -----------------------------------------------------------

data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

resource "aws_cloudfront_origin_access_control" "editor_page" {
  name                              = "${var.bucket_name}-editor-page-oac"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_origin_access_control" "editor_function" {
  name                              = "${var.bucket_name}-editor-function-oac"
  origin_access_control_origin_type = "lambda"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_response_headers_policy" "editor" {
  name = "${var.bucket_name}-editor-security"

  custom_headers_config {
    items {
      header   = "X-Robots-Tag"
      value    = "noindex, nofollow"
      override = true
    }
  }

  security_headers_config {
    strict_transport_security {
      access_control_max_age_sec = 63072000
      include_subdomains         = true
      preload                    = true
      override                   = true
    }
    content_type_options {
      override = true
    }
    referrer_policy {
      referrer_policy = "no-referrer"
      override        = true
    }
    frame_options {
      frame_option = "DENY"
      override     = true
    }
    content_security_policy {
      override = true
      content_security_policy = join("; ", [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self' blob: https://${var.domain_name} https://${aws_s3_bucket.editor.bucket_regional_domain_name}",
        "connect-src 'self' https://cognito-idp.${var.aws_region}.amazonaws.com https://${aws_s3_bucket.editor.bucket_regional_domain_name}",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ])
    }
  }
}

resource "aws_cloudfront_distribution" "editor" {
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  comment             = "${var.bucket_name}-editor"
  aliases             = [local.editor_domain]
  price_class         = "PriceClass_100"

  origin {
    domain_name              = aws_s3_bucket.editor_page.bucket_regional_domain_name
    origin_id                = "s3-editor-page"
    origin_access_control_id = aws_cloudfront_origin_access_control.editor_page.id
  }

  origin {
    domain_name              = trimsuffix(trimprefix(aws_lambda_function_url.editor.function_url, "https://"), "/")
    origin_id                = "lambda-editor"
    origin_access_control_id = aws_cloudfront_origin_access_control.editor_function.id

    custom_origin_config {
      http_port                = 80
      https_port               = 443
      origin_protocol_policy   = "https-only"
      origin_ssl_protocols     = ["TLSv1.2"]
      origin_read_timeout      = 60
      origin_keepalive_timeout = 5
    }
  }

  default_cache_behavior {
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    target_origin_id           = "s3-editor-page"
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.editor.id
  }

  # No compression: it would hold back the stream.
  ordered_cache_behavior {
    path_pattern               = "/api/*"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    target_origin_id           = "lambda-editor"
    viewer_protocol_policy     = "redirect-to-https"
    compress                   = false
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_disabled.id
    origin_request_policy_id   = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.editor.id
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    # The site certificate also covers *.brigitte-le-roux.com. ACM lookups match only
    # a certificate's main domain, so searching for the edition name would find nothing.
    acm_certificate_arn      = data.aws_acm_certificate.site_us_east_1.arn
    minimum_protocol_version = "TLSv1.2_2021"
    ssl_support_method       = "sni-only"
  }
}

resource "aws_lambda_permission" "editor_cloudfront_url" {
  statement_id           = "AllowCloudFrontInvokeFunctionUrl"
  action                 = "lambda:InvokeFunctionUrl"
  function_name          = module.editor.function_name
  principal              = "cloudfront.amazonaws.com"
  source_arn             = aws_cloudfront_distribution.editor.arn
  function_url_auth_type = "AWS_IAM"
}

resource "aws_lambda_permission" "editor_cloudfront_invoke" {
  statement_id             = "AllowCloudFrontInvokeFunction"
  action                   = "lambda:InvokeFunction"
  function_name            = module.editor.function_name
  principal                = "cloudfront.amazonaws.com"
  source_arn               = aws_cloudfront_distribution.editor.arn
  invoked_via_function_url = true
}
