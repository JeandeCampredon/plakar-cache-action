import * as cache from '@actions/cache'
import * as core from '@actions/core'
import * as io from '@actions/io'
import * as path from 'path'
import type { Config } from './config'
import { Outputs, REPO_DIR, TRANSFER_DIR, INDEX_DIR, CACHE_KEY_PREFIX } from './constants'
import { installPlakar } from './plakar/installer'
import { PlakarRepository } from './plakar/repository'
import * as state from './state'

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

export async function restore(config: Config): Promise<void> {
  // Step 1: Install plakar binary
  await installPlakar(config.plakarVersion)

  // Step 2: Create working directories
  await io.mkdirP(REPO_DIR)
  await io.mkdirP(TRANSFER_DIR)
  await io.mkdirP(INDEX_DIR)

  // Step 3: Build cache keys
  const primaryCacheKey = `${CACHE_KEY_PREFIX}${config.key}`
  const restoreCacheKeys = config.restoreKeys.map(k => `${CACHE_KEY_PREFIX}${k}`)

  // Step 4: Try to restore the plakar repo from a single cache entry
  core.info(`Looking for cache with key: ${primaryCacheKey}`)
  const matchedKey = await cache.restoreCache(
    [REPO_DIR],
    primaryCacheKey,
    restoreCacheKeys
  )

  const exactMatch = matchedKey === primaryCacheKey

  // Step 5: No cache found — cold cache
  if (!matchedKey) {
    core.info('No cache found — cold cache')

    // Initialize a fresh plakar repo for the save phase
    const repo = new PlakarRepository(REPO_DIR)
    await repo.initialize()

    core.setOutput(Outputs.CacheHit, 'false')
    core.setOutput(Outputs.CacheRestored, 'false')

    state.savePrimaryKey(config.key)
    state.saveCacheHit(false)
    state.saveStagingDir(REPO_DIR)
    state.savePackManifest([])
    return
  }

  core.info(`Cache restored from key: ${matchedKey} (exact: ${exactMatch})`)

  // Step 6: Find the snapshot to restore
  const repo = new PlakarRepository(REPO_DIR)
  const cli = repo.getCLI()
  const snapshots = await cli.listSnapshots()

  if (snapshots.length === 0) {
    throw new Error('Plakar repo restored from cache but contains no snapshots')
  }

  // Use the most recent snapshot (last line from `plakar ls`)
  const lastSnapshot = snapshots[snapshots.length - 1]
  // Extract snapshot ID (first hex token)
  const snapshotMatch = lastSnapshot.match(/\b([0-9a-f]{8,})\b/i)
  if (!snapshotMatch) {
    throw new Error(`Could not parse snapshot ID from: ${lastSnapshot}`)
  }
  const snapshotId = snapshotMatch[1]
  core.info(`Restoring snapshot: ${snapshotId}`)

  // Step 7: Restore files using plakar
  for (const cachePath of config.paths) {
    const absPath = path.resolve(cachePath)
    const parentDir = path.dirname(absPath)
    core.info(`Restoring to: ${parentDir} (for ${cachePath})`)
    await cli.restore(snapshotId, parentDir)
  }

  // Step 8: Set outputs
  core.setOutput(Outputs.CacheHit, exactMatch.toString())
  core.setOutput(Outputs.CacheMatchedKey, matchedKey.replace(CACHE_KEY_PREFIX, ''))
  core.setOutput(Outputs.CacheRestored, 'true')

  // Step 9: Save state for post step
  state.savePrimaryKey(config.key)
  state.saveMatchedKey(matchedKey.replace(CACHE_KEY_PREFIX, ''))
  state.saveCacheHit(exactMatch)
  state.saveStagingDir(REPO_DIR)
  state.saveSnapshotId(snapshotId)
  state.savePackManifest([])

  core.info('Cache restored successfully')
}
