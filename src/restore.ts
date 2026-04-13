import * as cache from '@actions/cache'
import * as core from '@actions/core'
import * as io from '@actions/io'
import * as path from 'path'
import type { Config } from './config'
import { Outputs, CACHE_KEY_PREFIX, REPO_DIR } from './constants'
import * as state from './state'
import { createStorageBackend } from './storage/factory'
import type { StorageBackend, IndexEntry } from './storage/types'
import { installPlakar } from './plakar/installer'
import { PlakarRepository } from './plakar/repository'

export async function restore(config: Config): Promise<void> {
  if (config.storageBackend === 'github') {
    return restoreGithub(config)
  }
  return restoreChunked(config)
}

async function restoreGithub(config: Config): Promise<void> {
  // Build cache keys with prefix namespace
  const primaryCacheKey = `${CACHE_KEY_PREFIX}${config.key}`
  const restoreCacheKeys = config.restoreKeys.map(k => `${CACHE_KEY_PREFIX}${k}`)

  // Ensure target directories exist
  for (const p of config.paths) {
    await io.mkdirP(p)
  }

  // Single restoreCache call — downloads and extracts the cached paths
  core.info(`Looking for cache with key: ${primaryCacheKey}`)
  if (restoreCacheKeys.length > 0) {
    core.info(`Restore keys: ${restoreCacheKeys.join(', ')}`)
  }

  const matchedKey = await cache.restoreCache(
    config.paths,
    primaryCacheKey,
    restoreCacheKeys
  )

  const exactMatch = matchedKey === primaryCacheKey

  if (!matchedKey) {
    core.info('No cache found — cold cache')
    core.setOutput(Outputs.CacheHit, 'false')
    core.setOutput(Outputs.CacheRestored, 'false')

    state.savePrimaryKey(config.key)
    state.saveCacheHit(false)
    state.savePackManifest([])
    return
  }

  core.info(`Cache restored from key: ${matchedKey} (exact: ${exactMatch})`)

  // Set outputs
  core.setOutput(Outputs.CacheHit, exactMatch.toString())
  core.setOutput(Outputs.CacheMatchedKey, matchedKey.replace(CACHE_KEY_PREFIX, ''))
  core.setOutput(Outputs.CacheRestored, 'true')

  // Save state for post step
  state.savePrimaryKey(config.key)
  state.saveMatchedKey(matchedKey.replace(CACHE_KEY_PREFIX, ''))
  state.saveCacheHit(exactMatch)
  state.savePackManifest([])

  core.info('Cache restored successfully')
}

async function restoreChunked(config: Config): Promise<void> {
  for (const p of config.paths) {
    await io.mkdirP(p)
  }

  await installPlakar(config.plakarVersion)
  const backend: StorageBackend = createStorageBackend(config)

  // Try exact key first, then walk restore-keys by prefix
  core.info(`Looking for index with key: ${config.key}`)
  let entry: IndexEntry | null = await backend.loadIndex(config.key)
  let matchedKey: string | null = entry ? config.key : null
  let exactMatch = entry !== null

  if (!entry) {
    for (const prefix of config.restoreKeys) {
      core.info(`Trying restore-key prefix: ${prefix}`)
      entry = await backend.loadIndexByPrefix(prefix)
      if (entry) {
        matchedKey = entry.key
        exactMatch = false
        break
      }
    }
  }

  if (!entry || !matchedKey) {
    core.info('No cache found — cold cache')
    core.setOutput(Outputs.CacheHit, 'false')
    core.setOutput(Outputs.CacheRestored, 'false')
    state.savePrimaryKey(config.key)
    state.saveCacheHit(false)
    state.savePackManifest([])
    return
  }

  core.info(
    `Index matched key: ${matchedKey} (exact: ${exactMatch}, ${entry.packs.length} packs)`
  )

  // Populate the plakar repo directory with packs from storage
  const repo = new PlakarRepository(REPO_DIR)
  await io.mkdirP(repo.getRepoDir())

  for (const pack of entry.packs) {
    const destPath = path.join(repo.getRepoDir(), pack.relativePath)
    const ok = await backend.downloadPack(pack, destPath)
    if (!ok) {
      throw new Error(
        `Failed to download pack ${pack.hash} (${pack.relativePath}) — cache is incomplete`
      )
    }
  }

  // Restore each configured path from the snapshot
  for (const targetPath of config.paths) {
    await repo.getCLI().restore(entry.snapshotId, targetPath)
  }

  core.setOutput(Outputs.CacheHit, exactMatch.toString())
  core.setOutput(Outputs.CacheMatchedKey, matchedKey)
  core.setOutput(Outputs.CacheRestored, 'true')

  state.savePrimaryKey(config.key)
  state.saveMatchedKey(matchedKey)
  state.saveCacheHit(exactMatch)
  state.savePackManifest(entry.packs)

  core.info('Cache restored successfully')
}
