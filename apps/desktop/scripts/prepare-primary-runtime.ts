/** Desktop resource locations and signing-aware verification for the shared runtime builder. */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import {
  primaryRuntimePayloadDigest,
  preparePrimaryRuntime as preparePayload,
  smokePrimaryRuntime as smokePayload,
} from '../../../scripts/primary-runtime/prepare.ts'
import lock from '../../../scripts/primary-runtime/lock.json' with { type: 'json' }
import type { PrimaryRuntimeManifest } from '../../../packages/skill/tool-workspace-dependencies/src/index.ts'
import { parsePrimaryRuntime, workspaceDependencyPaths } from '../../../packages/skill/tool-workspace-dependencies/src/index.ts'
import { resolveDesktopBuildTarget, resolveDesktopTargetBuildPaths } from './desktop-build-paths.mjs'
import { scrubWindowsSigningEnvironment } from './windows-sign.mjs'

function desktopVersion(): string {
  return (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version
}

function bundledPnpmVersion(): string {
  const manifest = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('pnpm'), 'utf8')) as { version: string }
  return manifest.version
}

/**
 * Reuse the prepared primary runtime when its recorded payload digest still matches the current lock inputs,
 * carrier version, platform, and architecture, or prepare and smoke a fresh payload otherwise. The shared
 * builder always reassembles and smoke-checks the complete payload, which costs minutes per development launch,
 * so development launches resolve the recorded digest first and only rebuild on a real input change.
 * @returns Resolves after the payload is either verified reusable or freshly prepared and smoke-checked.
 */
export async function ensurePrimaryRuntime(): Promise<void> {
  const paths = resolveDesktopTargetBuildPaths()
  const target = resolveDesktopBuildTarget()
  const version = desktopVersion()
  const digest = primaryRuntimePayloadDigest(target, lock, bundledPnpmVersion())
  const runtimeRoot = join(paths.runtime, 'primary-runtime')
  let existing: PrimaryRuntimeManifest | undefined
  try {
    existing = parsePrimaryRuntime(JSON.parse(readFileSync(join(runtimeRoot, 'runtime.json'), 'utf8')))
  } catch (error) {
    // A missing manifest is the normal first-run state; an unreadable one still falls back to fresh preparation.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`desktop development: primary runtime manifest unreadable, preparing a fresh payload: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  if (existing !== undefined && existing.payloadDigest === digest && existing.desktopVersion === version
    && existing.platform === process.platform && existing.arch === process.arch && existsSync(runtimeRoot)) {
    const entries = workspaceDependencyPaths(runtimeRoot, existing)
    if (entries.python !== undefined && (existing.node === undefined || (entries.node !== undefined && entries.pnpm !== undefined))) {
      console.log('desktop development: primary runtime reused (payload digest unchanged)')
      return
    }
    console.warn('desktop development: primary runtime manifest is complete but its payload files are missing; preparing a fresh payload')
  }
  await preparePayload({ target, output: paths.runtime, cache: paths.downloads, version })
  smokePrimaryRuntime(join(runtimeRoot, 'primary-runtime'))
}

/**
 * Prepare Desktop resources for its selected packaging target.
 * @param options - Signed Windows packaging defers execution until its supervised signing stage.
 * @returns Resolves after preparation and, unless deferred, native-target execution checks.
 */
export async function preparePrimaryRuntime(options: { deferSmoke?: boolean } = {}): Promise<void> {
  const paths = resolveDesktopTargetBuildPaths()
  const version = desktopVersion()
  await preparePayload({ target: resolveDesktopBuildTarget(), output: paths.runtime, cache: paths.downloads, version })
  if (!options.deferSmoke) smokePrimaryRuntime(join(paths.runtime, 'primary-runtime'))
}

/**
 * Verify Desktop's complete payload after preparation or platform signing.
 * @param root - Final payload directory, including any platform signatures.
 */
export function smokePrimaryRuntime(root: string): void {
  const manifest = parsePrimaryRuntime(JSON.parse(readFileSync(join(root, 'runtime.json'), 'utf8')))
  if (manifest.platform !== process.platform || manifest.arch !== process.arch) return
  if (Object.keys(manifest.pythonPackages).length === 0) throw new Error('primary runtime: missing Python distribution versions; prepare the payload before running its smoke checks.')
  const entries = workspaceDependencyPaths(root, manifest)
  if (entries.node === undefined || entries.pnpm === undefined) throw new Error('primary runtime: the Desktop payload must declare node and pnpm components.')
  smokePayload(root, scrubWindowsSigningEnvironment(process.env))
}

if (import.meta.main) await preparePrimaryRuntime()
