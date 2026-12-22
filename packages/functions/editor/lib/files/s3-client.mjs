import { S3Client } from '@aws-sdk/client-s3'

// Signed upload links must not carry a checksum: the browser sends bytes the signer never sees.
export const makeS3Client = (config = {}) => new S3Client({ ...config, requestChecksumCalculation: 'WHEN_REQUIRED' })
