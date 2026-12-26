/** Unit tests for the pure Session Chain state machine and its event fold. */

import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ChainId, ChainTaskId } from '../src/types.ts'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  applyChainEvent,
  chainNumberOf,
  chainSettled,
  createChain,
  nextChainId,
  readyTasks,
  recomputeStatus,
  type ChainProjectionState,
} from '../src/state.ts'

const MANAGER = brandString<SessionId>('manager')
const NOW = 1_000

function empty(): ChainProjectionState {
  return { chains: [], nextChainNumber: 1 }
}

function createdEvent(): SessionEvent {
  const chain = createChain({
    chainId: brandString<ChainId>('chain-1'),
    managerSessionId: MANAGER,
    title: 'objective',
    maxRetries: 1,
    tasks: [
      { id: 'a', prompt: 'first' },
      { id: 'b', prompt: 'second', dependsOn: ['a'] },
    ],
    maxTasks: 8,
    now: NOW,
  })
  return {
    type: 'chain/created',
    seq: SessionSeq(1),
    time: NOW,
    data: {
      version: 1,
      chainId: chain.chainId,
      managerSessionId: chain.managerSessionId,
      title: chain.title,
      maxRetries: chain.maxRetries,
      tasks: chain.tasks,
      createdAt: chain.createdAt,
    },
  }
}

function chainEvent<T extends SessionEvent['type']>(
  type: T,
  data: Extract<SessionEvent, { type: T }>['data'],
  time: number,
): SessionEvent {
  return { type, data, seq: SessionSeq(0), time } as SessionEvent
}

describe('Session Chain state', () => {
  it('assigns generated task ids and validates the dependency graph', () => {
    const chain = createChain({
      chainId: brandString<ChainId>('chain-1'),
      managerSessionId: MANAGER,
      title: 'objective',
      maxRetries: 0,
      tasks: [{ prompt: 'one' }, { id: 'two', prompt: 'two', dependsOn: ['task-1'] }],
      maxTasks: 8,
      now: NOW,
    })
    expect(chain.tasks.map(task => task.id)).toEqual(['task-1', 'two'])
    expect(chain.tasks[1]?.dependsOn).toEqual([brandString<ChainTaskId>('task-1')])
    expect(chain.status).toBe('active')
  })

  it('rejects empty, duplicate, missing-dependency, and cyclic requests', () => {
    const base = {
      chainId: brandString<ChainId>('chain-1'),
      managerSessionId: MANAGER,
      title: 'objective',
      maxRetries: 0,
      maxTasks: 8,
      now: NOW,
    }
    expect(() => createChain({ ...base, tasks: [] })).toThrow(/at least one task/u)
    expect(() => createChain({
      ...base,
      tasks: [{ id: 'a', prompt: 'a' }, { id: 'a', prompt: 'b' }],
    })).toThrow(/repeated/u)
    expect(() => createChain({
      ...base,
      tasks: [{ id: 'a', prompt: 'a', dependsOn: ['missing'] }],
    })).toThrow(/missing task/u)
    expect(() => createChain({
      ...base,
      tasks: [{ id: 'a', prompt: 'a', dependsOn: ['b'] }, { id: 'b', prompt: 'b', dependsOn: ['a'] }],
    })).toThrow(/cycle/u)
  })

  it('computes ready tasks and settled state from the fold', () => {
    let state = applyChainEvent(empty(), createdEvent(), 16)
    expect(state.nextChainNumber).toBe(2)
    const chain = state.chains[0]
    expect(chain).toBeDefined()
    expect(readyTasks(chain).map(task => task.id)).toEqual([brandString<ChainTaskId>('a')])

    state = applyChainEvent(state, chainEvent('chain/task/started', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('a'),
      attempt: 1,
      childSessionId: brandString<SessionId>('child-a'),
      startedAt: 10,
    }, 10), 16)
    expect(readyTasks(state.chains[0])).toEqual([])

    state = applyChainEvent(state, chainEvent('chain/task/settled', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('a'),
      attempt: 1,
      outcome: 'succeeded',
      result: { summary: 'done' },
      settledAt: 11,
    }, 11), 16)
    expect(readyTasks(state.chains[0]).map(task => task.id)).toEqual([brandString<ChainTaskId>('b')])
    expect(chainSettled(state.chains[0])).toBe(false)

    state = applyChainEvent(state, chainEvent('chain/task/started', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('b'),
      attempt: 1,
      childSessionId: brandString<SessionId>('child-b'),
      startedAt: 12,
    }, 12), 16)
    state = applyChainEvent(state, chainEvent('chain/task/settled', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('b'),
      attempt: 1,
      outcome: 'succeeded',
      result: { summary: 'done' },
      settledAt: 13,
    }, 13), 16)
    expect(chainSettled(state.chains[0])).toBe(true)
    expect(recomputeStatus(state.chains[0])).toBe('completed')
  })

  it('blocks on a terminal failure and resumes after a retry decision', () => {
    let state = applyChainEvent(empty(), createdEvent(), 16)
    state = applyChainEvent(state, chainEvent('chain/task/started', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('a'),
      attempt: 1,
      childSessionId: brandString<SessionId>('child-a'),
      startedAt: 10,
    }, 10), 16)
    state = applyChainEvent(state, chainEvent('chain/task/settled', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('a'),
      attempt: 1,
      outcome: 'failed',
      failure: { stopReason: 'error', diagnostic: 'boom' },
      settledAt: 11,
    }, 11), 16)
    expect(state.chains[0]?.status).toBe('blocked')
    expect(readyTasks(state.chains[0])).toEqual([])

    state = applyChainEvent(state, chainEvent('chain/task/retried', {
      version: 1,
      chainId: brandString<ChainId>('chain-1'),
      taskId: brandString<ChainTaskId>('a'),
      retriedAt: 12,
    }, 12), 16)
    expect(state.chains[0]?.status).toBe('active')
    expect(readyTasks(state.chains[0]).map(task => task.id)).toEqual([brandString<ChainTaskId>('a')])
  })

  it('reports generated chain numbers', () => {
    expect(nextChainId(7)).toBe('chain-7')
    expect(chainNumberOf(brandString<ChainId>('chain-7'))).toBe(7)
    expect(chainNumberOf(brandString<ChainId>('custom'))).toBe(0)
  })
})
