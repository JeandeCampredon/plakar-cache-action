import * as core from '@actions/core'
import { Inputs, type StorageBackend, DEFAULT_PACK_SIZE_MB } from './constants'

export interface AzureConfig {
  connectionString: string
  container: string
}

export interface S3Config {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

export interface Config {
  paths: string[]
  key: string
  restoreKeys: string[]
  save: boolean
  packSizeMB: number
  plakarVersion: string
  storageBackend: StorageBackend
  azure?: AzureConfig
  s3?: S3Config
}

function parseMultiline(input: string): string[] {
  return input
    .split('\n')
    .map(s => s.trim())
    .filter(s => s.length > 0)
}

function validateKey(key: string): void {
  if (key.length === 0) {
    throw new Error('Cache key must not be empty')
  }
  if (key.length > 512) {
    throw new Error('Cache key must be at most 512 characters')
  }
  if (/[,\n\r]/.test(key)) {
    throw new Error('Cache key must not contain commas or newlines')
  }
}

export function parseConfig(): Config {
  const pathInput = core.getInput(Inputs.Path, { required: true })
  const paths = parseMultiline(pathInput)
  if (paths.length === 0) {
    throw new Error('path input must specify at least one path')
  }

  const key = core.getInput(Inputs.Key, { required: true }).trim()
  validateKey(key)

  const restoreKeysInput = core.getInput(Inputs.RestoreKeys)
  const restoreKeys = restoreKeysInput ? parseMultiline(restoreKeysInput) : []

  const save = core.getBooleanInput(Inputs.Save)

  const packSizeRaw = core.getInput(Inputs.PackSize)
  const packSizeMB = packSizeRaw ? parseInt(packSizeRaw, 10) : DEFAULT_PACK_SIZE_MB
  if (isNaN(packSizeMB) || packSizeMB <= 0) {
    throw new Error(`pack-size must be a positive integer, got: ${packSizeRaw}`)
  }

  const plakarVersion = core.getInput(Inputs.PlakarVersion) || 'latest'

  const storageBackendRaw = core.getInput(Inputs.StorageBackend) || 'github'
  if (!['github', 'azure', 's3'].includes(storageBackendRaw)) {
    throw new Error(
      `storage-backend must be github, azure, or s3, got: ${storageBackendRaw}`
    )
  }
  const storageBackend = storageBackendRaw as StorageBackend

  let azure: AzureConfig | undefined
  if (storageBackend === 'azure') {
    const connectionString = core.getInput(Inputs.AzureConnectionString)
    const container = core.getInput(Inputs.AzureContainer) || 'plakar-cache'
    // connectionString may be empty when using OIDC/Workload Identity
    azure = { connectionString, container }
  }

  let s3: S3Config | undefined
  if (storageBackend === 's3') {
    const endpoint = core.getInput(Inputs.S3Endpoint)
    const bucket = core.getInput(Inputs.S3Bucket)
    const region = core.getInput(Inputs.S3Region) || 'us-east-1'
    const accessKeyId = core.getInput(Inputs.S3AccessKeyId)
    const secretAccessKey = core.getInput(Inputs.S3SecretAccessKey)

    if (!endpoint) throw new Error('s3-endpoint is required for s3 backend')
    if (!bucket) throw new Error('s3-bucket is required for s3 backend')
    if (!accessKeyId) throw new Error('s3-access-key-id is required for s3 backend')
    if (!secretAccessKey) throw new Error('s3-secret-access-key is required for s3 backend')

    s3 = { endpoint, bucket, region, accessKeyId, secretAccessKey }
  }

  return {
    paths,
    key,
    restoreKeys,
    save,
    packSizeMB,
    plakarVersion,
    storageBackend,
    azure,
    s3,
  }
}
