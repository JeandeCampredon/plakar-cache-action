import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@actions/exec', () => ({
  exec: vi.fn(),
  getExecOutput: vi.fn(),
}))

vi.mock('@actions/core', () => ({
  info: vi.fn(),
  debug: vi.fn(),
}))

import * as exec from '@actions/exec'
import { PlakarCLI } from '../src/plakar/cli'

const mockGetExecOutput = vi.mocked(exec.getExecOutput)

describe('PlakarCLI', () => {
  let cli: PlakarCLI

  beforeEach(() => {
    vi.clearAllMocks()
    cli = new PlakarCLI('/tmp/test-repo')
  })

  describe('create', () => {
    it('runs plakar -no-agent at <path> create -plaintext', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: '',
        stderr: '',
      })

      await cli.create()

      expect(mockGetExecOutput).toHaveBeenCalledWith(
        'plakar',
        ['-no-agent', 'at', '/tmp/test-repo', 'create', '-plaintext'],
        { ignoreReturnCode: true }
      )
    })

    it('throws on non-zero exit code', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 1,
        stdout: '',
        stderr: 'directory not empty',
      })

      await expect(cli.create()).rejects.toThrow('plakar create failed')
    })
  })

  describe('backup', () => {
    it('runs plakar backup with paths and returns snapshot ID', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: 'abc123def456\n',
        stderr: '',
      })

      const snapshotId = await cli.backup(['/cache/dir1', '/cache/dir2'])

      expect(mockGetExecOutput).toHaveBeenCalledWith(
        'plakar',
        ['-no-agent', 'at', '/tmp/test-repo', 'backup', '/cache/dir1', '/cache/dir2'],
        { ignoreReturnCode: true }
      )
      expect(snapshotId).toBe('abc123def456')
    })

    it('throws on non-zero exit code', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 1,
        stdout: '',
        stderr: 'backup failed',
      })

      await expect(cli.backup(['/dir'])).rejects.toThrow('plakar backup failed')
    })

    it('parses hex snapshot ID from verbose output', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: 'Creating snapshot...\nSnapshot: deadbeef12345678\nDone\n',
        stderr: '',
      })

      const snapshotId = await cli.backup(['/dir'])

      expect(snapshotId).toBe('deadbeef12345678')
    })
  })

  describe('restore', () => {
    it('runs plakar restore with snapshot ID and target dir', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: 'Restored\n',
        stderr: '',
      })

      await cli.restore('abc123', '/target')

      expect(mockGetExecOutput).toHaveBeenCalledWith(
        'plakar',
        ['-no-agent', 'at', '/tmp/test-repo', 'restore', '-to', '/target', 'abc123'],
        { ignoreReturnCode: true }
      )
    })

    it('throws on failure', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 1,
        stdout: '',
        stderr: 'restore error',
      })

      await expect(cli.restore('abc', '/target')).rejects.toThrow(
        'plakar restore failed'
      )
    })
  })

  describe('listSnapshots', () => {
    it('returns parsed snapshot list', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: 'snap1\nsnap2\nsnap3\n',
        stderr: '',
      })

      const snapshots = await cli.listSnapshots()

      expect(snapshots).toEqual(['snap1', 'snap2', 'snap3'])
    })

    it('filters empty lines', async () => {
      mockGetExecOutput.mockResolvedValue({
        exitCode: 0,
        stdout: 'snap1\n\nsnap2\n\n',
        stderr: '',
      })

      const snapshots = await cli.listSnapshots()

      expect(snapshots).toEqual(['snap1', 'snap2'])
    })
  })
})
