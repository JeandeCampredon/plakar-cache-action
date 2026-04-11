import * as io from '@actions/io'
import * as core from '@actions/core'
import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'
import { REPO_DIR, TRANSFER_DIR, INDEX_DIR } from '../constants'
import { PlakarCLI } from './cli'

export interface RepoFile {
  relativePath: string
  absolutePath: string
  hash: string
  sizeBytes: number
}

async function walkDir(dir: string): Promise<string[]> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const subFiles = await walkDir(fullPath)
      files.push(...subFiles)
    } else if (entry.isFile()) {
      files.push(fullPath)
    }
  }

  return files
}

async function hashFile(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256')
  const stream = fs.createReadStream(filePath)
  return new Promise((resolve, reject) => {
    stream.on('data', (data) => hash.update(data))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

export class PlakarRepository {
  private cli: PlakarCLI

  constructor(private repoDir: string = REPO_DIR) {
    this.cli = new PlakarCLI(this.repoDir)
  }

  async initialize(): Promise<void> {
    // Create all required directories
    await io.mkdirP(TRANSFER_DIR)
    await io.mkdirP(INDEX_DIR)

    // Check if repo is already initialized by looking for CONFIG file
    const configFile = path.join(this.repoDir, 'CONFIG')
    if (fs.existsSync(configFile)) {
      core.info('Plakar repository already initialized')
      return
    }

    // plakar create requires an empty directory — ensure it is clean
    if (fs.existsSync(this.repoDir)) {
      await fs.promises.rm(this.repoDir, { recursive: true, force: true })
    }
    await io.mkdirP(this.repoDir)

    await this.cli.create()
    core.info('Plakar repository initialized')
  }

  getRepoDir(): string {
    return this.repoDir
  }

  getCLI(): PlakarCLI {
    return this.cli
  }

  async enumerateFiles(): Promise<RepoFile[]> {
    if (!fs.existsSync(this.repoDir)) {
      return []
    }

    const files = await walkDir(this.repoDir)
    const repoFiles: RepoFile[] = []

    for (const absolutePath of files) {
      const relativePath = path.relative(this.repoDir, absolutePath)
      const stat = await fs.promises.stat(absolutePath)
      const hash = await hashFile(absolutePath)

      repoFiles.push({
        relativePath,
        absolutePath,
        hash,
        sizeBytes: stat.size,
      })
    }

    return repoFiles
  }

  async restoreRepoFile(
    relativePath: string,
    sourcePath: string
  ): Promise<void> {
    const destPath = path.join(this.repoDir, relativePath)
    await io.mkdirP(path.dirname(destPath))
    await fs.promises.copyFile(sourcePath, destPath)
  }

  async cleanup(): Promise<void> {
    if (fs.existsSync(this.repoDir)) {
      await fs.promises.rm(this.repoDir, { recursive: true, force: true })
    }
  }
}
