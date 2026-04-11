import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock @actions/core before importing config
vi.mock('@actions/core', () => ({
  getInput: vi.fn(),
  getBooleanInput: vi.fn(),
}))

import * as core from '@actions/core'
import { parseConfig } from '../src/config'

const mockGetInput = vi.mocked(core.getInput)
const mockGetBooleanInput = vi.mocked(core.getBooleanInput)

function setupDefaults(overrides: Record<string, string> = {}): void {
  const defaults: Record<string, string> = {
    path: '/home/runner/.cache',
    key: 'test-cache-key',
    'restore-keys': '',
    save: 'true',
    'pack-size': '25',
    'plakar-version': 'latest',
    'storage-backend': 'github',
    'azure-connection-string': '',
    'azure-container': '',
    's3-endpoint': '',
    's3-bucket': '',
    's3-region': '',
    's3-access-key-id': '',
    's3-secret-access-key': '',
    ...overrides,
  }

  mockGetInput.mockImplementation((name: string) => defaults[name] ?? '')
  mockGetBooleanInput.mockImplementation((name: string) => {
    if (name === 'save') return defaults['save'] !== 'false'
    return false
  })
}

describe('parseConfig', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parses basic inputs correctly', () => {
    setupDefaults()

    const config = parseConfig()

    expect(config.paths).toEqual(['/home/runner/.cache'])
    expect(config.key).toBe('test-cache-key')
    expect(config.restoreKeys).toEqual([])
    expect(config.save).toBe(true)
    expect(config.packSizeMB).toBe(25)
    expect(config.plakarVersion).toBe('latest')
    expect(config.storageBackend).toBe('github')
  })

  it('parses multiline paths', () => {
    setupDefaults({
      path: '/home/runner/.cache\n/home/runner/.npm\n  /tmp/build  ',
    })

    const config = parseConfig()

    expect(config.paths).toEqual([
      '/home/runner/.cache',
      '/home/runner/.npm',
      '/tmp/build',
    ])
  })

  it('parses multiline restore-keys', () => {
    setupDefaults({
      'restore-keys': 'linux-npm-\nlinux-',
    })

    const config = parseConfig()

    expect(config.restoreKeys).toEqual(['linux-npm-', 'linux-'])
  })

  it('rejects empty cache key', () => {
    setupDefaults({ key: '' })

    expect(() => parseConfig()).toThrow('Cache key must not be empty')
  })

  it('rejects cache key with commas', () => {
    setupDefaults({ key: 'bad,key' })

    expect(() => parseConfig()).toThrow('must not contain commas')
  })

  it('rejects cache key longer than 512 characters', () => {
    setupDefaults({ key: 'a'.repeat(513) })

    expect(() => parseConfig()).toThrow('at most 512 characters')
  })

  it('rejects invalid pack-size', () => {
    setupDefaults({ 'pack-size': 'abc' })

    expect(() => parseConfig()).toThrow('pack-size must be a positive integer')
  })

  it('rejects zero pack-size', () => {
    setupDefaults({ 'pack-size': '0' })

    expect(() => parseConfig()).toThrow('pack-size must be a positive integer')
  })

  it('rejects invalid storage-backend', () => {
    setupDefaults({ 'storage-backend': 'gcs' })

    expect(() => parseConfig()).toThrow('storage-backend must be github, azure, or s3')
  })

  it('validates s3 required fields', () => {
    setupDefaults({
      'storage-backend': 's3',
      's3-endpoint': '',
    })

    expect(() => parseConfig()).toThrow('s3-endpoint is required')
  })

  it('parses s3 config correctly', () => {
    setupDefaults({
      'storage-backend': 's3',
      's3-endpoint': 'https://s3.example.com',
      's3-bucket': 'my-bucket',
      's3-region': 'eu-west-1',
      's3-access-key-id': 'AKID',
      's3-secret-access-key': 'SECRET',
    })

    const config = parseConfig()

    expect(config.storageBackend).toBe('s3')
    expect(config.s3).toEqual({
      endpoint: 'https://s3.example.com',
      bucket: 'my-bucket',
      region: 'eu-west-1',
      accessKeyId: 'AKID',
      secretAccessKey: 'SECRET',
    })
  })

  it('parses azure config correctly', () => {
    setupDefaults({
      'storage-backend': 'azure',
      'azure-connection-string': 'DefaultEndpointsProtocol=https;...',
      'azure-container': 'my-container',
    })

    const config = parseConfig()

    expect(config.storageBackend).toBe('azure')
    expect(config.azure).toEqual({
      connectionString: 'DefaultEndpointsProtocol=https;...',
      container: 'my-container',
    })
  })

  it('uses default azure container name', () => {
    setupDefaults({
      'storage-backend': 'azure',
      'azure-connection-string': 'conn-string',
    })

    const config = parseConfig()

    expect(config.azure?.container).toBe('plakar-cache')
  })

  it('handles save: false', () => {
    setupDefaults({ save: 'false' })
    mockGetBooleanInput.mockReturnValue(false)

    const config = parseConfig()

    expect(config.save).toBe(false)
  })
})
