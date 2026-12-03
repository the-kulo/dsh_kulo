/** MCP server form parsing: declaration grammar, line records, and round trips. */

import { describe, expect, it } from 'vitest'
import type { McpServerSettings, McpServerStatus } from '@deepseek-ai/dsh-mcp-settings/types'
import {
  blankServerValues, serverSettingsOf, serverValuesOf, type McpServerValues,
} from '../src/client/McpServerDialog.tsx'

/** One connected stdio server status, used for the round trip. */
function status(overrides: Partial<McpServerStatus> = {}): McpServerStatus {
  return {
    name: 'filesystem',
    enabled: true,
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
    env: { API_KEY: 'secret' },
    cwd: '',
    headers: {},
    state: 'connected',
    tools: [{ name: 'mcp__filesystem__read_file', description: 'Read a file' }],
    ...overrides,
  }
}

describe('serverSettingsOf', () => {
  it('refuses a blank or malformed name first', () => {
    expect(serverSettingsOf(blankServerValues()).problem).toBe('invalidName')
    const bad = { ...blankServerValues(), name: 'has space' }
    expect(serverSettingsOf(bad).problem).toBe('invalidName')
  })

  it('parses one stdio argument and environment line at a time', () => {
    const values = {
      ...blankServerValues(),
      name: 'filesystem',
      command: 'npx',
      argsText: '-y\n@modelcontextprotocol/server-filesystem\n\n.',
      envText: 'API_KEY=secret\n',
    }
    const parsed = serverSettingsOf(values)
    expect(parsed.problem).toBeUndefined()
    expect(parsed.settings).toEqual({
      name: 'filesystem',
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      env: { API_KEY: 'secret' },
      cwd: '',
    } satisfies McpServerSettings)
  })

  it('refuses an environment line without NAME=VALUE', () => {
    const values = { ...blankServerValues(), name: 'filesystem', command: 'npx', envText: 'API_KEY' }
    expect(serverSettingsOf(values).problem).toBe('invalidEnv')
  })

  it('refuses a relative or non-http endpoint', () => {
    const values: McpServerValues = {
      ...blankServerValues(), name: 'remote', transport: 'streamable-http', url: 'example.com/mcp',
    }
    expect(serverSettingsOf(values).problem).toBe('invalidUrl')
  })

  it('parses header lines on their first colon', () => {
    const values: McpServerValues = {
      ...blankServerValues(),
      name: 'remote',
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
      headersText: 'Authorization: Bearer abc\nX-Base: https://example.com\n',
    }
    const parsed = serverSettingsOf(values)
    expect(parsed.settings).toEqual({
      name: 'remote',
      enabled: true,
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer abc', 'X-Base': 'https://example.com' },
    } satisfies McpServerSettings)
  })
})

describe('serverValuesOf', () => {
  it('round-trips a stdio declaration through the form', () => {
    const values = serverValuesOf(status())
    expect(values).toEqual({
      name: 'filesystem',
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      argsText: '-y\n@modelcontextprotocol/server-filesystem\n.',
      envText: 'API_KEY=secret',
      cwd: '',
      url: '',
      headersText: '',
    })
    expect(serverSettingsOf(values).settings).toEqual({
      name: 'filesystem',
      enabled: true,
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      env: { API_KEY: 'secret' },
      cwd: '',
    } satisfies McpServerSettings)
  })

  it('round-trips an http declaration through the form', () => {
    const values = serverValuesOf(status({
      transport: 'streamable-http',
      args: [],
      env: {},
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer abc' },
    }))
    expect(values.url).toBe('https://example.com/mcp')
    expect(values.headersText).toBe('Authorization: Bearer abc')
    expect(serverSettingsOf(values).settings).toEqual({
      name: 'filesystem',
      enabled: true,
      transport: 'streamable-http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer abc' },
    } satisfies McpServerSettings)
  })
})
