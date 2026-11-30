/** `settings.skills` namespace dictionaries for the skills Settings page. */

export type SkillsLocaleKey =
  | 'title' | 'description'
  | 'reposTitle' | 'addPlaceholder' | 'add' | 'addFailed' | 'remove' | 'removeFailed' | 'refresh'
  | 'discoverTitle' | 'searchPlaceholder' | 'install' | 'installing' | 'installed' | 'installFailed'
  | 'emptyDiscover' | 'emptyIndexes'
  | 'managedTitle' | 'managedEmpty' | 'visibleTitle' | 'visibleEmpty' | 'skillCount'
  | 'scopeLine' | 'scopeDirectory'
  | 'modelInvocable' | 'userInvocable' | 'source' | 'filesCount'
  | 'uninstall' | 'uninstallFailed' | 'invocationFailed'
  | 'loading' | 'loadFailed' | 'retry'
  | 'sourceProjectDsh' | 'sourceProjectAgents' | 'sourceUserDsh' | 'sourceUserAgents'
  | 'sourceBundled' | 'sourceCustom' | 'sourceRuntime' | 'sourceOther'

/** English strings for every skills Settings locale key. */
export const en: Record<SkillsLocaleKey, string> = {
  title: 'Skills',
  description: 'Configure skill repositories, browse their skills, and manage what is installed.',
  reposTitle: 'Repositories',
  addPlaceholder: 'Index URL, such as https://example.com/skills.json',
  add: 'Add',
  addFailed: 'The repository could not be saved.',
  remove: 'Remove',
  removeFailed: 'The repository could not be removed.',
  refresh: 'Refresh',
  discoverTitle: 'Discover',
  searchPlaceholder: 'Search skills',
  install: 'Install',
  installing: 'Installing…',
  installed: 'Installed',
  installFailed: 'The skill could not be installed.',
  emptyDiscover: 'No skill matches this search.',
  emptyIndexes: 'Add a repository index URL to browse its skills.',
  managedTitle: 'Installed skills',
  managedEmpty: 'No skill has been installed from a repository yet.',
  visibleTitle: 'All visible skills',
  visibleEmpty: 'The skill registry reports no skills right now.',
  skillCount: '{count} skills',
  scopeLine: 'Preset {preset} · {cwd}',
  scopeDirectory: '{cwd}',
  modelInvocable: 'Model can invoke',
  userInvocable: 'User can invoke',
  source: 'Source',
  filesCount: '{count} files',
  uninstall: 'Uninstall',
  uninstallFailed: 'The skill could not be removed.',
  invocationFailed: 'The invocation policy could not be changed.',
  loading: 'Loading…',
  loadFailed: 'Skills could not be loaded.',
  retry: 'Retry',
  sourceProjectDsh: 'Project .dsh/skills',
  sourceProjectAgents: 'Project .agents/skills',
  sourceUserDsh: 'User .dsh/skills',
  sourceUserAgents: 'User .agents/skills',
  sourceBundled: 'Bundled',
  sourceCustom: 'Custom directory',
  sourceRuntime: 'Runtime',
  sourceOther: 'Other',
}

/** Simplified Chinese strings for every skills Settings locale key. */
export const zh: Record<SkillsLocaleKey, string> = {
  title: '技能',
  description: '配置技能仓库、浏览其中的技能，并管理已安装的内容。',
  reposTitle: '技能仓库',
  addPlaceholder: '索引 URL，例如 https://example.com/skills.json',
  add: '添加',
  addFailed: '无法保存该仓库。',
  remove: '移除',
  removeFailed: '无法移除该仓库。',
  refresh: '刷新',
  discoverTitle: '发现',
  searchPlaceholder: '搜索技能',
  install: '安装',
  installing: '安装中…',
  installed: '已安装',
  installFailed: '无法安装该技能。',
  emptyDiscover: '没有匹配的技能。',
  emptyIndexes: '添加一个仓库索引 URL，即可浏览其中的技能。',
  managedTitle: '已安装的技能',
  managedEmpty: '还没有从仓库安装过技能。',
  visibleTitle: '全部可见技能',
  visibleEmpty: '技能注册表当前没有报告任何技能。',
  skillCount: '{count} 个技能',
  scopeLine: '预设 {preset} · 目录 {cwd}',
  scopeDirectory: '{cwd}',
  modelInvocable: '模型可调用',
  userInvocable: '用户可调用',
  source: '来源',
  filesCount: '{count} 个文件',
  uninstall: '卸载',
  uninstallFailed: '无法移除该技能。',
  invocationFailed: '无法修改调用策略。',
  loading: '加载中…',
  loadFailed: '无法加载技能。',
  retry: '重试',
  sourceProjectDsh: '项目 .dsh/skills',
  sourceProjectAgents: '项目 .agents/skills',
  sourceUserDsh: '用户 .dsh/skills',
  sourceUserAgents: '用户 .agents/skills',
  sourceBundled: '内置',
  sourceCustom: '自定义目录',
  sourceRuntime: '运行时',
  sourceOther: '其他',
}
