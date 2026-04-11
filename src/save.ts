import * as core from '@actions/core'
import type { Config } from './config'
import { Outputs, REPO_DIR } from './constants'
import { PlakarRepository } from './plakar/repository'
import { GitHubCacheStorage } from './storage/github'
import type { StorageBackend, IndexEntry, PackFile } from './storage/types'
import * as state from './state'

function createStorageBackend(config: Config): StorageBackend {
  switch (config.storageBackend) {
    case 'github':
      return new GitHubCacheStorage()
    case 'azure':
      throw new Error('Azure storage backend is not yet implemented')
    case 's3':
      throw new Error('S3 storage backend is not yet implemented')
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

export async function save(config: Config): Promise<void> {
  // Step 1: Check if saving is disabled
  if (!config.save) {
    core.info('Cache save is disabled (save: false)')
    return
  }

  // Step 2: Read state from restore phase
  const primaryKey = state.getPrimaryKey()
  if (!primaryKey) {
    core.warning('No primary key found in state — skipping save')
    return
  }

  const cacheHit = state.getCacheHit()
  const oldPacks = state.getPackManifest()
  const repoDir = state.getStagingDir() || REPO_DIR

  // Step 3: Short-circuit if exact cache hit
  if (cacheHit) {
    core.info(
      'Exact cache hit — cache entry is immutable, skipping save'
    )
    return
  }

  // Step 4: Initialize plakar and storage
  const repo = new PlakarRepository(repoDir)
  await repo.initialize()
  const cli = repo.getCLI()
  const storage = createStorageBackend(config)

  // Step 5: Create snapshot of current paths
  core.info(`Creating snapshot of: ${config.paths.join(', ')}`)
  const snapshotId = await cli.backup(config.paths)

  // Step 6: Enumerate all repo files (packs)
  const currentPacks = await repo.enumerateFiles()
  core.info(`Repository contains ${currentPacks.length} files`)

  // Step 7: Diff against old packs to find new ones
  const oldHashes = new Set(oldPacks.map(p => p.hash))
  const newPacks = currentPacks.filter(p => !oldHashes.has(p.hash))
  core.info(
    `Found ${newPacks.length} new files to upload (${currentPacks.length - newPacks.length} deduplicated)`
  )

  // Step 8: Upload only new packs
  let uploadedCount = 0
  let uploadedSize = 0

  for (const pack of newPacks) {
    const isNew = await storage.uploadPack(pack, pack.absolutePath)
    if (isNew) {
      uploadedCount++
      uploadedSize += pack.sizeBytes
    }
  }

  core.info(
    `Uploaded ${uploadedCount} new packs (${formatBytes(uploadedSize)})`
  )

  // Step 9: Save index entry
  const packFiles: PackFile[] = currentPacks.map(f => ({
    hash: f.hash,
    relativePath: f.relativePath,
    sizeBytes: f.sizeBytes,
  }))

  const indexEntry: IndexEntry = {
    key: primaryKey,
    snapshotId,
    packs: packFiles,
    createdAt: new Date().toISOString(),
  }

  await storage.saveIndex(indexEntry)

  // Step 10: Calculate and report dedup ratio
  const totalSize = currentPacks.reduce((sum, p) => sum + p.sizeBytes, 0)
  const dedupRatio =
    uploadedSize > 0 ? (totalSize / uploadedSize).toFixed(1) : 'inf'

  core.setOutput(Outputs.CacheSize, uploadedSize.toString())
  core.setOutput(Outputs.DedupRatio, `${dedupRatio}x`)

  core.info(`Total repo size: ${formatBytes(totalSize)}`)
  core.info(`Uploaded: ${formatBytes(uploadedSize)}`)
  core.info(`Dedup ratio: ${dedupRatio}x`)
  core.info('Cache saved successfully')
}
