import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace'
import type { ApiSessionAgentController } from '../src/agent.ts'
import { SessionCommandController } from '../src/commands.ts'

describe('SessionCommandController secure-zone creation', () => {
  it('rejects attaching a secure Session to a Workspace', async () => {
    const controller = new SessionCommandController(
      {} as Context,
      {} as ApiSessionAgentController,
      'C:/ordinary',
      { localModels: [], allowedTools: [] },
      {
        quickQaDir: 'C:/zones/quick-qa',
        secureDir: 'C:/zones/secure',
        quickQaRetentionDays: 7,
      },
    )

    await expect(controller.create({
      zone: 'secure',
      workspaceId: 'workspace' as WorkspaceId,
    })).rejects.toMatchObject({
      code: 'gateway/bad-request',
      message: 'a secure session cannot join a Workspace',
    })
  })
})
