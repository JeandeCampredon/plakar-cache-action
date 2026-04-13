import type { Config } from '../config'
import type { StorageBackend } from './types'
import { GitHubCacheStorage } from './github'
import { S3Storage } from './s3'

export function createStorageBackend(config: Config): StorageBackend {
  if (config.storageBackend === 'github') {
    return new GitHubCacheStorage()
  }
  if (config.storageBackend === 's3') {
    if (!config.s3) {
      throw new Error('s3 config is required when storage-backend is s3')
    }
    return new S3Storage(config.s3)
  }
  throw new Error(`Unsupported storage backend: ${config.storageBackend}`)
}
