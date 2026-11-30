/** Deterministic ranking over {@link ModelProfile}. */

import type { ModelCostTier, ModelProfile, ModelSpeedTier, ModelWorkNature } from './types.ts'

const COST_RANK: Readonly<Record<ModelCostTier, number>> = { free: 0, low: 1, standard: 2, high: 3 }
const SPEED_RANK: Readonly<Record<ModelSpeedTier, number>> = { fast: 0, balanced: 1, slow: 2 }

const UNDECLARED_COST = 4
const UNDECLARED_SPEED = 3

function natureMatches(profile: ModelProfile, nature: ModelWorkNature | undefined): boolean {
  return nature === undefined || profile.natures.includes(nature)
}

function speedRank(profile: ModelProfile): number {
  return profile.speed === undefined ? UNDECLARED_SPEED : SPEED_RANK[profile.speed]
}

function costRank(profile: ModelProfile): number {
  return profile.cost === undefined ? UNDECLARED_COST : COST_RANK[profile.cost]
}

/**
 * Order two profiles for one request. Intelligence level first (a higher level
 * is better in every dimension); inside one level a matching work nature wins,
 * then faster declared speed, then cheaper declared price; undeclared tiers
 * sort last and remaining ties follow provider/model id order.
 * @param left - First profile.
 * @param right - Second profile.
 * @param nature - Work nature the request needs, or undefined for none.
 * @returns Negative when `left` ranks ahead of `right`.
 */
export function compareModelProfiles(left: ModelProfile, right: ModelProfile, nature?: ModelWorkNature): number {
  const level = right.level - left.level
  if (level !== 0) return level
  const natureDelta = Number(natureMatches(right, nature)) - Number(natureMatches(left, nature))
  if (natureDelta !== 0) return natureDelta
  const speed = speedRank(left) - speedRank(right)
  if (speed !== 0) return speed
  const cost = costRank(left) - costRank(right)
  if (cost !== 0) return cost
  return left.provider === right.provider
    ? left.model < right.model ? -1 : left.model > right.model ? 1 : 0
    : left.provider < right.provider ? -1 : 1
}

/**
 * Sort profiles best-first for one request.
 * @param profiles - Profiles to rank.
 * @param nature - Work nature the request needs, or undefined for none.
 * @returns a new array in ranking order.
 */
export function rankModelProfiles(
  profiles: readonly ModelProfile[],
  nature?: ModelWorkNature,
): ModelProfile[] {
  return [...profiles].sort((left, right) => compareModelProfiles(left, right, nature))
}
