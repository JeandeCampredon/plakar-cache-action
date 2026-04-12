import * as os from 'os'
import * as path from 'path'

export enum Inputs {
  Path = 'path',
  Key = 'key',
  RestoreKeys = 'restore-keys',
  Save = 'save',
  PackSize = 'pack-size',
  PlakarVersion = 'plakar-version',
  StorageBackend = 'storage-backend',
  AzureConnectionString = 'azure-connection-string',
  AzureContainer = 'azure-container',
  S3Endpoint = 's3-endpoint',
  S3Bucket = 's3-bucket',
  S3Region = 's3-region',
  S3AccessKeyId = 's3-access-key-id',
  S3SecretAccessKey = 's3-secret-access-key',
}

export enum Outputs {
  CacheHit = 'cache-hit',
  CacheMatchedKey = 'cache-matched-key',
  CacheRestored = 'cache-restored',
  CacheSize = 'cache-size',
  DedupRatio = 'dedup-ratio',
  UploadDuration = 'upload-duration',
}

export enum StateKeys {
  CachePrimaryKey = 'CACHE_PRIMARY_KEY',
  CacheMatchedKey = 'CACHE_MATCHED_KEY',
  CacheHit = 'CACHE_HIT',
  StagingDir = 'STAGING_DIR',
  SnapshotId = 'SNAPSHOT_ID',
  PackManifest = 'PACK_MANIFEST',
}

export type StorageBackend = 'github' | 'azure' | 's3'

export const STAGING_DIR = path.join(os.homedir(), '.plakar-stage')
export const TRANSFER_DIR = path.join(STAGING_DIR, 'transfer')
export const INDEX_DIR = path.join(STAGING_DIR, 'index')
export const REPO_DIR = path.join(STAGING_DIR, 'repo')

export const CACHE_KEY_PREFIX = 'plakar-v1-'
export const PACK_CACHE_PREFIX = 'plakar/pack/'
export const INDEX_CACHE_PREFIX = 'plakar/index/'

export const DEFAULT_PACK_SIZE_MB = 25
export const PLAKAR_TOOL_NAME = 'plakar'
