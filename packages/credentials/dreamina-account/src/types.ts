/**
 * Client-safe 即梦 account projection. The Host reads it from the local
 * `dreamina-canvas` CLI; no credential, token, or provider payload crosses.
 * Every absent field is `null`, never `undefined`, so the Remote boundary stays
 * JSON-compatible.
 * @module @deepseek-ai/dsh-dreamina-account/types
 */

/** Why no account could be read; each reason owns its user-facing copy. */
export type DreaminaUnavailableReason =
  | 'disabled'
  | 'cli-not-found'
  | 'not-signed-in'
  | 'timeout'
  | 'failed'

/** One granted credit batch and the instant it expires, both as the CLI reports them. */
export interface DreaminaCreditBatch {
  /** Granted credits available in this batch. */
  readonly available: string
  /** ISO-8601 expiry of this batch. */
  readonly expiresAt: string
}

/** A readable 即梦 account. */
export interface DreaminaAccountReady {
  readonly status: 'ready'
  /** Platform display name of the signed-in account. */
  readonly displayName: string
  /** Total available credits. */
  readonly credits: string
  /** Individual granted batches behind the total, in CLI order. */
  readonly batches: readonly DreaminaCreditBatch[]
  /** Whether the account currently holds a membership. */
  readonly vip: boolean
  /** Membership tier label, null for an unknown tier. */
  readonly vipLevel: string | null
  /** ISO-8601 membership expiry, null when the account is not a member. */
  readonly vipExpiresAt: string | null
  /** ISO-8601 instant this snapshot was read. */
  readonly syncedAt: string
}

/** No readable account, with the reason and an optional CLI diagnostic. */
export interface DreaminaAccountUnavailable {
  readonly status: 'unavailable'
  readonly reason: DreaminaUnavailableReason
  /** Short CLI diagnostic; null when the failure produced no message. */
  readonly message: string | null
}

/** The one account view the Host publishes and the Client renders. */
export type DreaminaAccountView = DreaminaAccountReady | DreaminaAccountUnavailable

/** Generation resource types the 即梦 catalog reports. */
export type DreaminaModelType = 'image' | 'video' | 'audio' | 'model3d'

/** One 即梦 generation model resolved from the CLI catalog. */
export interface DreaminaModel {
  /** Resource type the model serves. */
  readonly type: DreaminaModelType
  /** Canonical model id accepted by `--model`. */
  readonly model: string
  /** Platform display name. */
  readonly displayName: string
  /** Catalog aliases that also resolve to this model. */
  readonly aliases: readonly string[]
}

/** Outcome of resolving one 即梦 model id against the live CLI catalog. */
export type DreaminaModelResolution =
  | { readonly status: 'resolved'; readonly model: DreaminaModel }
  | { readonly status: 'unknown' }
  | {
    readonly status: 'unavailable'
    readonly reason: DreaminaUnavailableReason
    readonly message: string | null
  }
