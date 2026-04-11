import * as cache from '@actions/cache'
import * as core from '@actions/core'
import * as io from '@actions/io'
import type { Config } from './config'
import { Outputs, CACHE_KEY_PREFIX } from './constants'
import * as state from './state'

export async function restore(config: Config): Promise<void> {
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
