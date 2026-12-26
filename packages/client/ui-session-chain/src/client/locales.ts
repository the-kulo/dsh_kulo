/** Session Chain Web dictionaries. */

/** Locale namespace owned by the Session Chain Web UI. */
export const NS = 'session-chain'

/** Simplified Chinese dictionary and key source. */
export const zh = {
  'tab.label': '任务链',
  empty: '此会话暂无任务链，可用 chain_create 创建',
  title: '任务链：{title}',
  'status.active': '进行中',
  'status.blocked': '已阻塞',
  'status.completed': '已完成',
  'status.aborted': '已中止',
  'task.pending': '等待',
  'task.running': '运行中',
  'task.retrying': '重试中',
  'task.succeeded': '成功',
  'task.failed': '失败',
  'task.skipped': '已跳过',
  attempt: '第 {attempt} 次',
  dependencies: '依赖 {ids}',
  child: '子会话',
  result: '结果',
  failure: '失败',
} as const

/** English dictionary. */
export const en: Record<keyof typeof zh, string> = {
  'tab.label': 'Chain',
  empty: 'No chain in this session; create one with chain_create',
  title: 'Chain: {title}',
  'status.active': 'Active',
  'status.blocked': 'Blocked',
  'status.completed': 'Completed',
  'status.aborted': 'Aborted',
  'task.pending': 'Pending',
  'task.running': 'Running',
  'task.retrying': 'Retrying',
  'task.succeeded': 'Succeeded',
  'task.failed': 'Failed',
  'task.skipped': 'Skipped',
  attempt: 'Attempt {attempt}',
  dependencies: 'Depends on {ids}',
  child: 'Child session',
  result: 'Result',
  failure: 'Failure',
}

/** Locale key of the Session Chain namespace. */
export type ChainKey = keyof typeof zh
