import * as cache from '@actions/cache'
import * as core from '@actions/core'
import * as io from '@actions/io'
import * as fs from 'fs'
import * as path from 'path'
import {
  TRANSFER_DIR,
  INDEX_DIR,
  PACK_CACHE_PREFIX,
  INDEX_CACHE_PREFIX,
} from '../constants'
import type { StorageBackend, PackFile, IndexEntry } from './types'

export class GitHubCacheStorage implements StorageBackend {
  private getTransferPath(hash: string): string {
    return path.join(TRANSFER_DIR, hash)
  }

  private getIndexPath(key: string): string {
    // Sanitize key for filesystem use
    const safeKey = key.replace(/[^a-zA-Z0-9_-]/g, '_')
    return path.join(INDEX_DIR, `${safeKey}.json`)
  }

  async uploadPack(pack: PackFile, filePath: string): Promise<boolean> {
    const cacheKey = `${PACK_CACHE_PREFIX}${pack.hash}`
    const transferPath = this.getTransferPath(pack.hash)

    // Copy to canonical transfer location
    await io.mkdirP(path.dirname(transferPath))
    await fs.promises.copyFile(filePath, transferPath)

    try {
      await cache.saveCache([transferPath], cacheKey)
      core.debug(`Uploaded pack ${pack.hash} (${pack.sizeBytes} bytes)`)
      return true
    } catch (error) {
      if (
        error instanceof cache.ReserveCacheError ||
        (error instanceof Error &&
          error.message.includes('already exists'))
      ) {
        core.debug(`Pack ${pack.hash} already exists in cache (dedup hit)`)
        return false
      }
      throw error
    } finally {
      // Clean up transfer file
      await fs.promises.unlink(transferPath).catch(() => {})
    }
  }

  async downloadPack(pack: PackFile, destPath: string): Promise<boolean> {
    const cacheKey = `${PACK_CACHE_PREFIX}${pack.hash}`
    const transferPath = this.getTransferPath(pack.hash)

    // Ensure transfer dir exists
    await io.mkdirP(path.dirname(transferPath))

    const restoredKey = await cache.restoreCache([transferPath], cacheKey)
    if (!restoredKey) {
      core.warning(`Pack ${pack.hash} not found in cache`)
      return false
    }

    // Copy from transfer location to destination
    await io.mkdirP(path.dirname(destPath))
    await fs.promises.copyFile(transferPath, destPath)

    // Clean up transfer file
    await fs.promises.unlink(transferPath).catch(() => {})

    core.debug(`Downloaded pack ${pack.hash} (${pack.sizeBytes} bytes)`)
    return true
  }

  async hasPack(hash: string): Promise<boolean> {
    const cacheKey = `${PACK_CACHE_PREFIX}${hash}`
    const transferPath = this.getTransferPath(hash)

    try {
      const restoredKey = await cache.restoreCache(
        [transferPath],
        cacheKey,
        [],
        { lookupOnly: true }
      )
      return restoredKey !== undefined
    } catch {
      return false
    }
  }

  async saveIndex(entry: IndexEntry): Promise<void> {
    const cacheKey = `${INDEX_CACHE_PREFIX}${entry.key}`
    const indexPath = this.getIndexPath(entry.key)

    await io.mkdirP(path.dirname(indexPath))
    await fs.promises.writeFile(indexPath, JSON.stringify(entry, null, 2))

    try {
      await cache.saveCache([indexPath], cacheKey)
      core.info(`Saved index for key: ${entry.key}`)
    } catch (error) {
      if (
        error instanceof cache.ReserveCacheError ||
        (error instanceof Error &&
          error.message.includes('already exists'))
      ) {
        core.warning(
          `Index for key ${entry.key} already exists — cache entry is immutable`
        )
        return
      }
      throw error
    } finally {
      await fs.promises.unlink(indexPath).catch(() => {})
    }
  }

  async loadIndex(key: string): Promise<IndexEntry | null> {
    const cacheKey = `${INDEX_CACHE_PREFIX}${key}`
    const indexPath = this.getIndexPath(key)

    await io.mkdirP(path.dirname(indexPath))

    const restoredKey = await cache.restoreCache([indexPath], cacheKey)
    if (!restoredKey) {
      return null
    }

    try {
      const content = await fs.promises.readFile(indexPath, 'utf-8')
      return JSON.parse(content) as IndexEntry
    } finally {
      await fs.promises.unlink(indexPath).catch(() => {})
    }
  }

  async loadIndexByPrefix(prefix: string): Promise<IndexEntry | null> {
    const cacheKey = `${INDEX_CACHE_PREFIX}${prefix}`
    const indexPath = this.getIndexPath(prefix)

    await io.mkdirP(path.dirname(indexPath))

    // Use restoreKeys for prefix matching
    const restoredKey = await cache.restoreCache(
      [indexPath],
      cacheKey,
      [cacheKey] // prefix match
    )
    if (!restoredKey) {
      return null
    }

    try {
      const content = await fs.promises.readFile(indexPath, 'utf-8')
      return JSON.parse(content) as IndexEntry
    } finally {
      await fs.promises.unlink(indexPath).catch(() => {})
    }
  }
}
