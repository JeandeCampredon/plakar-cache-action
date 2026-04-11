import * as core from '@actions/core'
import { StateKeys } from './constants'

export function savePrimaryKey(key: string): void {
  core.saveState(StateKeys.CachePrimaryKey, key)
}

export function saveMatchedKey(key: string): void {
  core.saveState(StateKeys.CacheMatchedKey, key)
}

export function saveCacheHit(hit: boolean): void {
  core.saveState(StateKeys.CacheHit, hit.toString())
}

export function savePackManifest(_packs: unknown[]): void {
  // Kept for interface compatibility, no longer used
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
