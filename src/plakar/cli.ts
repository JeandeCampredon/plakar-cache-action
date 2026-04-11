import * as exec from '@actions/exec'
import * as core from '@actions/core'

export class PlakarCLI {
  constructor(private repoPath: string) {}

  /** Base args prepended to every plakar invocation */
  private baseArgs(): string[] {
    return ['-no-agent', 'at', this.repoPath]
  }

  async create(): Promise<void> {
    core.info(`Initializing plakar repository at ${this.repoPath}`)
    const { exitCode, stdout, stderr } = await exec.getExecOutput(
      'plakar',
      [...this.baseArgs(), 'create', '-plaintext'],
      { ignoreReturnCode: true }
    )
    if (exitCode !== 0) {
      throw new Error(`plakar create failed (exit ${exitCode}): ${stderr || stdout}`)
    }
  }

  async backup(paths: string[]): Promise<string> {
    core.info(`Creating plakar snapshot of: ${paths.join(', ')}`)
    const args = [...this.baseArgs(), 'backup', ...paths]
    const { exitCode, stdout, stderr } = await exec.getExecOutput(
      'plakar',
      args,
      { ignoreReturnCode: true }
    )
    if (exitCode !== 0) {
      throw new Error(`plakar backup failed (exit ${exitCode}): ${stderr || stdout}`)
    }

    // Parse snapshot ID from stdout
    // Expected output contains a snapshot identifier (hex string)
    const snapshotId = this.parseSnapshotId(stdout)
    core.info(`Snapshot created: ${snapshotId}`)
    return snapshotId
  }

  async restore(snapshotId: string, targetDir: string): Promise<void> {
    core.info(`Restoring snapshot ${snapshotId} to ${targetDir}`)
    const args = [...this.baseArgs(), 'restore', '-to', targetDir, snapshotId]
    const { exitCode, stdout, stderr } = await exec.getExecOutput(
      'plakar',
      args,
      { ignoreReturnCode: true }
    )
    if (exitCode !== 0) {
      throw new Error(`plakar restore failed (exit ${exitCode}): ${stderr || stdout}`)
    }
    core.info('Restore complete')
  }

  async listSnapshots(): Promise<string[]> {
    const { exitCode, stdout, stderr } = await exec.getExecOutput(
      'plakar',
      [...this.baseArgs(), 'ls'],
      { silent: true, ignoreReturnCode: true }
    )
    if (exitCode !== 0) {
      throw new Error(`plakar ls failed (exit ${exitCode}): ${stderr || stdout}`)
    }

    return stdout
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
  }

  private parseSnapshotId(output: string): string {
    // plakar backup typically outputs the snapshot ID
    // Try to extract a hex identifier from the output
    const lines = output.trim().split('\n')
    for (const line of lines) {
      // Look for a hex hash (at least 8 chars)
      const match = line.match(/\b([0-9a-f]{8,})\b/i)
      if (match) {
        return match[1]
      }
    }
    // Fall back to the last non-empty line
    const lastLine = lines[lines.length - 1]?.trim()
    if (lastLine) {
      return lastLine
    }
    throw new Error(`Could not parse snapshot ID from plakar output: ${output}`)
  }
}
