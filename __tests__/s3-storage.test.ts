import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import { Readable } from 'stream'

const mockSend = vi.fn()

vi.mock('@aws-sdk/client-s3', () => {
  class FakeCommand {
    constructor(public input: Record<string, unknown>) {}
  }
  class FakeS3Client {
    constructor(_config: unknown) {}
    send = mockSend
  }
  return {
    S3Client: FakeS3Client,
    PutObjectCommand: class extends FakeCommand {
      readonly _name = 'PutObjectCommand'
    },
    GetObjectCommand: class extends FakeCommand {
      readonly _name = 'GetObjectCommand'
    },
    HeadObjectCommand: class extends FakeCommand {
      readonly _name = 'HeadObjectCommand'
    },
    ListObjectsV2Command: class extends FakeCommand {
      readonly _name = 'ListObjectsV2Command'
    },
  }
})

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

import { S3Storage } from '../src/storage/s3'
import type { PackFile, IndexEntry } from '../src/storage/types'
import type { S3Config } from '../src/config'

function makeConfig(): S3Config {
  return {
    endpoint: 'https://s3.fr-par.scw.cloud',
    bucket: 'test-bucket',
    region: 'fr-par',
    accessKeyId: 'AK',
    secretAccessKey: 'SK',
  }
}

function notFoundError(name: string = 'NotFound'): Error & { $metadata: { httpStatusCode: number } } {
  const err = new Error(name) as Error & { name: string; $metadata: { httpStatusCode: number } }
  err.name = name
  err.$metadata = { httpStatusCode: 404 }
  return err
}

function streamFromString(s: string): Readable {
  return Readable.from(Buffer.from(s, 'utf-8'))
}

describe('S3Storage', () => {
  let storage: S3Storage
  let tmpDir: string

  beforeEach(() => {
    mockSend.mockReset()
    storage = new S3Storage(makeConfig())
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plakar-s3-test-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe('uploadPack', () => {
    it('uploads a new pack and returns true when not already present', async () => {
      const filePath = path.join(tmpDir, 'f')
      fs.writeFileSync(filePath, 'hello')
      const pack: PackFile = { hash: 'abc', relativePath: 'o/a/bc', sizeBytes: 5 }

      mockSend.mockImplementationOnce(async () => {
        throw notFoundError() // hasPack → false
      })
      mockSend.mockImplementationOnce(async (cmd: { input: { Body: Readable } }) => {
        // Drain the body stream so the fd is closed before the tmp dir is wiped
        if (cmd.input.Body && typeof cmd.input.Body === 'object') {
          for await (const _ of cmd.input.Body) {
            // consume
          }
        }
        return {}
      })

      const result = await storage.uploadPack(pack, filePath)

      expect(result).toBe(true)
      expect(mockSend).toHaveBeenCalledTimes(2)
      const putCmd = mockSend.mock.calls[1][0]
      expect(putCmd.input.Bucket).toBe('test-bucket')
      expect(putCmd.input.Key).toBe('packs/abc')
    })

    it('returns false when pack already exists (dedup hit)', async () => {
      const filePath = path.join(tmpDir, 'f')
      fs.writeFileSync(filePath, 'hello')
      const pack: PackFile = { hash: 'abc', relativePath: 'o/a/bc', sizeBytes: 5 }

      mockSend.mockImplementationOnce(async () => ({})) // hasPack → true

      const result = await storage.uploadPack(pack, filePath)

      expect(result).toBe(false)
      expect(mockSend).toHaveBeenCalledTimes(1) // only HEAD, no PUT
    })
  })

  describe('downloadPack', () => {
    it('downloads a pack to destPath and returns true', async () => {
      const destPath = path.join(tmpDir, 'out', 'pack')
      const pack: PackFile = { hash: 'abc', relativePath: 'o/a/bc', sizeBytes: 5 }

      mockSend.mockImplementationOnce(async () => ({
        Body: streamFromString('hello'),
      }))

      const result = await storage.downloadPack(pack, destPath)

      expect(result).toBe(true)
      expect(fs.readFileSync(destPath, 'utf-8')).toBe('hello')
      const getCmd = mockSend.mock.calls[0][0]
      expect(getCmd.input.Key).toBe('packs/abc')
    })

    it('returns false on 404', async () => {
      const destPath = path.join(tmpDir, 'out')
      const pack: PackFile = { hash: 'none', relativePath: 'o/n', sizeBytes: 0 }

      mockSend.mockImplementationOnce(async () => {
        throw notFoundError('NoSuchKey')
      })

      const result = await storage.downloadPack(pack, destPath)

      expect(result).toBe(false)
    })
  })

  describe('hasPack', () => {
    it('returns true when HEAD succeeds', async () => {
      mockSend.mockImplementationOnce(async () => ({}))
      const result = await storage.hasPack('abc')
      expect(result).toBe(true)
      const cmd = mockSend.mock.calls[0][0]
      expect(cmd.input.Key).toBe('packs/abc')
    })

    it('returns false on 404', async () => {
      mockSend.mockImplementationOnce(async () => {
        throw notFoundError()
      })
      const result = await storage.hasPack('nope')
      expect(result).toBe(false)
    })
  })

  describe('saveIndex', () => {
    it('PUTs serialized index JSON', async () => {
      const entry: IndexEntry = {
        key: 'my-key',
        snapshotId: 'snap1',
        packs: [{ hash: 'h', relativePath: 'p', sizeBytes: 1 }],
        createdAt: '2026-01-01T00:00:00Z',
      }
      mockSend.mockImplementationOnce(async () => ({}))

      await storage.saveIndex(entry)

      const cmd = mockSend.mock.calls[0][0]
      expect(cmd.input.Key).toBe('index/my-key.json')
      expect(cmd.input.ContentType).toBe('application/json')
      expect(JSON.parse(cmd.input.Body as string)).toEqual(entry)
    })
  })

  describe('loadIndex', () => {
    it('returns parsed entry when present', async () => {
      const entry: IndexEntry = {
        key: 'my-key',
        snapshotId: 'snap1',
        packs: [],
        createdAt: '2026-01-01T00:00:00Z',
      }
      mockSend.mockImplementationOnce(async () => ({
        Body: streamFromString(JSON.stringify(entry)),
      }))

      const result = await storage.loadIndex('my-key')
      expect(result).toEqual(entry)
    })

    it('returns null on 404', async () => {
      mockSend.mockImplementationOnce(async () => {
        throw notFoundError('NoSuchKey')
      })
      const result = await storage.loadIndex('missing')
      expect(result).toBeNull()
    })
  })

  describe('loadIndexByPrefix', () => {
    it('returns the entry with the most recent createdAt', async () => {
      const older: IndexEntry = {
        key: 'p-abc',
        snapshotId: 'snap-old',
        packs: [],
        createdAt: '2026-01-01T00:00:00Z',
      }
      const newer: IndexEntry = {
        key: 'p-def',
        snapshotId: 'snap-new',
        packs: [],
        createdAt: '2026-02-01T00:00:00Z',
      }

      mockSend.mockImplementationOnce(async () => ({
        Contents: [
          { Key: 'index/p-abc.json' },
          { Key: 'index/p-def.json' },
        ],
      }))
      mockSend.mockImplementationOnce(async () => ({
        Body: streamFromString(JSON.stringify(older)),
      }))
      mockSend.mockImplementationOnce(async () => ({
        Body: streamFromString(JSON.stringify(newer)),
      }))

      const result = await storage.loadIndexByPrefix('p-')
      expect(result).toEqual(newer)
    })

    it('returns null when no objects match', async () => {
      mockSend.mockImplementationOnce(async () => ({ Contents: [] }))
      const result = await storage.loadIndexByPrefix('none-')
      expect(result).toBeNull()
    })
  })
})
