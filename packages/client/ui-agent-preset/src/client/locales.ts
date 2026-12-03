/** Locale bundles for agent-preset display names. */

/** Display copy keys the preset roster resolves. */
export type AgentPresetSettingsKey =
  | 'presetStandardName' | 'presetStandardDescription'
  | 'presetPtcName' | 'presetPtcDescription'
  | 'presetMinimalName' | 'presetMinimalDescription'
  | 'presetCordisName' | 'presetCordisDescription'
  | 'presetQuickQaName' | 'presetQuickQaDescription'
  | 'presetSecureName' | 'presetSecureDescription'

/** English copy. */
export const en: Record<AgentPresetSettingsKey, string> = {
  presetStandardName: 'Automatic orchestration',
  presetStandardDescription:
    'Full tools with automatic decisions: whether to delegate, test, research, or discuss across models, choosing models by work nature and spreading across pools.',
  presetPtcName: 'PTC mode',
  presetPtcDescription:
    'Includes all automatic-orchestration capabilities. Better suited to tasks that call tools in batches and then filter, organize, deduplicate, count, or summarize the results.',
  presetMinimalName: 'Minimal mode',
  presetMinimalDescription:
    'The agent uses a terminal and image reading, with context compaction. Useful for testing and comparing its basic performance.',
  presetCordisName: 'Creator mode',
  presetCordisDescription:
    'Customize DSH through conversation. Let the agent write plugins that add features or UI, or combine tools and prompts to create your own mode.',
  presetQuickQaName: 'Quick answers',
  presetQuickQaDescription:
    'Everyday questions with web, shell, and file tools only: no skills, delegation, plans, or scheduled work. Replies stay fast and small.',
  presetSecureName: 'Secure zone',
  presetSecureDescription:
    'Confidential conversations answered only by the self-deployed local model. No external tools and no data leaves this deployment.',
}

/** Simplified Chinese copy. */
export const zh: Record<AgentPresetSettingsKey, string> = {
  presetStandardName: '自动编排',
  presetStandardDescription: '全工具可用，自动判断是否委派、测试、调研或多模型讨论，按工作性质选模型并跨池分发。',
  presetPtcName: 'PTC 模式',
  presetPtcDescription: '包含自动编排的所有能力，更适合批量调用工具，并对结果进行筛选、整理、去重、统计或汇总的任务。',
  presetMinimalName: '极简模式',
  presetMinimalDescription: 'Agent 使用终端和图片读取工具，并支持上下文压缩，适合测试和对比其基础表现。',
  presetCordisName: '创造模式',
  presetCordisDescription: '用对话定制 DSH：让 Agent 编写插件，添加新功能或界面；也能组合工具和提示词，创建自己的模式。',
  presetQuickQaName: '轻问答',
  presetQuickQaDescription: '只用网页、终端与文件工具回答日常问题；不加载技能、委派、计划与定时任务，回复更快、更省。',
  presetSecureName: '安全区',
  presetSecureDescription: '涉密对话只由自部署本地模型回答，不提供外部工具，数据不会离开本部署。',
}

// The resolution itself is the shared fold in `dsh-agent-preset-registry/display`,
// re-exported here so the plugin inventory reads one path.
export { isBuiltInPreset, presetDisplayText } from '@deepseek-ai/dsh-agent-preset-registry/display'
export type { PresetDisplaySource, PresetDisplayText } from '@deepseek-ai/dsh-agent-preset-registry/display'
