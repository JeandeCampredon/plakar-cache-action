import * as cache from '@actions/cache'
import * as core from '@actions/core'
import { Outputs, CACHE_KEY_PREFIX, REPO_DIR } from './constants'
import * as state from './state'
import type { Config } from './config'
import { createStorageBackend } from './storage/factory'
import type { IndexEntry } from './storage/types'
import { installPlakar } from './plakar/installer'
import { PlakarRepository } from './plakar/repository'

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
    core.info('Exact cache hit — skipping save')
    return
  }

  if (config.storageBackend === 'github') {
    return saveGithub(config, primaryKey)
  }
  return saveChunked(config, primaryKey)
}

async function saveGithub(config: Config, primaryKey: string): Promise<void> {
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

async function saveChunked(config: Config, primaryKey: string): Promise<void> {
  await installPlakar(config.plakarVersion)
  const backend = createStorageBackend(config)

  const repo = new PlakarRepository(REPO_DIR)
  try {
    await repo.initialize()

    const t0 = Date.now()
    const snapshotId = await repo.getCLI().backup(config.paths)
    const repoFiles = await repo.enumerateFiles()

    core.info(
      `Plakar snapshot ${snapshotId} produced ${repoFiles.length} pack files`
    )

    let uploadedCount = 0
    let dedupCount = 0
    let totalBytes = 0
    let newlyUploadedBytes = 0

    for (const file of repoFiles) {
      totalBytes += file.sizeBytes
      const isNew = await backend.uploadPack(
        {
          hash: file.hash,
          relativePath: file.relativePath,
          sizeBytes: file.sizeBytes,
        },
        file.absolutePath
      )
      if (isNew) {
        uploadedCount++
        newlyUploadedBytes += file.sizeBytes
      } else {
        dedupCount++
      }
    }

    const entry: IndexEntry = {
      key: primaryKey,
      snapshotId,
      packs: repoFiles.map(f => ({
        hash: f.hash,
        relativePath: f.relativePath,
        sizeBytes: f.sizeBytes,
      })),
      createdAt: new Date().toISOString(),
    }
    await backend.saveIndex(entry)

    const durationSec = Math.round((Date.now() - t0) / 1000)
    core.info(
      `Cache saved: ${uploadedCount} new packs, ${dedupCount} dedup hits, ${totalBytes} bytes in ${durationSec}s`
    )

    core.setOutput(Outputs.CacheSize, totalBytes.toString())
    core.setOutput(Outputs.UploadDuration, durationSec.toString())
    if (newlyUploadedBytes > 0 && totalBytes > 0) {
      const ratio = (totalBytes / newlyUploadedBytes).toFixed(1) + 'x'
      core.setOutput(Outputs.DedupRatio, ratio)
    }
  } finally {
    await repo.cleanup().catch(() => {})
  }
}
