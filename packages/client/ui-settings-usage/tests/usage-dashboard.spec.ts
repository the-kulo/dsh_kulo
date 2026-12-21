/** Host usage summary reads only its own Session projection. */

import { brandString } from '@deepseek-ai/dsh-brand'
import { Context, Service } from '@deepseek-ai/cordis'
import { SESSION_FORMAT_VERSION, type SessionHeader, type SessionId } from '@deepseek-ai/dsh-session'
import type {
  SessionObservation,
  SessionRecord,
} from '@deepseek-ai/dsh-session-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyUsageFold, TOKEN_USAGE_KEY } from '../src/cache.ts'
import { UsageDashboard } from '../src/index.ts'
import type { UsageLedgerState } from '../src/ledger.ts'

const roots: Context[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(ctx => ctx.fiber.dispose()))
})

class TestSessions extends Service {
  constructor(ctx: Context) { super(ctx, 'sessions') }
}

class TestProjections extends Service {
  constructor(ctx: Context) { super(ctx, 'sessionProjections') }

  async register(): Promise<void> {}
}

class TestStorage extends Service {
  state: UsageLedgerState = { sessions: {} }
  readonly setCalls: UsageLedgerState[] = []
  readonly close = vi.fn()

  constructor(ctx: Context) { super(ctx, 'storageDomain') }

  async open(): Promise<{ global: { get(): UsageLedgerState; set(value: UsageLedgerState): Promise<void> }; close(): void }> {
    return {
      global: {
        get: () => this.state,
        set: async (value) => {
          this.state = value
          this.setCalls.push(value)
        },
      },
      close: this.close,
    }
  }
}

class TestQuery extends Service {
  readonly observations: SessionId[] = []

  constructor(
    ctx: Context,
    readonly records: SessionRecord[],
    private readonly observe: (record: SessionRecord) => SessionObservation,
  ) {
    super(ctx, 'sessionQuery')
  }

  async listSessions(): Promise<readonly SessionRecord[]> {
    return this.records
  }

  async observeSession(id: SessionId, options: { projectionMode?: 'all' | 'none' } = {}): Promise<SessionObservation> {
    if (options.projectionMode !== 'none') throw new Error('usage must not compute unrelated projections')
    const record = this.records.find(candidate => candidate.header.id === id)
    if (record === undefined) throw new Error(`missing test Session ${id}`)
    this.observations.push(id)
    return this.observe(record)
  }
}

function header(id: string): SessionHeader {
  return {
    version: SESSION_FORMAT_VERSION,
    id: brandString<SessionId>(id),
    createdAt: 1,
    isSeeded: false,
  }
}

function revision(value: string): NonNullable<SessionRecord['revision']> {
  return brandString(value)
}

function preparedObservation(
  logRevision: string,
  getState: (key: string) => unknown,
): SessionObservation {
  return {
    source: 'prepared',
    revision: revision(logRevision),
    data: { getState },
    [Symbol.dispose]: vi.fn(),
  } as SessionObservation
}

describe('UsageDashboard', () => {
  it('does not compute unrelated projections when reading a Session usage fold', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const record: SessionRecord = {
      header: header('usage-session'),
      live: false,
      persisted: true,
      revision: revision('r1'),
      formatStatus: 'current',
    }
    const getState = vi.fn((key: string) => key === TOKEN_USAGE_KEY
      ? {
        value: emptyUsageFold(),
        meta: { seq: 0, stateVersion: 1, registered: true, error: false },
      }
      : undefined)
    let query: TestQuery | undefined
    await ctx.plugin({
      apply(scope) {
        new TestSessions(scope)
        new TestProjections(scope)
        new TestStorage(scope)
        query = new TestQuery(scope, [record], () => preparedObservation('r1', getState))
      },
    })
    await ctx.plugin(UsageDashboard)

    await expect(ctx.usageDashboard.summary({})).resolves.toEqual({
      timeZone: 'Asia/Shanghai',
      days: [],
      incomplete: false,
    })
    expect(query?.observations).toEqual([record.header.id])
    expect(getState).toHaveBeenCalledExactlyOnceWith(TOKEN_USAGE_KEY)
  })

  it('replaces changed Sessions, adds new ids, and drops removed ids without rereading unchanged ones', async () => {
    const ctx = new Context()
    roots.push(ctx)
    const first: SessionRecord = {
      header: header('usage-one'),
      live: false,
      persisted: true,
      revision: revision('r1'),
    }
    let fold = emptyUsageFold()
    const getState = vi.fn((key: string) => key === TOKEN_USAGE_KEY
      ? {
        value: fold,
        meta: { seq: 0, stateVersion: 1, registered: true, error: false },
      }
      : undefined)
    let query: TestQuery | undefined
    let storage: TestStorage | undefined
    await ctx.plugin({
      apply(scope) {
        new TestSessions(scope)
        new TestProjections(scope)
        storage = new TestStorage(scope)
        query = new TestQuery(scope, [first], record => preparedObservation(record.revision ?? 'r1', getState))
      },
    })
    await ctx.plugin(UsageDashboard)

    await ctx.usageDashboard.summary({})
    await ctx.usageDashboard.summary({})
    expect(query?.observations).toHaveLength(1)
    expect(storage?.setCalls).toHaveLength(1)

    fold = {
      ...emptyUsageFold(),
      buckets: [{
        date: '2026-12-21',
        hour: 0,
        provider: 'p',
        model: 'm',
        inputTokens: 5,
        cachedTokens: 0,
        outputTokens: 2,
        totalTokens: 7,
        requests: 1,
      }],
    }
    first.revision = revision('r2')
    const updated = await ctx.usageDashboard.summary({})
    expect(updated.days[0]?.totalTokens).toBe(7)
    expect(query?.observations).toHaveLength(2)
    expect(storage?.setCalls).toHaveLength(2)
    await ctx.usageDashboard.summary({})
    expect(query?.observations).toHaveLength(2)
    expect(storage?.setCalls).toHaveLength(2)

    const second: SessionRecord = {
      header: header('usage-two'),
      live: false,
      persisted: true,
      revision: revision('r1'),
    }
    query?.records.push(second)
    const added = await ctx.usageDashboard.summary({})
    expect(added.days[0]?.totalTokens).toBe(14)
    expect(query?.observations).toHaveLength(3)
    expect(storage?.setCalls).toHaveLength(3)

    query?.records.splice(0)
    const removed = await ctx.usageDashboard.summary({})
    expect(removed.days).toEqual([])
    expect(query?.observations).toHaveLength(3)
    expect(storage?.setCalls).toHaveLength(4)
    expect(storage?.state.sessions).toEqual({})
  })
})
