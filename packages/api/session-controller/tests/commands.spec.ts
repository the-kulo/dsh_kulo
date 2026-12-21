import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ApiSessionAgentController } from '../src/agent.ts'
import { SessionCommandController } from '../src/commands.ts'

describe('SessionCommandController zone creation', () => {
  it('requires quick: true for a quick-qa Session', async () => {
    const controller = new SessionCommandController(
      {} as Context,
      {} as ApiSessionAgentController,
      'C:/ordinary',
      {
        quickQaDir: 'C:/zones/quick-qa',
        quickQaRetentionDays: 7,
      },
    )

    await expect(controller.create({ zone: 'quick-qa' })).rejects.toMatchObject({
      code: 'gateway/bad-request',
      message: 'a quick-qa session requires quick: true',
    })
  })
})
