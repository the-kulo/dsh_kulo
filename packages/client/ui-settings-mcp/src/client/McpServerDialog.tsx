/**
 * Create and edit dialog for one MCP server declaration: identity, transport,
 * and the fields that transport owns.
 * @module @deepseek-ai/dsh-client-ui-settings-mcp/client/McpServerDialog
 */

import { useState } from 'react'
import type { McpServerSettings, McpServerStatus, McpServerTransport } from '@deepseek-ai/dsh-mcp-settings/types'
import { Button, Input, Modal, SegmentedControl, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './McpServerDialog.module.css'

/** Dictionary namespace whose copy this dialog renders. */
type NS = 'settings.mcp'

/** Server-name grammar the Host validates; kept in sync with the Host schema. */
const SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/u

/** Absolute HTTP(S) endpoint grammar the Host validates. */
const HTTP_URL = /^https?:\/\/\S+$/u

/** The editable fields of one MCP server declaration. */
export interface McpServerValues {
  readonly name: string
  readonly enabled: boolean
  readonly transport: McpServerTransport
  readonly command: string
  /** One argument per line. */
  readonly argsText: string
  /** One `NAME=VALUE` per line. */
  readonly envText: string
  /** stdio working directory; empty inherits the Host process directory. */
  readonly cwd: string
  /** Per-tool-call timeout in milliseconds; empty keeps the client default. */
  readonly timeoutText: string
  readonly url: string
  /** One `Name: value` per line. */
  readonly headersText: string
}

/** The blank form for a new server. */
export function blankServerValues(): McpServerValues {
  return {
    name: '', enabled: true, transport: 'stdio',
    command: '', argsText: '', envText: '', cwd: '', timeoutText: '', url: '', headersText: '',
  }
}

/** Read the editable fields of one loaded server status. */
export function serverValuesOf(server: McpServerStatus): McpServerValues {
  return {
    name: server.name,
    enabled: server.enabled,
    transport: server.transport,
    command: server.command ?? '',
    argsText: server.args.join('\n'),
    envText: recordToLines(server.env, '=', ''),
    cwd: server.cwd ?? '',
    timeoutText: server.toolCallTimeoutMs === undefined ? '' : String(server.toolCallTimeoutMs),
    url: server.url ?? '',
    headersText: recordToLines(server.headers, ':', ' '),
  }
}

/** Which field of the form is refusal-worthy; the key doubles as locale copy. */
export type ServerValuesProblem = 'invalidName' | 'invalidCommand' | 'invalidUrl' | 'invalidEnv' | 'invalidHeaders' | 'invalidTimeout'

/** Parse the optional timeout field; blank keeps the client default. */
function parseTimeout(text: string): { readonly timeoutMs?: number; readonly problem?: 'invalidTimeout' } {
  const trimmed = text.trim()
  if (trimmed === '') return {}
  if (!/^\d+$/u.test(trimmed)) return { problem: 'invalidTimeout' }
  const timeoutMs = Number(trimmed)
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) return { problem: 'invalidTimeout' }
  return { timeoutMs }
}

/** Render one record as `key + separator + gap + value` lines. */
function recordToLines(record: Readonly<Record<string, string>>, separator: string, gap: string): string {
  return Object.entries(record).map(([key, value]) => `${key}${separator}${gap}${value}`).join('\n')
}

/** Parse `key + separator + value` lines; undefined when any line is malformed. */
function parseLines(text: string, separator: string): Record<string, string> | undefined {
  const result: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const at = trimmed.indexOf(separator)
    if (at <= 0) return undefined
    const key = trimmed.slice(0, at).trim()
    if (key === '') return undefined
    result[key] = trimmed.slice(at + separator.length).trimStart()
  }
  return result
}

/**
 * Build the Host declaration from one form.
 * @param values - the form fields.
 * @returns the declaration, or the first field that refuses the input.
 */
export function serverSettingsOf(values: McpServerValues): { readonly settings?: McpServerSettings; readonly problem?: ServerValuesProblem } {
  const name = values.name.trim()
  if (!SERVER_NAME.test(name)) return { problem: 'invalidName' }
  if (values.transport === 'stdio') {
    const command = values.command.trim()
    if (command === '') return { problem: 'invalidCommand' }
    const env = parseLines(values.envText, '=')
    if (env === undefined) return { problem: 'invalidEnv' }
    const timeout = parseTimeout(values.timeoutText)
    if (timeout.problem !== undefined) return { problem: timeout.problem }
    return {
      settings: {
        name,
        enabled: values.enabled,
        transport: 'stdio',
        command,
        args: values.argsText.split('\n').map(line => line.trim()).filter(line => line !== ''),
        env,
        cwd: values.cwd.trim(),
        ...timeout.timeoutMs === undefined ? {} : { toolCallTimeoutMs: timeout.timeoutMs },
      },
    }
  }
  const url = values.url.trim()
  if (!HTTP_URL.test(url)) return { problem: 'invalidUrl' }
  const headers = parseLines(values.headersText, ':')
  if (headers === undefined) return { problem: 'invalidHeaders' }
  const timeout = parseTimeout(values.timeoutText)
  if (timeout.problem !== undefined) return { problem: timeout.problem }
  return {
    settings: {
      name,
      enabled: values.enabled,
      transport: 'streamable-http',
      url,
      headers,
      ...timeout.timeoutMs === undefined ? {} : { toolCallTimeoutMs: timeout.timeoutMs },
    },
  }
}

/** Props of the MCP server create/edit dialog. */
export interface McpServerDialogProps {
  /** Whether the dialog rewrites an existing server instead of adding one. */
  readonly editing: boolean
  /** The form's initial values; the parent keys the dialog so they reset per server. */
  readonly values: McpServerValues
  /** Whether a save is in flight. */
  readonly busy: boolean
  /** The first validation refusal, already localized, or null. */
  readonly failure: string | null
  /** Translate seat of the MCP Settings namespace. */
  readonly t: TranslateNS<NS>
  /** Close the dialog without saving. */
  readonly onClose: () => void
  /** Submit the edited values. */
  readonly onSubmit: (values: McpServerValues) => void
}

/** Render the MCP server create/edit dialog. */
export function McpServerDialog({
  editing, values, busy, failure, t, onClose, onSubmit,
}: McpServerDialogProps): React.ReactElement {
  const [name, setName] = useState(values.name)
  const [enabled, setEnabled] = useState(values.enabled)
  const [transport, setTransport] = useState<McpServerTransport>(values.transport)
  const [command, setCommand] = useState(values.command)
  const [argsText, setArgsText] = useState(values.argsText)
  const [envText, setEnvText] = useState(values.envText)
  const [cwd, setCwd] = useState(values.cwd)
  const [timeoutText, setTimeoutText] = useState(values.timeoutText)
  const [url, setUrl] = useState(values.url)
  const [headersText, setHeadersText] = useState(values.headersText)
  const nameValid = SERVER_NAME.test(name.trim())
  const submit = (): void => {
    onSubmit({
      name, enabled, transport, command, argsText, envText, cwd, timeoutText, url, headersText,
    })
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('editTitle') : t('createTitle')}
      closeLabel={t('close')}
      description={editing ? t('editDescription') : t('createDescription')}
      className={css.dialog as string}
      contentClassName={css.content as string}
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={busy || (!editing && !nameValid)} onClick={submit}>{t('save')}</Button>
        </>
      )}
    >
      <label className={css.field}>
        <span className={css.label}>{t('nameLabel')}</span>
        <Input
          className={css.input as string}
          value={name}
          disabled={editing || busy}
          aria-label={t('nameLabel')}
          placeholder={t('namePlaceholder')}
          onChange={(event) => { setName(event.target.value) }}
        />
        {editing ? null : <span className={css.hint}>{t('nameHint')}</span>}
      </label>
      <label className={css.field}>
        <span className={css.label}>{t('transportLabel')}</span>
        <SegmentedControl
          id="mcp-transport"
          value={transport}
          disabled={editing || busy}
          label={t('transportLabel')}
          options={[
            { value: 'stdio', label: t('transportStdio') },
            { value: 'streamable-http', label: t('transportHttp') },
          ]}
          onChange={setTransport}
        />
      </label>
      {transport === 'stdio' ? (
        <>
          <label className={css.field}>
            <span className={css.label}>{t('commandLabel')}</span>
            <Input
              className={css.input as string}
              value={command}
              disabled={busy}
              aria-label={t('commandLabel')}
              placeholder={t('commandPlaceholder')}
              onChange={(event) => { setCommand(event.target.value) }}
            />
          </label>
          <label className={css.field}>
            <span className={css.label}>{t('argsLabel')}</span>
            <textarea
              className={css.textarea}
              value={argsText}
              disabled={busy}
              aria-label={t('argsLabel')}
              placeholder={t('argsPlaceholder')}
              onChange={(event) => { setArgsText(event.target.value) }}
            />
          </label>
          <label className={css.field}>
            <span className={css.label}>{t('envLabel')}</span>
            <textarea
              className={css.textarea}
              value={envText}
              disabled={busy}
              aria-label={t('envLabel')}
              placeholder={t('envPlaceholder')}
              onChange={(event) => { setEnvText(event.target.value) }}
            />
          </label>
          <label className={css.field}>
            <span className={css.label}>{t('cwdLabel')}</span>
            <Input
              className={css.input as string}
              value={cwd}
              disabled={busy}
              aria-label={t('cwdLabel')}
              placeholder={t('cwdPlaceholder')}
              onChange={(event) => { setCwd(event.target.value) }}
            />
          </label>
        </>
      ) : (
        <>
          <label className={css.field}>
            <span className={css.label}>{t('urlLabel')}</span>
            <Input
              className={css.input as string}
              value={url}
              disabled={busy}
              aria-label={t('urlLabel')}
              placeholder={t('urlPlaceholder')}
              onChange={(event) => { setUrl(event.target.value) }}
            />
          </label>
          <label className={css.field}>
            <span className={css.label}>{t('headersLabel')}</span>
            <textarea
              className={css.textarea}
              value={headersText}
              disabled={busy}
              aria-label={t('headersLabel')}
              placeholder={t('headersPlaceholder')}
              onChange={(event) => { setHeadersText(event.target.value) }}
            />
          </label>
        </>
      )}
      <label className={css.field}>
        <span className={css.label}>{t('timeoutLabel')}</span>
        <Input
          className={css.input as string}
          value={timeoutText}
          disabled={busy}
          aria-label={t('timeoutLabel')}
          placeholder={t('timeoutPlaceholder')}
          onChange={(event) => { setTimeoutText(event.target.value) }}
        />
        <span className={css.hint}>{t('timeoutHint')}</span>
      </label>
      <div className={css.switches}>
        <label className={css.switchLabel}>
          <Switch checked={enabled} label={t('enabledLabel')} disabled={busy} onChange={setEnabled} />
          <span>{t('enabledLabel')}</span>
        </label>
      </div>
      {failure === null ? null : <p className={css.error} role="alert">{failure}</p>}
    </Modal>
  )
}
