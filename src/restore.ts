import * as core from '@actions/core'
import * as io from '@actions/io'
import * as path from 'path'
import type { Config } from './config'
import { Outputs, REPO_DIR, TRANSFER_DIR, INDEX_DIR } from './constants'
import { installPlakar } from './plakar/installer'
import { PlakarRepository } from './plakar/repository'
import { GitHubCacheStorage } from './storage/github'
import type { StorageBackend, IndexEntry } from './storage/types'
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

export async function restore(config: Config): Promise<void> {
  // Step 1: Install plakar binary
  await installPlakar(config.plakarVersion)

  // Step 2: Create working directories (but do NOT create a plakar repo yet)
  await io.mkdirP(REPO_DIR)
  await io.mkdirP(TRANSFER_DIR)
  await io.mkdirP(INDEX_DIR)

  // Step 3: Create storage backend
  const storage = createStorageBackend(config)

  // Step 4: Try exact key match
  core.info(`Looking for cache with key: ${config.key}`)
  let index: IndexEntry | null = await storage.loadIndex(config.key)
  let exactMatch = false

  if (index) {
    exactMatch = true
    core.info(`Exact cache hit for key: ${config.key}`)
  }

  // Step 5: If no exact match, try restore-keys
  if (!index && config.restoreKeys.length > 0) {
    for (const restoreKey of config.restoreKeys) {
      core.info(`Trying restore key prefix: ${restoreKey}`)
      index = await storage.loadIndexByPrefix(restoreKey)
      if (index) {
        core.info(`Cache restored from prefix match: ${index.key}`)
        break
      }
    }
  }

  // Step 6: No cache found — cold cache
  if (!index) {
    core.info('No cache found — cold cache')

    // Initialize a fresh plakar repo for the save phase later
    const repo = new PlakarRepository(REPO_DIR)
    await repo.initialize()

    core.setOutput(Outputs.CacheHit, 'false')
    core.setOutput(Outputs.CacheRestored, 'false')

    // Save state for post step
    state.savePrimaryKey(config.key)
    state.saveCacheHit(false)
    state.saveStagingDir(REPO_DIR)
    state.savePackManifest([])
    return
  }

  // Step 7: Download all packs directly into the repo structure
  // This reconstructs the plakar repository exactly as it was saved —
  // we must NOT call `plakar create` because that would overwrite the
  // CONFIG/state with a fresh repo, corrupting the restored data.
  core.info(`Downloading ${index.packs.length} packs...`)
  let totalSize = 0

  for (const pack of index.packs) {
    const destPath = path.join(REPO_DIR, pack.relativePath)
    await io.mkdirP(path.dirname(destPath))
    const success = await storage.downloadPack(pack, destPath)
    if (!success) {
      throw new Error(`Failed to download pack: ${pack.hash}`)
    }
    totalSize += pack.sizeBytes
  }

  core.info(
    `Downloaded ${index.packs.length} packs (${formatBytes(totalSize)})`
  )

  // Step 8: Restore files using plakar (repo was reconstructed from packs)
  // plakar restore -to <dir> creates <dir>/<backed-up-dir-name>/...
  // so we must restore to the PARENT of each backed-up path to place
  // files at their original location.
  const repo = new PlakarRepository(REPO_DIR)
  const cli = repo.getCLI()
  for (const cachePath of config.paths) {
    const absPath = path.resolve(cachePath)
    const parentDir = path.dirname(absPath)
    core.info(`Restoring to parent dir: ${parentDir} (for ${cachePath})`)
    await cli.restore(index.snapshotId, parentDir)
  }

  // Step 9: Set outputs
  core.setOutput(Outputs.CacheHit, exactMatch.toString())
  core.setOutput(Outputs.CacheMatchedKey, index.key)
  core.setOutput(Outputs.CacheRestored, 'true')
  core.setOutput(Outputs.CacheSize, totalSize.toString())

  // Step 10: Save state for post step
  state.savePrimaryKey(config.key)
  state.saveMatchedKey(index.key)
  state.saveCacheHit(exactMatch)
  state.saveStagingDir(REPO_DIR)
  state.saveSnapshotId(index.snapshotId)
  state.savePackManifest(index.packs)

  core.info('Cache restored successfully')
}
