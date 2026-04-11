import * as core from '@actions/core'
import { parseConfig } from './config'
import { restore } from './restore'

async function run(): Promise<void> {
  try {
    const config = parseConfig()
    await restore(config)
  } catch (error) {
    core.setFailed(
      `plakar-cache restore failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

run()
