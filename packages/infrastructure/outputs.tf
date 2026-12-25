output "bucket_name" {
  value = aws_s3_bucket.site.id
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.site.id
}

output "cloudfront_domain" {
  value = aws_cloudfront_distribution.site.domain_name
}

output "site_url" {
  value = "https://${var.domain_name}/"
}

output "cms_url" {
  value       = "https://cms.${var.domain_name}/"
  description = "CMS entry point. Redirects to /cms/ where Sveltia is served."
}

output "cms_distribution_id" {
  value       = aws_cloudfront_distribution.cms.id
  description = "CMS CloudFront distribution ID (for cache invalidations)."
}

output "cms_distribution_domain" {
  value       = aws_cloudfront_distribution.cms.domain_name
  description = "CMS CloudFront distribution cloudfront.net domain (for debugging via raw URL)."
}

output "cloudfront_logs_bucket_name" {
  value       = aws_s3_bucket.cloudfront_logs.id
  description = "S3 bucket holding CloudFront access logs (Parquet under raw/site/, raw/cms/)."
}

output "editor_url" {
  value       = "https://${local.editor_domain}/"
  description = "Editing page."
}

output "editor_private_bucket_name" {
  value       = aws_s3_bucket.editor.id
  description = "Private bucket of the editing page, which also holds the archive of replaced and deleted files."
}

output "editor_page_bucket_name" {
  value       = aws_s3_bucket.editor_page.id
  description = "Bucket holding the built editing page."
}

output "editor_distribution_id" {
  value       = aws_cloudfront_distribution.editor.id
  description = "Editing page CloudFront distribution ID (for cache invalidations)."
}

output "editor_user_pool_id" {
  value       = aws_cognito_user_pool.editor.id
  description = "Cognito user pool of the editing page."
}

output "editor_user_pool_client_id" {
  value       = aws_cognito_user_pool_client.editor.id
  description = "App client of the editing page."
}
