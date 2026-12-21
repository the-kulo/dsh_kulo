/** Durable record of the skills this service installed, one directory per skill under the install root. */
import { readFile } from 'node:fs/promises'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'

/** Manifest shape version; a future layout change bumps it. */
export const MANIFEST_VERSION = 1

/** One installed skill. */
export interface ManagedRecord {
  readonly name: string
  /** Configured index URL the skill was installed from. */
  readonly indexUrl: string
  /** Install time in Unix milliseconds. */
  readonly installedAt: number
  /** Files the install wrote, relative to the skill directory. */
  readonly files: readonly string[]
}

interface ManifestFile {
  readonly version: typeof MANIFEST_VERSION
  readonly skills: readonly ManagedRecord[]
}

/**
 * Read the installation manifest.
 * @param path - manifest file path.
 * @returns records in name order; an absent manifest reads as no installations.
 * @throws {Error} when the file exists but is not a valid manifest.
 */
export async function readManifest(path: string): Promise<ManagedRecord[]> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`skill-market manifest ${path} is not valid JSON`, { cause: error })
  }
  const failure = (reason: string): Error => new Error(`skill-market manifest ${path} is invalid: ${reason}`)
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw failure('root must be an object')
  const file = parsed as Partial<ManifestFile>
  if (file.version !== MANIFEST_VERSION) throw failure(`unsupported version ${JSON.stringify(file.version)}`)
  if (!Array.isArray(file.skills)) throw failure('skills must be an array')
  const seen = new Set<string>()
  for (const record of file.skills) {
    if (typeof record !== 'object' || record === null) throw failure('each skill must be an object')
    const candidate = record as ManagedRecord
    if (typeof candidate.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(candidate.name)) {
      throw failure(`invalid skill name ${JSON.stringify(candidate.name)}`)
    }
    if (seen.has(candidate.name)) throw failure(`duplicate skill name ${JSON.stringify(candidate.name)}`)
    seen.add(candidate.name)
    if (typeof candidate.indexUrl !== 'string' || typeof candidate.installedAt !== 'number'
      || !Array.isArray(candidate.files)) throw failure(`skill ${candidate.name} has invalid fields`)
  }
  return [...file.skills].sort((left, right) => compareNames(left.name, right.name))
}

/**
 * Write the installation manifest atomically.
 * @param path - manifest file path.
 * @param records - records in any order; written in name order.
 */
export async function writeManifest(path: string, records: readonly ManagedRecord[]): Promise<void> {
  const file: ManifestFile = {
    version: MANIFEST_VERSION,
    skills: [...records].sort((left, right) => compareNames(left.name, right.name)),
  }
  await writeFileAtomic(path, `${JSON.stringify(file, undefined, 2)}\n`, { mode: 0o600, dirMode: 0o700 })
}

function compareNames(left: string, right: string): number {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}
