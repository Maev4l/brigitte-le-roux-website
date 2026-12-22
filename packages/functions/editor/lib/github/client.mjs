import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm'
import { Octokit } from '@octokit/rest'
import { createAppAuth } from '@octokit/auth-app'

let cached = null

const load = async (ssm) => {
  const result = await ssm.send(
    new GetParameterCommand({ Name: process.env.GITHUB_APP_SECRETS_PARAM, WithDecryption: true }),
  )
  const { app_id, installation_id, private_key } = JSON.parse(result.Parameter.Value)
  return new Octokit({
    authStrategy: createAppAuth,
    auth: { appId: app_id, privateKey: private_key, installationId: installation_id },
  })
}

// The client is only a cache of credentials, so a new container just fetches them again.
export const getOctokit = () => {
  cached ??= load(new SSMClient({})).catch((error) => {
    cached = null
    throw error
  })
  return cached
}
