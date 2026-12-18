/**
 * Generic pi-ai-backed LLM adapter plugin. One plugin instance owns a dict of
 * provider routes; a route naming an installed pi-ai provider inherits that
 * provider's endpoint, protocol, and model catalog as defaults, and a route
 * pi-ai does not ship is declared outright. Profile facts resolve per request
 * over the optional `llm-pi-ai` user-settings section and the optional
 * credential seam, so a changed key, endpoint, model, or knob reaches the next
 * request without a restart; a changed *route set* (or a route's
 * registration-captured retry policy) re-registers the same adapter instance
 * in place.
 *
 * ```yaml
 * - id: llm
 *   name: '@deepseek-ai/dsh-llm-pi-ai'
 *   config:
 *     providers:
 *       # Catalog route: everything but the credential comes from pi-ai.
 *       openai:
 *         apiKeyEnv: OPENAI_API_KEY
 *         retryPolicy:
 *           mode: normal
 *           maxRetries: 2
 *       # Catalog route with the catalog narrowed and one capacity corrected.
 *       anthropic:
 *         apiKeyEnv: ANTHROPIC_API_KEY
 *         models:
 *           - id: claude-sonnet-4-5
 *             contextWindow: 200000
 *       # Hand-declared route: pi-ai ships nothing under this key.
 *       acme-gateway:
 *         displayName: Acme Gateway
 *         apiKeyEnv: ACME_GATEWAY_API_KEY
 *         api: openai-completions
 *         baseURL: https://gateway.acme.example/v1
 *         # Reasoning dialect for a URL pi-ai cannot recognize.
 *         compat:
 *           thinkingFormat: deepseek
 *         # Discovery probes each newly listed model with one 1x1 PNG unless the
 *         # endpoint declares input modalities; false withdraws those requests.
 *         imageInputProbe: false
 *         models:
 *           - id: acme-large
 *             name: Acme Large
 *             contextWindow: 65536
 *             maxTokens: 4096
 *           - id: acme-think
 *             name: Acme Think
 *             contextWindow: 262144
 *             maxTokens: 32768
 *             # key = selectable level, value = wire spelling; only off may
 *             # leave the value empty (supported, send nothing).
 *             reasoningEfforts:
 *               off:
 *               high: high
 *               max: ultra
 * ```
 *
 * @module @deepseek-ai/dsh-llm-pi-ai
 */
import type {} from '@deepseek-ai/dsh-settings'

import type {} from '@deepseek-ai/cordis-plugin-loader'

import type { Context } from '@deepseek-ai/cordis'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import { assertUsableApiKey, LlmError, resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import type {
  AdapterRegistrationHandle, DirectoryRegistrationHandle, LlmConfigurableProvider, LlmDiscoveredModel, LlmModelRefreshResult,
} from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-fs'
import type { Api, Model } from '@earendil-works/pi-ai'
import { deepEqualJson } from '@deepseek-ai/dsh-util-values'
import { PiAiAdapter } from './adapter.ts'
import { authContextFrom, credentialStoreFrom } from './auth.ts'
import { catalogModels, catalogProvider, catalogProviderIds, materializeDiscoveredModels } from './catalog.ts'
import { assertServiceable, Config, DEFAULT_CONTEXT_WINDOW, DEFAULT_INPUT, DEFAULT_MAX_TOKENS, resolveProfiles } from './config.ts'
import type { ResolvedPiAiProviderProfile } from './config.ts'
import { discoverModels } from './discovery.ts'
import type { StoredModelDiscoveryProfile } from './discovery.ts'
import { registerPiAiFlows } from './login.ts'
import { providerDefaultsOf } from './provider-data.ts'

export { PiAiAdapter } from './adapter.ts'
export type { PiAiAdapterOptions } from './adapter.ts'
export { Config } from './config.ts'
export type {
  Options,
  PiAiCompatProfile,
  PiAiModality,
  PiAiModelOverride,
  PiAiModelProfile,
  PiAiProviderProfile,
  PiAiReasoningEfforts,
  PiAiThinkingFormat,
  ResolvedPiAiProviderProfile,
} from './config.ts'
export { recordKeyFor } from './auth.ts'
export { supportedProtocols } from './provider.ts'

export const name = 'llm-pi-ai'
export const inject = ['llm']

const NS = 'llm-pi-ai'

/** Startup diagnostics tag, matching the channel the DeepSeek listing lines use. */
const LOG_TAG = `[${NS}]`

/**
 * The registry captures these per route; a change here must re-register.
 * Sorted by provider so a settings document that merely reorders its keys is
 * not mistaken for a route change.
 */
function registrationFacts(profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile>): unknown {
  return [...profiles.entries()]
    // `displayName` rides along because the registry hands it to every selector
    // through `providerInfo()`: a rename that did not re-register would leave
    // the old label showing until some unrelated fact happened to change.
    .map(([provider, profile]) => ({
      provider,
      displayName: profile.displayName,
      retryPolicy: profile.retryPolicy,
    }))
    .sort((left, right) => left.provider.localeCompare(right.provider))
}

/**
 * The configurable-provider directory: every installed catalog route, plus
 * every route the current profiles declare. A hand-declared route has no
 * catalog entry, so without this union it would have no settings address and
 * configuration surfaces could neither show nor edit it. A catalog route also
 * carries its catalog endpoint and native authentication, which a settings
 * editor shows while the profile leaves the endpoint or the credential
 * reference unset.
 * @param profiles - the currently resolved provider profiles.
 * @returns the directory entries in catalog order, declared routes last.
 */
function directoryEntries(
  profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile>,
  settingsNs: string,
): LlmConfigurableProvider[] {
  const entries = new Map<string, LlmConfigurableProvider>()
  const declare = (provider: string, displayName: string, error?: string): void => {
    const installed = catalogProvider(provider)
    entries.set(provider, {
      provider,
      displayName,
      settingsNs,
      settingsPath: ['providers', provider],
      // Membership of the installed catalog, not of the settings document:
      // narrowing a shipped provider's models stores a profile too, and that
      // route is still one pi-ai knows.
      declared: installed === undefined,
      ...installed === undefined ? {} : providerDefaultsOf(installed),
      ...error === undefined ? {} : { error },
    })
  }
  for (const provider of catalogProviderIds()) declare(provider, provider)
  for (const [provider, profile] of profiles) declare(provider, profile.displayName, profile.catalogError)
  return [...entries.values()]
}

/** Whether a provider's deployment headers already carry a credential. */
function hasAuthorizationHeader(headers: Readonly<Record<string, string>> | undefined): boolean {
  return Object.keys(headers ?? {}).some(name => name.toLowerCase() === 'authorization')
}

/**
 * The one wire protocol every installed-catalog model on a route agrees on,
 * when one exists. This is the protocol runtime discovery interrogates for a
 * catalog route that did not override it; a mixed-api catalog route has no such
 * answer and is skipped.
 * @param provider - provider route key.
 * @returns the shared protocol, or `undefined` when none is unambiguous.
 */
function sharedCatalogApi(provider: string): string | undefined {
  const apis = new Set([...catalogModels(provider).values()].map(model => model.api))
  return apis.size === 1 ? [...apis][0] : undefined
}

/** Register one generic pi-ai adapter for all configured provider routes. */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  const settingsNs = ctx.fiber.entry?.options.id ?? NS
  let lastRaw: ReturnType<Config['providers']['get']> | undefined
  let memoized: ReadonlyMap<string, ResolvedPiAiProviderProfile> | undefined
  /**
   * The resolved profiles for the current configuration, memoized by the raw
   * snapshot's identity — which is also what makes the adapter's own snapshot
   * stable across operations that observe no change.
   *
   * Catalog diagnostics stay in the snapshot beside serviceable models, so
   * stored configuration remains visible after an installed catalog changes.
   * Scalar configuration errors still reject resolution.
   */
  const profiles = (): ReadonlyMap<string, ResolvedPiAiProviderProfile> => {
    const raw = config.providers.get()
    if (raw === lastRaw && memoized !== undefined) return memoized
    const next = resolveProfiles(structuredClone(raw) as import('./config.ts').Options['providers'], 'deferred')
    lastRaw = raw
    memoized = next
    return next
  }
  profiles()
  ctx.on('internal/config', function (this: import('@deepseek-ai/cordis').Fiber, _raw, next) {
    const raw: unknown = next()
    if (this !== ctx.fiber) return raw
    const candidate = Config(raw as import('./config.ts').Options)
    assertServiceable(
      { providers: structuredClone(candidate.providers.get()) } as import('./config.ts').Options,
      { providers: structuredClone(config.providers.get()) } as import('./config.ts').Options,
    )
    return raw
  })

  const resolveApiKey = async (
    provider: string,
    profile: ResolvedPiAiProviderProfile,
  ): Promise<string | undefined> => {
    const ref = profile.apiKeyEnv
    // Only a profile that names no credential at all defers to pi-ai's
    // provider-native discovery. Once one is named, a miss must fail loud:
    // handing pi-ai `undefined` would let it pick up an unrelated ambient key
    // (OPENAI_API_KEY and friends), billing another tenant for a request the
    // deployment meant to authenticate differently.
    if (ref === undefined) return undefined
    const credentials = ctx.get('credentials')
    const hit = credentials !== undefined
      ? (await credentials.resolve(ref))?.value
      // Without the seam the environment is the whole credential plane.
      : launchEnvironmentOf(ctx).get(ref)?.value
    if (hit !== undefined && hit.length > 0) return assertUsableApiKey(hit, 'llm-pi-ai', ref)
    throw new LlmError(
      `llm-pi-ai: no credential for provider route "${provider}"; its profile resolves ${ref}, which is not`
      + ` set — store ${ref} through the credentials service (the web Models page writes it) or export it,`
      + ' and remove apiKeyEnv only if this provider should authenticate from pi-ai\'s own environment discovery',
      'MISSING_CREDENTIAL',
    )
  }

  // One store and one ambient context for the whole plugin instance: both read
  // through `ctx` per call, so they stay correct across the collection rebuilds
  // a configuration change causes, and a sign-in survives one.
  const auth = { credentials: credentialStoreFrom(ctx), authContext: authContextFrom(ctx) }
  // Runtime-discovered models by provider route, materialized from endpoint
  // listings. Configuration stays the baseline; this overlay only ever adds,
  // and it is rebuilt (never persisted) by each refresh. The map is replaced,
  // not mutated, so the adapter's reference-comparing snapshot rebuilds when a
  // refresh changes its contents.
  let discoveredModels = new Map<string, readonly Model<Api>[]>()
  const adapter = new PiAiAdapter({
    profiles,
    resolveApiKey,
    auth,
    discovered: () => discoveredModels,
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments,
      hostPath => ctx.get('fs')?.processPathFromHostPath(hostPath),
      ref,
    ),
    onReplayDegrade: ({ provider, model, reason }) => {
      ctx.logger.warn(
        `llm-pi-ai: unusable replay state on assistant history for route "${provider}/${model}";`
        + ` sending that message as provider-neutral content (${reason})`,
      )
    },
  })
  // Independent of the route set: signing in is what makes a route worth
  // adding, so the flows are offered before any profile names their provider.
  // Scoped to the authorization seam rather than injected outright, because a
  // composition without it (headless, ACP) simply has no surface to sign in
  // from, while everything else this plugin does still works.
  ctx.inject(['authorization'], (authorized) => { registerPiAiFlows(authorized, auth) })
  // The full installed catalog is configurable from the moment the plugin
  // mounts — dormant or not — so configuration surfaces can offer every
  // pi-ai provider before any route exists. Hand-declared routes join it as
  // profiles appear, and leave with them.
  let directory: DirectoryRegistrationHandle | undefined
  let directoryFacts: unknown
  const ensureDirectory = (): void => {
    const entries = directoryEntries(profiles(), settingsNs)
    if (deepEqualJson(entries, directoryFacts)) return
    // Atomic replace, never dispose-then-register: a route another adapter
    // family already declares (a profile keyed `deepseek-official`) would
    // otherwise leave this plugin's whole directory withdrawn and the Models
    // page empty. The candidate set is validated first, so a collision keeps
    // the previous entries serving and only costs a diagnostic.
    if (directory === undefined) {
      directory = ctx.llm.registerConfigurableProviders(entries)
    } else {
      directory.replace(entries)
    }
    directoryFacts = entries
  }
  ensureDirectory()
  /** Host-owned request inputs for discovery of one configured route. */
  const storedDiscoveryProfile = (
    provider: string | undefined,
  ): StoredModelDiscoveryProfile | undefined => {
    if (provider === undefined) return undefined
    const profile = profiles().get(provider)
    if (profile === undefined) return undefined
    return {
      headers: profile.headers,
      resolveApiKey: () => resolveApiKey(provider, profile),
    }
  }
  // Interrogating an endpoint is a configuration-time action over a draft, so
  // it is offered for the whole namespace rather than per route: the provider
  // a surface is adding does not exist yet. The draft is the whole request
  // except the stored credential and deployment-owned headers: the curated UI
  // accepts neither, so an already-configured route supplies both inside the
  // Host rather than widening the discovery request.
  ctx.llm.registerModelDiscovery(settingsNs, (request, signal) => discoverModels(
    { ...request, ...signal === undefined ? {} : { signal } },
    () => storedDiscoveryProfile(request.provider),
  ))
  // Runtime catalog refresh: interrogate every configured route that has a
  // listable endpoint and a usable credential, materialize the newly advertised
  // models, probe undisclosed image capabilities, and overlay them on the
  // adapter's collection. Listing failures are reported per provider; an
  // inconclusive capability probe leaves that model's defaults and warns.
  let inflightRefresh: Promise<LlmModelRefreshResult[]> | undefined
  /** Probe unknown image capabilities before making discovery candidates visible. */
  const resolveDiscoveredInputs = async (
    provider: string,
    profile: ResolvedPiAiProviderProfile,
    discovered: readonly LlmDiscoveredModel[],
    materialized: readonly Model<Api>[],
  ): Promise<readonly Model<Api>[]> => {
    const previous = discoveredModels.get(provider) ?? []
    const resolved: Model<Api>[] = []
    let budget = profile.imageInputProbeLimit
    for (const [index, model] of materialized.entries()) {
      // A declaration anywhere above the fallback answers for the model: the
      // endpoint's own modalities, this route's explicit override, or a default
      // that already claims image input. Only an unclaimed capability is probed.
      const declared = profile.modelOverrides?.[model.id]?.input
      if (discovered[index]?.inputModalities !== undefined
        || (declared !== undefined && declared.length > 0)
        || model.input.includes('image')) {
        resolved.push(model)
        continue
      }
      const known = previous.find(candidate => candidate.id === model.id
        && candidate.api === model.api && candidate.baseUrl === model.baseUrl)
      if (known?.input.includes('image')) {
        // Successful observations survive refreshes without another billable
        // request; failed or absent observations are tried again below.
        resolved.push({ ...model, input: [...known.input] })
        continue
      }
      // Unprobed candidates keep the fallback and are considered again on the
      // next refresh, so a long listing converges without one refresh paying
      // for every model it names.
      if (profile.imageInputProbe === false || budget <= 0) {
        resolved.push(model)
        continue
      }
      budget--
      try {
        await adapter.probeImageInput(profile, model)
        resolved.push({ ...model, input: [...model.input, 'image'] })
      } catch (error: unknown) {
        resolved.push(model)
        ctx.logger.warn(
          `llm-pi-ai: image-input probe for "${provider}/${model.id}" was inconclusive;`
          + ` keeping its configured input modalities and retrying on the next refresh:`
          + ` ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    return resolved
  }
  const refreshOne = async (
    provider: string,
    profile: ResolvedPiAiProviderProfile,
  ): Promise<LlmModelRefreshResult> => {
    if (profile.discovery === false) {
      return { provider, status: 'skipped', added: 0, reason: 'runtime discovery is disabled for this provider' }
    }
    // A route the installed catalog fully describes is already served from it:
    // the installed catalog is refreshed by upgrading pi-ai, and interrogating
    // the endpoint would list every non-chat model the vendor hosts. Only a
    // hand-declared route, or a catalog route the profile repoints at its own
    // endpoint, is interrogated over the wire.
    if (catalogModels(provider).size > 0 && profile.baseURL === undefined) {
      return { provider, status: 'skipped', added: 0, reason: 'the installed catalog already serves this route' }
    }
    const api = profile.api ?? sharedCatalogApi(provider)
    const baseURL = profile.baseURL ?? catalogProvider(provider)?.baseUrl
    if (api === undefined) {
      return { provider, status: 'skipped', added: 0, reason: 'the route speaks no single protocol to interrogate' }
    }
    if (baseURL === undefined) {
      return { provider, status: 'skipped', added: 0, reason: 'the route has no endpoint to interrogate' }
    }
    let apiKey: string | undefined
    try {
      apiKey = await resolveApiKey(provider, profile)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (!(error instanceof LlmError && error.code === 'MISSING_CREDENTIAL')
        || !hasAuthorizationHeader(profile.headers)) {
        return { provider, status: 'skipped', added: 0, reason: message }
      }
      // A deployment-owned Authorization header still authenticates a keyless probe.
    }
    let discovered: readonly LlmDiscoveredModel[]
    try {
      discovered = await discoverModels(
        { baseURL, api, ...apiKey === undefined ? {} : { apiKey } },
        () => ({ headers: profile.headers, resolveApiKey: () => Promise.resolve(undefined) }),
      )
    } catch (error) {
      return { provider, status: 'failed', added: 0, reason: error instanceof Error ? error.message : String(error) }
    }
    const baseline = new Set(profile.piProvider?.getModels().map(model => model.id) ?? [])
    const fresh = discovered.filter(model => !baseline.has(model.id))
    if (fresh.length === 0) {
      const next = new Map(discoveredModels)
      next.delete(provider)
      discoveredModels = next
      return { provider, status: 'refreshed', added: 0 }
    }
    let materialized: readonly Model<Api>[]
    try {
      materialized = materializeDiscoveredModels({
        provider,
        api,
        baseURL,
        defaultContextWindow: profile.defaultContextWindow ?? DEFAULT_CONTEXT_WINDOW,
        defaultMaxTokens: profile.defaultMaxTokens ?? DEFAULT_MAX_TOKENS,
        defaultInput: profile.defaultInput ?? [...DEFAULT_INPUT],
        ...profile.compat === undefined ? {} : { compat: profile.compat },
      }, fresh)
    } catch (error) {
      return { provider, status: 'failed', added: 0, reason: error instanceof Error ? error.message : String(error) }
    }
    materialized = await resolveDiscoveredInputs(provider, profile, fresh, materialized)
    const next = new Map(discoveredModels)
    next.set(provider, materialized)
    discoveredModels = next
    return { provider, status: 'refreshed', added: materialized.length }
  }
  const refreshModels = (): Promise<LlmModelRefreshResult[]> => {
    if (inflightRefresh !== undefined) return inflightRefresh
    const run = (async (): Promise<LlmModelRefreshResult[]> => {
      const results: LlmModelRefreshResult[] = []
      for (const [provider, profile] of profiles()) {
        results.push(await refreshOne(provider, profile))
      }
      return results
    })()
    inflightRefresh = run.finally(() => { inflightRefresh = undefined })
    return inflightRefresh
  }
  ctx.llm.registerModelRefresher(refreshModels)
  // Startup report: name every configured route and the catalog it serves. A
  // hand-declared profile carries its models in configuration and answers no
  // listing of its own, so the console would otherwise name only the adapters
  // that fetch a catalog over the wire. The count is configuration fact, read at
  // mount rather than after the refresh below: an endpoint probe may be slow or
  // offline, and a credential seam that has not settled yet would undercount.
  // Startup diagnostics ride stderr, the channel the DeepSeek listing lines use,
  // because `ctx.logger` has no console exporter here.
  for (const [provider, profile] of profiles()) {
    const served = profile.piProvider?.getModels().length ?? 0
    console.error(LOG_TAG, `model listing for "${provider}" loaded ${served} model(s)`)
  }
  // Warm the discovery cache without blocking boot; per-provider failures
  // surface through the Models page refresh.
  void ctx.llm.refreshModels().catch((error: unknown) => {
    console.warn(LOG_TAG, 'startup model refresh failed', error)
  })
  // Route effects bind to this apply fiber via the stable `ctx` reference,
  // even when a swap runs inside the scoped settings callback below. A bare
  // mount (zero routes) is the dormant posture: nothing registers until a
  // settings section supplies profiles, and routes drop when it empties.
  let registration: AdapterRegistrationHandle | undefined
  let registeredFacts: unknown
  const ensureRegistrationFacts = (): void => {
    const facts = registrationFacts(profiles())
    if (deepEqualJson(facts, registeredFacts)) return
    // The registry captures the route set and each route's retry policy at
    // registration, so a change to either must re-register. The swap is
    // atomic (same adapter instance, validated before anything moves): a
    // conflicting route leaves the previous routes serving requests, and
    // `registeredFacts` only advances once the registry actually holds the
    // new set — so returning to a working configuration always re-applies.
    const routes = [...profiles().keys()]
    if (registration === undefined) {
      // Dormant bare mount: nothing is registered until a section supplies
      // profiles, and an empty section keeps it that way.
      if (routes.length === 0) {
        registeredFacts = facts
        return
      }
      registration = ctx.llm.registerAdapter(routes, adapter)
    } else {
      registration.replace(routes)
    }
    registeredFacts = facts
  }
  ensureRegistrationFacts()

  ctx.on('loader/volatile-update', () => {
    try { ensureRegistrationFacts(); ensureDirectory() }
    catch (error) {
      ctx.logger.error('llm-pi-ai: configuration conflicts with an existing provider route')
      ctx.logger.error(error)
    }
  })
}
