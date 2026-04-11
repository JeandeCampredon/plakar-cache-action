import * as cache from '@actions/cache'
import * as core from '@actions/core'
import * as fs from 'fs'
import { Outputs, REPO_DIR, CACHE_KEY_PREFIX } from './constants'
import { PlakarRepository } from './plakar/repository'
import * as state from './state'
import type { Config } from './config'

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`
}

async function dirSize(dir: string): Promise<number> {
  let total = 0
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      total += await dirSize(full)
    } else if (entry.isFile()) {
      total += (await fs.promises.stat(full)).size
    }
  }
  return total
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
  const repoDir = state.getStagingDir() || REPO_DIR

  // Step 3: Short-circuit if exact cache hit
  if (cacheHit) {
    core.info('Exact cache hit — cache entry is immutable, skipping save')
    return
  }

  // Step 4: Initialize plakar repo (idempotent if already exists)
  const repo = new PlakarRepository(repoDir)
  await repo.initialize()
  const cli = repo.getCLI()

  // Step 5: Create snapshot of current paths
  core.info(`Creating snapshot of: ${config.paths.join(', ')}`)
  const snapshotId = await cli.backup(config.paths)

  // Step 6: Measure repo size
  const repoSize = await dirSize(repoDir)
  core.info(`Plakar repo size: ${formatBytes(repoSize)}`)

  // Step 7: Save the ENTIRE plakar repo as a single cache entry
  const cacheKey = `${CACHE_KEY_PREFIX}${primaryKey}`
  core.info(`Saving plakar repo to cache with key: ${cacheKey}`)

  try {
    await cache.saveCache([repoDir], cacheKey)
    core.info('Cache saved successfully')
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

  // Step 8: Report outputs
  core.setOutput(Outputs.CacheSize, repoSize.toString())
  core.setOutput(Outputs.DedupRatio, 'N/A')

  core.info(`Repo size: ${formatBytes(repoSize)}`)
  core.info(`Snapshot: ${snapshotId}`)
}
