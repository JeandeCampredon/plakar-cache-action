import * as core from '@actions/core'
import { StateKeys } from './constants'
import type { PackFile } from './storage/types'

export function savePrimaryKey(key: string): void {
  core.saveState(StateKeys.CachePrimaryKey, key)
}

export function saveMatchedKey(key: string): void {
  core.saveState(StateKeys.CacheMatchedKey, key)
}

export function saveCacheHit(hit: boolean): void {
  core.saveState(StateKeys.CacheHit, hit.toString())
}

export function saveStagingDir(dir: string): void {
  core.saveState(StateKeys.StagingDir, dir)
}

export function saveSnapshotId(id: string): void {
  core.saveState(StateKeys.SnapshotId, id)
}

export function savePackManifest(packs: PackFile[]): void {
  core.saveState(StateKeys.PackManifest, JSON.stringify(packs))
}

export function getPrimaryKey(): string {
  return core.getState(StateKeys.CachePrimaryKey)
}

export function getMatchedKey(): string {
  return core.getState(StateKeys.CacheMatchedKey)
}

export function getCacheHit(): boolean {
  return core.getState(StateKeys.CacheHit) === 'true'
}

export function getStagingDir(): string {
  return core.getState(StateKeys.StagingDir)
}

export function getSnapshotId(): string {
  return core.getState(StateKeys.SnapshotId)
}

export function getPackManifest(): PackFile[] {
  const raw = core.getState(StateKeys.PackManifest)
  if (!raw) return []
  return JSON.parse(raw) as PackFile[]
}
