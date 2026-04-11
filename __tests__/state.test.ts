import { describe, it, expect, vi, beforeEach } from 'vitest'

const stateStore: Record<string, string> = {}

vi.mock('@actions/core', () => ({
  saveState: vi.fn((key: string, value: string) => {
    stateStore[key] = value
  }),
  getState: vi.fn((key: string) => stateStore[key] ?? ''),
}))

import * as stateModule from '../src/state'

describe('state', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const key of Object.keys(stateStore)) {
      delete stateStore[key]
    }
  })

  it('saves and retrieves primary key', () => {
    stateModule.savePrimaryKey('my-cache-key')
    expect(stateModule.getPrimaryKey()).toBe('my-cache-key')
  })

  it('saves and retrieves cache hit', () => {
    stateModule.saveCacheHit(true)
    expect(stateModule.getCacheHit()).toBe(true)
  })

  it('saves and retrieves pack manifest', () => {
    const packs = [
      { hash: 'abc', relativePath: 'obj/a', sizeBytes: 100 },
      { hash: 'def', relativePath: 'obj/d', sizeBytes: 200 },
    ]
    stateModule.savePackManifest(packs)

    const retrieved = stateModule.getPackManifest()
    expect(retrieved).toEqual(packs)
  })

  it('returns empty array when no pack manifest', () => {
    const packs = stateModule.getPackManifest()
    expect(packs).toEqual([])
  })
})
