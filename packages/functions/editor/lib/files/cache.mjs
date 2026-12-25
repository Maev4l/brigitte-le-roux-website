import { randomUUID } from 'node:crypto'
import { CreateInvalidationCommand } from '@aws-sdk/client-cloudfront'
import { cachePathsOf } from '../../../../website/src/lib/data-files.mjs'

export const makeCache = ({ client, distributionId }) => ({
  clear: async (names) => {
    const paths = [...new Set(names.flatMap(cachePathsOf))]
    if (!paths.length) return
    await client.send(
      new CreateInvalidationCommand({
        DistributionId: distributionId,
        // A reference used before would be taken as the same request, and clear nothing.
        InvalidationBatch: { CallerReference: randomUUID(), Paths: { Quantity: paths.length, Items: paths } },
      }),
    )
  },
})
