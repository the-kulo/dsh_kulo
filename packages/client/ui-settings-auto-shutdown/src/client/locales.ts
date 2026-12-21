/** Copy for the auto-shutdown settings card. */
export const en = {
  title: 'Auto shutdown',
  description: 'Shut down the computer once every session and background job has stayed idle.',
  armed: 'Enable auto shutdown',
  idleMinutes: 'Idle time before shutdown',
  idleMinutesDescription: 'How long the host must stay idle after the last activity.',
  graceSeconds: 'Shutdown countdown',
  graceSecondsDescription: 'Seconds the system waits before powering off.',
  dryRun: 'Dry run',
  dryRunDescription: 'Log the shutdown instead of running it.',
  minutesUnit: 'min',
  secondsUnit: 's',
  saved: 'Settings saved',
  failed: 'Could not save settings',
}

/** Chinese copy for the auto-shutdown settings card. */
export const zh: Record<keyof typeof en, string> = {
  title: '自动关机',
  description: '所有会话与后台任务静默后关闭计算机。',
  armed: '启用自动关机',
  idleMinutes: '自动关机前的静默时长',
  idleMinutesDescription: '最后一次活动之后，主机需要保持静默的时间。',
  graceSeconds: '关机倒计时',
  graceSecondsDescription: '系统关机前等待的秒数。',
  dryRun: '试运行',
  dryRunDescription: '只记录关机动作，不真正执行。',
  minutesUnit: '分钟',
  secondsUnit: '秒',
  saved: '设置已保存',
  failed: '无法保存设置',
}
