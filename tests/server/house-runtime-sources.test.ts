import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

// The fork's runtimes and Web UI packages must never come from upstream Ekko:
// those carry stock Hermes Agent and stock Studio.
const requested = vi.hoisted(() => [] as string[])
vi.mock('node:https', () => ({
  get: (url: URL) => {
    requested.push(url.href)
    throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' })
  },
}))
import { DownloadBudget, downloadLimits } from '../../packages/server/src/modules/hermes/services/runtime/download-http'
import { downloadPackage } from '../../packages/server/src/modules/hermes/services/runtime/version-download'

const root = mkdtempSync(join(tmpdir(), 'house-runtime-'))
afterEach(() => {
  requested.length = 0
  vi.unstubAllEnvs()
  rmSync(root, { recursive: true, force: true })
})

it.each([
  ['linux-x64', 'hermes-1.2.3-runtime/hermes-runtime-linux-x64.json'],
  [undefined, 'v1.2.3/hermes-web-ui-1.2.3.json'],
])('asks only the fork for a package, from both default sources (platform %s)', async (platform, path) => {
  vi.stubEnv('HERMES_WEB_UI_DOWNLOAD_BASE_URL', '')
  vi.stubEnv('HERMES_WEB_UI_DOWNLOAD_GITHUB_REPO', '')
  await expect(downloadPackage({ version: '1.2.3', platform, root, source: 'cf', allowFallback: true, progress: () => {} },
    new DownloadBudget({ ...downloadLimits, attempts: 1 }))).rejects.toMatchObject({ code: 'network' })
  const expected = `https://github.com/Wizard815/Ekko-studio/releases/download/${path}`
  expect(requested).toEqual([expected, expected])
})
