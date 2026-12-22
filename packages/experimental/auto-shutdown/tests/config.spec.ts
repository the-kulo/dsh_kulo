/** Config resolution for the auto-shutdown watcher. */
import { describe, expect, it } from 'vitest'
import { Config, resolveConfig } from '../src/index.ts'
import { platformShutdownArgv } from '../src/shutdown.ts'

describe('auto-shutdown config resolution', () => {
  it('runs the platform default command when the config omits command', () => {
    // Schemastery coerces an absent optional list to `[]`; the watcher must not
    // hand that empty list to the subprocess runtime as an explicit override.
    const resolved = resolveConfig(Config({ armed: true }))
    expect(resolved.command).toBeUndefined()
    expect(platformShutdownArgv('win32', 60, resolved.command))
      .toEqual(['shutdown.exe', '/s', '/t', '60', '/f'])
  })

  it('keeps an explicit command override', () => {
    const resolved = resolveConfig(Config({ command: ['echo', 'off'] }))
    expect(resolved.command).toEqual(['echo', 'off'])
    expect(platformShutdownArgv('win32', 60, resolved.command)).toEqual(['echo', 'off'])
  })
})
