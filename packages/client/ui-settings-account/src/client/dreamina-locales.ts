/** 即梦 account card copy, owned by the account feature. */

/** English 即梦 card dictionary. */
export const dreaminaEn = {
  title: 'Jimeng',
  glyph: '即',
  credits: 'Available credits',
  batches: 'Credit batches',
  batchUnit: 'batches',
  vip: 'Member',
  nonMember: 'Not a member',
  vipUntil: 'Member until',
  more: 'More',
  homeLink: 'Open Jimeng',
  sync: 'Sync',
  syncing: 'Syncing…',
  syncedAt: 'Synced',
  unavailableDisabled: 'Jimeng sync is turned off.',
  unavailableCliNotFound: 'The dreamina-canvas CLI was not found. Install it, or set its path in the dreamina-account plugin.',
  unavailableNotSignedIn: 'Jimeng is not signed in on this machine. Run `dreamina-canvas auth login` in a terminal, then sync again.',
  unavailableTimeout: 'The sync timed out. Try again.',
  unavailableFailed: 'The sync failed. Try again.',
} as const

/** 即梦 card locale keys. */
export type DreaminaKey = keyof typeof dreaminaEn

/** Chinese 即梦 card dictionary. */
export const dreaminaZh: Record<DreaminaKey, string> = {
  title: '即梦',
  glyph: '即',
  credits: '可用积分',
  batches: '积分明细',
  batchUnit: '批',
  vip: '会员',
  nonMember: '非会员',
  vipUntil: '会员有效期至',
  more: '更多',
  homeLink: '打开即梦',
  sync: '同步',
  syncing: '同步中…',
  syncedAt: '同步于',
  unavailableDisabled: '即梦同步已关闭。',
  unavailableCliNotFound: '未找到 dreamina-canvas CLI，请安装，或在 dreamina-account 插件中配置它的路径。',
  unavailableNotSignedIn: '本机即梦尚未登录，请先在终端执行 `dreamina-canvas auth login`，再重新同步。',
  unavailableTimeout: '同步超时，请重试。',
  unavailableFailed: '同步失败，请重试。',
}
