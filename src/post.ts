import * as core from '@actions/core'
import { parseConfig } from './config'
import { save } from './save'

async function run(): Promise<void> {
  try {
    const config = parseConfig()
    await save(config)
  } catch (error) {
    // Save failures should not fail the workflow
    core.warning(
      `plakar-cache save failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

run()
