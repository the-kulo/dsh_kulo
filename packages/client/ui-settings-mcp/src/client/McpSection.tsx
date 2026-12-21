/**
 * Settings MCP page: the configured server list with live state and tools, plus
 * add, edit, enable, and remove actions.
 * @module @deepseek-ai/dsh-client-ui-settings-mcp/client/McpSection
 */

import { useCallback, useEffect, useState } from 'react'
import type { McpServerSettings, McpServerStatus } from '@deepseek-ai/dsh-mcp-settings/types'
import {
  Button, IconApiOutlineRegular, IconEditOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular,
  IconTrashOutlineRegular, Modal, Switch, Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TagTone } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { McpLocaleKey } from './locales.ts'
import {
  blankServerValues, McpServerDialog, serverSettingsOf, serverValuesOf, type McpServerValues,
} from './McpServerDialog.tsx'
import css from './McpSection.module.css'

/** Remote face injected by the Client plugin. */
export interface McpSectionInjected {
  /** Read the configured servers with their live state and tools. */
  readonly servers: () => Promise<McpServerStatus[]>
  /** Replace the configured server list. */
  readonly setServers: (servers: readonly McpServerSettings[]) => Promise<void>
  /** Subscribe to Host-side catalog changes; returns the disposer. */
  readonly subscribe: (listener: () => void) => () => void
}

/** Props supplied by the Settings slot renderer. */
export type McpSectionProps = PropsRuntime<'settings.section'>
  & PropsLocale<'settings.mcp'>
  & InjectFace<McpSectionInjected>

/** The open editor: closed, creating, or rewriting one server. */
type EditorState =
  | { readonly kind: 'closed' }
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly server: McpServerStatus }

/** State label and palette for one live connection state. */
function stateKey(state: McpServerStatus['state']): McpLocaleKey {
  switch (state) {
    case 'connected': return 'stateConnected'
    case 'disconnected': return 'stateDisconnected'
    case 'disabled': return 'stateDisabled'
    case 'failed': return 'stateFailed'
  }
}

/** Tag palette for one live connection state. */
function stateTone(state: McpServerStatus['state']): TagTone {
  switch (state) {
    case 'connected': return 'success'
    case 'disconnected': return 'warning'
    case 'disabled': return 'quiet'
    case 'failed': return 'danger'
  }
}

/** The target line shown beside the transport. */
function targetOf(server: McpServerStatus): string {
  return server.transport === 'stdio'
    ? [server.command, ...server.args].filter(part => part !== '').join(' ')
    : server.url ?? ''
}

/** Rebuild the stored declaration of one status row. */
function settingsOf(server: McpServerStatus): McpServerSettings {
  // Omission keeps the MCP client default, so a server saved before the field existed round-trips unchanged.
  const timeout = server.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: server.toolCallTimeoutMs }
  return server.transport === 'stdio'
    ? {
      name: server.name,
      enabled: server.enabled,
      transport: 'stdio',
      command: server.command ?? '',
      args: [...server.args],
      env: { ...server.env },
      cwd: server.cwd ?? '',
      ...timeout,
    }
    : {
      name: server.name,
      enabled: server.enabled,
      transport: 'streamable-http',
      url: server.url ?? '',
      headers: { ...server.headers },
      ...timeout,
    }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Render the MCP Settings section. */
export function McpSection({ t, servers, setServers, subscribe }: McpSectionProps): React.ReactElement {
  const [revision, setRevision] = useState(0)
  const [rows, setRows] = useState<readonly McpServerStatus[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set<string>())
  const [editor, setEditor] = useState<EditorState>({ kind: 'closed' })
  const [editorFailure, setEditorFailure] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<McpServerStatus | null>(null)
  const [deleteFailure, setDeleteFailure] = useState<string | null>(null)

  useEffect(() => subscribe(() => { setRevision(value => value + 1) }), [subscribe])

  useEffect(() => {
    let current = true
    void servers().then(
      (value) => { if (current) setRows(value) },
      (error: unknown) => { if (current) setFailure(messageOf(error)) },
    )
    return () => { current = false }
  }, [servers, revision])

  /**
   * Run one mutating action under a busy key, report its revision, and return
   * the failure text — or null on success, so the caller keeps its surface open.
   */
  const run = useCallback(async (key: string, action: () => Promise<void>): Promise<string | null> => {
    setBusy(previous => new Set(previous).add(key))
    try {
      await action()
      setRevision(value => value + 1)
      return null
    } catch (error) {
      return messageOf(error)
    } finally {
      setBusy(previous => {
        const next = new Set(previous)
        next.delete(key)
        return next
      })
    }
  }, [])

  const openCreate = (): void => {
    setEditorFailure(null)
    setEditor({ kind: 'create' })
  }

  const openEdit = (server: McpServerStatus): void => {
    setEditorFailure(null)
    setEditor({ kind: 'edit', server })
  }

  const submitEditor = (values: McpServerValues): void => {
    if (editor.kind === 'closed') return
    const parsed = serverSettingsOf(values)
    if (parsed.settings === undefined && parsed.problem !== undefined) {
      setEditorFailure(t(parsed.problem))
      return
    }
    const settings = parsed.settings
    if (settings === undefined) return
    const current = rows ?? []
    if (editor.kind === 'create' && current.some(server => server.name === settings.name)) {
      setEditorFailure(t('duplicateName'))
      return
    }
    const next = editor.kind === 'create'
      ? [...current.map(settingsOf), settings]
      : current.map(server => server.name === settings.name ? settings : settingsOf(server))
    void (async () => {
      const error = await run('editor', async () => { await setServers(next) })
      if (error === null) {
        setEditor({ kind: 'closed' })
        setEditorFailure(null)
      } else {
        setEditorFailure(error)
      }
    })()
  }

  const confirmDelete = (): void => {
    if (deleting === null) return
    const name = deleting.name
    const next = (rows ?? []).filter(server => server.name !== name).map(settingsOf)
    void (async () => {
      const error = await run(`delete:${name}`, async () => { await setServers(next) })
      if (error === null) {
        setDeleting(null)
        setDeleteFailure(null)
      } else {
        setDeleteFailure(error)
      }
    })()
  }

  return (
    <section className={css.section}>
      <header className={css.header}>
        <div className={css.headerBody}>
          <h2 className={css.title}>{t('title')}</h2>
          <p className={css.description}>{t('description')}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          icon={<IconRefreshOutlineRegular size={16} />}
          onClick={() => { setRevision(value => value + 1) }}
        >
          {t('refresh')}
        </Button>
      </header>

      {failure === null
        ? null
        : (
          <div className={css.banner} role="alert">
            <span className={css.bannerText}>{failure}</span>
            <Button size="sm" variant="outline" onClick={() => { setFailure(null); setRevision(value => value + 1) }}>
              {t('retry')}
            </Button>
          </div>
        )}

      <section className={css.card}>
        <div className={css.cardHeader}>
          <h3 className={css.cardTitle}>{t('serversTitle')}</h3>
          <Button
            size="sm"
            variant="outline"
            icon={<IconPlusOutlineRegular size={16} />}
            disabled={busy.has('editor')}
            onClick={openCreate}
          >
            {t('addServer')}
          </Button>
        </div>
        {rows === null
          ? <p className={css.empty}>{t('loading')}</p>
          : rows.length === 0
            ? <p className={css.empty}>{t('empty')}</p>
            : rows.map((server) => {
              const working = busy.has(`delete:${server.name}`) || busy.has('editor')
              return (
                <div className={css.row} key={server.name}>
                  <span className={css.rowIcon}><IconApiOutlineRegular size={16} /></span>
                  <div className={css.rowBody}>
                    <span className={css.rowTitle}>
                      {server.name}
                      <Tag tone={stateTone(server.state)}>{t(stateKey(server.state))}</Tag>
                    </span>
                    <span className={css.rowText}>{targetOf(server)}</span>
                    {server.error === undefined
                      ? null
                      : <span className={css.rowError}>{server.error}</span>}
                    <details className={css.tools}>
                      <summary className={css.toolsSummary}>
                        {server.tools.length === 0 ? t('noTools') : t('toolCount', { count: server.tools.length })}
                      </summary>
                      <ul className={css.toolList}>
                        {server.tools.map((tool) => (
                          <li className={css.toolItem} key={tool.name}>
                            <span className={css.toolName}>{tool.name}</span>
                            <span className={css.toolDescription}>{tool.description}</span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                  <div className={css.rowActions}>
                    <Switch
                      checked={server.enabled}
                      label={t('enabledLabel')}
                      disabled={working}
                      onChange={(next) => {
                        void (async () => {
                          const error = await run(`enabled:${server.name}`, async () => {
                            await setServers((rows ?? []).map(item =>
                              item.name === server.name ? { ...settingsOf(item), enabled: next } : settingsOf(item)))
                          })
                          if (error !== null) setFailure(error)
                        })()
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<IconEditOutlineRegular size={16} />}
                      disabled={working}
                      onClick={() => { openEdit(server) }}
                    >
                      {t('editServer')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      icon={<IconTrashOutlineRegular size={16} />}
                      disabled={working}
                      onClick={() => { setDeleteFailure(null); setDeleting(server) }}
                    >
                      {t('deleteServer')}
                    </Button>
                  </div>
                </div>
              )
            })}
      </section>

      {editor.kind === 'closed'
        ? null
        : (
          <McpServerDialog
            key={editor.kind === 'edit' ? editor.server.name : 'new'}
            editing={editor.kind === 'edit'}
            values={editor.kind === 'edit' ? serverValuesOf(editor.server) : blankServerValues()}
            busy={busy.has('editor')}
            failure={editorFailure}
            t={t}
            onClose={() => { setEditor({ kind: 'closed' }); setEditorFailure(null) }}
            onSubmit={submitEditor}
          />
        )}

      {deleting === null
        ? null
        : (
          <Modal
            open
            onClose={() => { setDeleting(null); setDeleteFailure(null) }}
            title={t('deleteTitle', { name: deleting.name })}
            closeLabel={t('close')}
            className={css.dialog as string}
            footer={(
              <>
                <Button variant="outline" disabled={busy.has(`delete:${deleting.name}`)} onClick={() => { setDeleting(null); setDeleteFailure(null) }}>
                  {t('cancel')}
                </Button>
                <Button variant="primary" disabled={busy.has(`delete:${deleting.name}`)} onClick={() => { void confirmDelete() }}>
                  {t('deleteConfirm')}
                </Button>
              </>
            )}
          >
            <p className={css.dialogText}>{t('deleteDescription', { name: deleting.name })}</p>
            {deleteFailure === null ? null : <p className={css.dialogError} role="alert">{deleteFailure}</p>}
          </Modal>
        )}
    </section>
  )
}
