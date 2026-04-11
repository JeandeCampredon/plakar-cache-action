import * as core from '@actions/core'
import { parseConfig } from './config'
import { save } from './save'

async function run(): Promise<void> {
  try {
    const config = parseConfig()
    await save(config)
  } catch (error) {
    // Log the full error for debugging, but don't fail the workflow
    const msg = error instanceof Error ? error.message : String(error)
    const stack = error instanceof Error ? error.stack : undefined
    core.warning(`plakar-cache save failed: ${msg}`)
    if (stack) {
      core.info(stack)
    }
  }
}

run()
