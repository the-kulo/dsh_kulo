/**
 * The feedback upload pipeline was removed with its producers: the backend is
 * DISABLED-only, still registers the `sessionTelemetry` service, and validates
 * the transport fields old deployment configs may carry without reading them.
 */
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import OpenTelemetrySessionBackend, {
  Config, DEFAULT_TELEMETRY_MODE, SessionTelemetryMode,
} from '../src/index.ts'

describe('disabled-only session telemetry backend', () => {
  it('validates legacy transport fields while accepting only DISABLED', () => {
    expect(DEFAULT_TELEMETRY_MODE).toBe(SessionTelemetryMode.DISABLED)
    const config = Config({
      exporter: { url: 'https://collector.example.test/v1/logs' },
      processor: { maxQueueSize: 10 },
      shutdownTimeoutMillis: 3000,
      maxRequestBytes: 4_000_000,
      maxBatchEvents: 128,
      maxBatchBytes: 1_048_576,
      batchDelayMillis: 1000,
    })
    expect(config.mode).toBe(SessionTelemetryMode.DISABLED)
    expect(() => Config({ mode: 'FEEDBACK_ONLY' as never })).toThrow()
  })

  it('registers as disabled, drops records, and shuts down immediately', async () => {
    const ctx = new Context()
    const backend = new OpenTelemetrySessionBackend(ctx)
    expect(ctx.sessionTelemetry.sharing).toBe('disabled')
    expect(backend.sharing).toBe('disabled')
    expect(() => {
      backend.emit({ channel: 'ops', time: 0, severity: 'info', attributes: {}, body: {} })
    }).not.toThrow()
    await expect(backend.shutdown()).resolves.toBeUndefined()
  })
})
