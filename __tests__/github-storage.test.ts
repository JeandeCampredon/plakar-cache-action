import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

vi.mock('@actions/cache', () => ({
  saveCache: vi.fn(),
  restoreCache: vi.fn(),
  ReserveCacheError: class ReserveCacheError extends Error {
    constructor(message: string) {
      super(message)
      this.name = 'ReserveCacheError'
    }
  },
}))

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  debug: vi.fn(),
  warning: vi.fn(),
}))

vi.mock('@actions/io', () => ({
  mkdirP: vi.fn(async (dir: string) => {
    fs.mkdirSync(dir, { recursive: true })
  }),
}))

import * as cache from '@actions/cache'
import { GitHubCacheStorage } from '../src/storage/github'
import type { PackFile, IndexEntry } from '../src/storage/types'

const mockSaveCache = vi.mocked(cache.saveCache)
const mockRestoreCache = vi.mocked(cache.restoreCache)

describe('GitHubCacheStorage', () => {
  let storage: GitHubCacheStorage
  let tmpDir: string

  beforeEach(() => {
    vi.clearAllMocks()
    storage = new GitHubCacheStorage()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plakar-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe('uploadPack', () => {
    it('uploads a new pack and returns true', async () => {
      const filePath = path.join(tmpDir, 'testfile')
      fs.writeFileSync(filePath, 'test data')

      const pack: PackFile = {
        hash: 'abc123',
        relativePath: 'objects/ab/c123',
        sizeBytes: 9,
      }

      mockSaveCache.mockResolvedValue(1)

      const result = await storage.uploadPack(pack, filePath)

      expect(result).toBe(true)
      expect(mockSaveCache).toHaveBeenCalledWith(
        [expect.stringContaining('abc123')],
        'plakar/pack/abc123'
      )
    })

    it('returns false when pack already exists (ReserveCacheError)', async () => {
      const filePath = path.join(tmpDir, 'testfile')
      fs.writeFileSync(filePath, 'test data')

      const pack: PackFile = {
        hash: 'abc123',
        relativePath: 'objects/ab/c123',
        sizeBytes: 9,
      }

      mockSaveCache.mockRejectedValue(
        new cache.ReserveCacheError('already exists')
      )

      const result = await storage.uploadPack(pack, filePath)

      expect(result).toBe(false)
    })
  })

  describe('downloadPack', () => {
    it('downloads a pack and returns true when found', async () => {
      const destPath = path.join(tmpDir, 'dest')
      const pack: PackFile = {
        hash: 'abc123',
        relativePath: 'objects/ab/c123',
        sizeBytes: 9,
      }

      mockRestoreCache.mockImplementation(async (paths) => {
        // Simulate cache restoring the file
        const p = paths[0] as string
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, 'test data')
        return 'plakar/pack/abc123'
      })

      const result = await storage.downloadPack(pack, destPath)

      expect(result).toBe(true)
      expect(mockRestoreCache).toHaveBeenCalledWith(
        [expect.stringContaining('abc123')],
        'plakar/pack/abc123'
      )
    })

    it('returns false when pack not found', async () => {
      const destPath = path.join(tmpDir, 'dest')
      const pack: PackFile = {
        hash: 'notfound',
        relativePath: 'objects/no/tfound',
        sizeBytes: 0,
      }

      mockRestoreCache.mockResolvedValue(undefined)

      const result = await storage.downloadPack(pack, destPath)

      expect(result).toBe(false)
    })
  })

  describe('hasPack', () => {
    it('returns true when pack exists', async () => {
      mockRestoreCache.mockResolvedValue('plakar/pack/abc123')

      const result = await storage.hasPack('abc123')

      expect(result).toBe(true)
      expect(mockRestoreCache).toHaveBeenCalledWith(
        [expect.stringContaining('abc123')],
        'plakar/pack/abc123',
        [],
        { lookupOnly: true }
      )
    })

    it('returns false when pack does not exist', async () => {
      mockRestoreCache.mockResolvedValue(undefined)

      const result = await storage.hasPack('notexist')

      expect(result).toBe(false)
    })
  })

  describe('saveIndex', () => {
    it('saves an index entry', async () => {
      const entry: IndexEntry = {
        key: 'test-key',
        snapshotId: 'snap123',
        packs: [{ hash: 'abc', relativePath: 'obj/a', sizeBytes: 10 }],
        createdAt: '2025-01-01T00:00:00Z',
      }

      mockSaveCache.mockResolvedValue(1)

      await storage.saveIndex(entry)

      expect(mockSaveCache).toHaveBeenCalledWith(
        [expect.stringContaining('index.json')],
        'plakar/index/test-key'
      )
    })

    it('handles immutable cache entry gracefully', async () => {
      const entry: IndexEntry = {
        key: 'existing-key',
        snapshotId: 'snap123',
        packs: [],
        createdAt: '2025-01-01T00:00:00Z',
      }

      mockSaveCache.mockRejectedValue(
        new cache.ReserveCacheError('already exists')
      )

      // Should not throw
      await storage.saveIndex(entry)
    })
  })

  describe('loadIndex', () => {
    it('loads an existing index entry', async () => {
      const expectedEntry: IndexEntry = {
        key: 'test-key',
        snapshotId: 'snap123',
        packs: [],
        createdAt: '2025-01-01T00:00:00Z',
      }

      mockRestoreCache.mockImplementation(async (paths) => {
        const p = paths[0] as string
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, JSON.stringify(expectedEntry))
        return 'plakar/index/test-key'
      })

      const result = await storage.loadIndex('test-key')

      expect(result).toEqual(expectedEntry)
    })

    it('returns null when index not found', async () => {
      mockRestoreCache.mockResolvedValue(undefined)

      const result = await storage.loadIndex('nonexistent')

      expect(result).toBeNull()
    })
  })
})
