import * as core from '@actions/core'
import * as tc from '@actions/tool-cache'
import * as exec from '@actions/exec'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PLAKAR_TOOL_NAME } from '../constants'

function getPlatform(): string {
  switch (os.platform()) {
    case 'linux':
      return 'linux'
    case 'darwin':
      return 'darwin'
    default:
      throw new Error(`Unsupported platform: ${os.platform()}`)
  }
}

function getArch(): string {
  switch (os.arch()) {
    case 'x64':
      return 'amd64'
    case 'arm64':
      return 'arm64'
    default:
      throw new Error(`Unsupported architecture: ${os.arch()}`)
  }
}

async function resolveLatestVersion(): Promise<string> {
  const url = 'https://api.github.com/repos/PlakarKorp/plakar/releases/latest'
  core.info('Fetching latest plakar version...')

  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github.v3+json' },
  })
  if (!response.ok) {
    throw new Error(
      `Failed to fetch latest plakar release: ${response.status} ${response.statusText}`
    )
  }
  const data = (await response.json()) as { tag_name: string }
  const version = data.tag_name.replace(/^v/, '')
  core.info(`Latest plakar version: ${version}`)
  return version
}

export async function installPlakar(versionInput: string): Promise<string> {
  const version =
    versionInput === 'latest'
      ? await resolveLatestVersion()
      : versionInput.replace(/^v/, '')

  // Check tool cache first
  const cached = tc.find(PLAKAR_TOOL_NAME, version)
  if (cached) {
    core.info(`Found plakar ${version} in tool cache`)
    core.addPath(cached)
    return version
  }

  const platform = getPlatform()
  const arch = getArch()
  const filename = `plakar_${version}_${platform}_${arch}.tar.gz`
  const downloadUrl = `https://github.com/PlakarKorp/plakar/releases/download/v${version}/${filename}`

  core.info(`Downloading plakar ${version} from ${downloadUrl}`)
  const downloadPath = await tc.downloadTool(downloadUrl)

  core.info('Extracting plakar...')
  const extractedDir = await tc.extractTar(downloadPath)

  // Find the plakar binary — it may be at the root or in a subdirectory
  let binaryDir = extractedDir
  if (!fs.existsSync(path.join(binaryDir, 'plakar'))) {
    const entries = fs.readdirSync(extractedDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const candidate = path.join(extractedDir, entry.name, 'plakar')
        if (fs.existsSync(candidate)) {
          binaryDir = path.join(extractedDir, entry.name)
          break
        }
      }
    }
  }

  // Ensure binary is executable
  const binaryPath = path.join(binaryDir, 'plakar')
  if (!fs.existsSync(binaryPath)) {
    throw new Error(
      `plakar binary not found in extracted archive at ${extractedDir}`
    )
  }
  await exec.exec('chmod', ['+x', binaryPath])

  const cachedDir = await tc.cacheDir(binaryDir, PLAKAR_TOOL_NAME, version)
  core.addPath(cachedDir)

  // Verify installation
  const { exitCode, stdout } = await exec.getExecOutput('plakar', ['version'], {
    silent: true,
    ignoreReturnCode: true,
  })
  if (exitCode !== 0) {
    // Some versions use --version instead
    const alt = await exec.getExecOutput('plakar', ['--version'], {
      silent: true,
      ignoreReturnCode: true,
    })
    if (alt.exitCode !== 0) {
      throw new Error('Failed to verify plakar installation')
    }
    core.info(`Installed plakar: ${alt.stdout.trim()}`)
  } else {
    core.info(`Installed plakar: ${stdout.trim()}`)
  }

  return version
}
