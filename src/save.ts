import * as cache from '@actions/cache'
import * as core from '@actions/core'
import { Outputs, CACHE_KEY_PREFIX } from './constants'
import * as state from './state'
import type { Config } from './config'

export async function save(config: Config): Promise<void> {
  // Default upload-duration to 0 (overwritten on successful save)
  core.setOutput(Outputs.UploadDuration, '0')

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

  // Step 3: Short-circuit if exact cache hit (entry is immutable)
  if (state.getCacheHit()) {
    core.info('Exact cache hit — cache entry is immutable, skipping save')
    return
  }

  // Step 4: Save the cached paths as a single cache entry
  const cacheKey = `${CACHE_KEY_PREFIX}${primaryKey}`
  core.info(`Saving cache with key: ${cacheKey}`)
  core.info(`Paths: ${config.paths.join(', ')}`)

  const t0 = Date.now()
  try {
    const cacheId = await cache.saveCache(config.paths, cacheKey)
    const durationSec = Math.round((Date.now() - t0) / 1000)
    core.info(`Cache saved successfully (id: ${cacheId}) in ${durationSec}s`)
    core.setOutput(Outputs.CacheSize, cacheId.toString())
    core.setOutput(Outputs.UploadDuration, durationSec.toString())
  } catch (error) {
    if (
      error instanceof cache.ReserveCacheError ||
      (error instanceof Error && error.message.includes('already exists'))
    ) {
      core.warning(`Cache entry ${cacheKey} already exists — skipping`)
      return
    }
    throw error
  }
}
