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

  it('saves and retrieves matched key', () => {
    stateModule.saveMatchedKey('matched-key-123')
    expect(stateModule.getMatchedKey()).toBe('matched-key-123')
  })
})
