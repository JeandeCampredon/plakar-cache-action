import * as core from '@actions/core'
import * as io from '@actions/io'
import * as fs from 'fs'
import * as path from 'path'
import { pipeline } from 'stream/promises'
import { Readable } from 'stream'
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3'
import type { S3Config } from '../config'
import type { StorageBackend, PackFile, IndexEntry } from './types'

const PACK_PREFIX = 'packs/'
const INDEX_PREFIX = 'index/'

function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const err = error as {
    name?: string
    Code?: string
    $metadata?: { httpStatusCode?: number }
  }
  return (
    err.name === 'NotFound' ||
    err.name === 'NoSuchKey' ||
    err.Code === 'NotFound' ||
    err.Code === 'NoSuchKey' ||
    err.$metadata?.httpStatusCode === 404
  )
}

async function streamToString(body: unknown): Promise<string> {
  if (body == null) return ''
  // SDK returns a Node Readable in Node runtime
  const stream = body as Readable
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  return Buffer.concat(chunks).toString('utf-8')
}

export class S3Storage implements StorageBackend {
  private client: S3Client
  private bucket: string

  constructor(config: S3Config) {
    this.bucket = config.bucket
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    })
  }

  private packKey(hash: string): string {
    return `${PACK_PREFIX}${hash}`
  }

  private indexKey(key: string): string {
    return `${INDEX_PREFIX}${key}.json`
  }

  async uploadPack(pack: PackFile, filePath: string): Promise<boolean> {
    // Dedup hit: skip if already present
    if (await this.hasPack(pack.hash)) {
      core.debug(`Pack ${pack.hash} already exists in S3 (dedup hit)`)
      return false
    }

    const stat = await fs.promises.stat(filePath)
    const body = fs.createReadStream(filePath)

    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.packKey(pack.hash),
        Body: body,
        ContentLength: stat.size,
        ContentType: 'application/octet-stream',
      })
    )

    core.debug(`Uploaded pack ${pack.hash} (${pack.sizeBytes} bytes) to S3`)
    return true
  }

  async downloadPack(pack: PackFile, destPath: string): Promise<boolean> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: this.packKey(pack.hash),
        })
      )

      if (!response.Body) {
        core.warning(`Pack ${pack.hash} returned empty body from S3`)
        return false
      }

      await io.mkdirP(path.dirname(destPath))
      const writeStream = fs.createWriteStream(destPath)
      await pipeline(response.Body as Readable, writeStream)

      core.debug(`Downloaded pack ${pack.hash} (${pack.sizeBytes} bytes) from S3`)
      return true
    } catch (error) {
      if (isNotFound(error)) {
        core.warning(`Pack ${pack.hash} not found in S3`)
        return false
      }
      throw error
    }
  }

  async hasPack(hash: string): Promise<boolean> {
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: this.packKey(hash),
        })
      )
      return true
    } catch (error) {
      if (isNotFound(error)) return false
      throw error
    }
  }

  async saveIndex(entry: IndexEntry): Promise<void> {
    const body = JSON.stringify(entry, null, 2)
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.indexKey(entry.key),
        Body: body,
        ContentType: 'application/json',
      })
    )
    core.info(`Saved index for key: ${entry.key} to S3`)
  }

  async loadIndex(key: string): Promise<IndexEntry | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: this.indexKey(key),
        })
      )
      const content = await streamToString(response.Body)
      return JSON.parse(content) as IndexEntry
    } catch (error) {
      if (isNotFound(error)) return null
      throw error
    }
  }

  async loadIndexByPrefix(prefix: string): Promise<IndexEntry | null> {
    const list = await this.client.send(
      new ListObjectsV2Command({
        Bucket: this.bucket,
        Prefix: `${INDEX_PREFIX}${prefix}`,
      })
    )

    const objects = list.Contents ?? []
    if (objects.length === 0) return null

    let bestEntry: IndexEntry | null = null
    let bestCreatedAt = ''

    for (const obj of objects) {
      if (!obj.Key || !obj.Key.endsWith('.json')) continue
      try {
        const response = await this.client.send(
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: obj.Key,
          })
        )
        const content = await streamToString(response.Body)
        const entry = JSON.parse(content) as IndexEntry
        if (entry.createdAt > bestCreatedAt) {
          bestCreatedAt = entry.createdAt
          bestEntry = entry
        }
      } catch (error) {
        if (!isNotFound(error)) {
          core.warning(`Failed to read index object ${obj.Key}: ${String(error)}`)
        }
      }
    }

    return bestEntry
  }
}
