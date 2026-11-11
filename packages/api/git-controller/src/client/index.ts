/**
 * Client git panel plugin: installs the `gitPanel` service key and wires
 * it to the generated `ctx.remote.git` namespace.
 */

import type { Context } from '@deepseek-ai/cordis'
import { GitPanelModel } from './model.ts'
import { GitPanel } from './service.ts'
import type { IGitPanel } from './service.ts'

export type { GitPanelView, IGitPanel } from './service.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** React-free git panel state and commands. */
    gitPanel: IGitPanel
  }
}

/** Required Client Remote services. */
export const inject = ['remote', 'remote.git']

/**
 * Install the client git panel service.
 *
 * Captures `ctx.remote.git` once at apply time so every service method uses
 * the same stable namespace reference; avoids the Cordis traced-proxy
 * fiber-walk (`ctx['remote.git']`) that would throw when the namespace fiber
 * is disposed and remounted between calls.
 *
 * @param ctx - Client root Context.
 */
export function apply(ctx: Context): void {
  const gitRemote = ctx.remote.git
  const model = new GitPanelModel(gitRemote)
  new GitPanel(ctx, model, ctx.remote)
}
