export interface PackFile {
  hash: string
  relativePath: string
  sizeBytes: number
}

export interface IndexEntry {
  key: string
  snapshotId: string
  packs: PackFile[]
  createdAt: string
}

export interface StorageBackend {
  /** Upload a pack file. Returns true if newly uploaded, false if already exists. */
  uploadPack(pack: PackFile, filePath: string): Promise<boolean>

  /** Download a pack file to the given destination path. Returns true if found. */
  downloadPack(pack: PackFile, destPath: string): Promise<boolean>

  /** Check if a pack already exists in storage. */
  hasPack(hash: string): Promise<boolean>

  /** Store an index entry. */
  saveIndex(entry: IndexEntry): Promise<void>

  /** Load an index entry by exact key. Returns null if not found. */
  loadIndex(key: string): Promise<IndexEntry | null>

  /** Load an index entry by prefix match. Returns the most recent match, or null. */
  loadIndexByPrefix(prefix: string): Promise<IndexEntry | null>
}
