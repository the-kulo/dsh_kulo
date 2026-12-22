/** `connectors.skills` namespace dictionaries for the Plugins page's Skills tab. */

export type SkillsLocaleKey =
  | 'title'
  | 'reposTitle' | 'addRepository' | 'addPlaceholder' | 'add' | 'remove' | 'refresh'
  | 'discoverTitle' | 'searchPlaceholder' | 'install' | 'installing' | 'installed'
  | 'emptyDiscover' | 'emptyIndexes'
  | 'installedTitle' | 'visibleEmpty' | 'skillCount'
  | 'filterVisible' | 'emptyVisibleFilter'
  | 'scopeLine' | 'scopeDirectory'
  | 'modelInvocable' | 'userInvocable' | 'source' | 'filesCount'
  | 'uninstall'
  | 'createSkill' | 'editSkill' | 'deleteSkill'
  | 'createTitle' | 'editTitle' | 'createDescription' | 'editDescription'
  | 'nameLabel' | 'namePlaceholder' | 'nameHint'
  | 'descriptionLabel' | 'descriptionPlaceholder'
  | 'whenToUseLabel' | 'whenToUsePlaceholder'
  | 'contentLabel' | 'contentPlaceholder'
  | 'save' | 'cancel' | 'close'
  | 'deleteTitle' | 'deleteDescription' | 'deleteConfirm'
  | 'loadFailed' | 'retry'
  | 'sourceProjectDsh' | 'sourceProjectAgents' | 'sourceUserDsh' | 'sourceUserAgents'
  | 'sourceBundled' | 'sourceCustom' | 'sourceRuntime' | 'sourceOther'

/** English strings for every Skills tab locale key. */
export const en: Record<SkillsLocaleKey, string> = {
  title: 'Skills',
  reposTitle: 'Repositories',
  addRepository: 'Add repository',
  addPlaceholder: 'Index URL, such as https://example.com/skills.json',
  add: 'Add',
  remove: 'Remove',
  refresh: 'Refresh',
  discoverTitle: 'Discover',
  searchPlaceholder: 'Search skills',
  install: 'Install',
  installing: 'Installing…',
  installed: 'Installed',
  emptyDiscover: 'No skill matches this search.',
  emptyIndexes: 'Add a repository index URL to browse its skills.',
  installedTitle: 'Installed',
  visibleEmpty: 'The skill registry reports no skills right now.',
  skillCount: '{count} skills',
  filterVisible: 'Filter skills',
  emptyVisibleFilter: 'No skill matches this filter.',
  scopeLine: 'Preset {preset} · {cwd}',
  scopeDirectory: '{cwd}',
  modelInvocable: 'Model can invoke',
  userInvocable: 'User can invoke',
  source: 'Source',
  filesCount: '{count} files',
  uninstall: 'Uninstall',
  createSkill: 'New skill',
  editSkill: 'Edit',
  deleteSkill: 'Delete',
  createTitle: 'New skill',
  editTitle: 'Edit skill',
  createDescription: 'Write a skill into your user skill directory.',
  editDescription: 'Rewrite this skill\'s routing fields and instructions.',
  nameLabel: 'Name',
  namePlaceholder: 'kebab-case-name',
  nameHint: 'Lowercase letters, digits, and dashes.',
  descriptionLabel: 'Description',
  descriptionPlaceholder: 'When should the model use this skill?',
  whenToUseLabel: 'When to use',
  whenToUsePlaceholder: 'Optional extra routing guidance',
  contentLabel: 'Instructions',
  contentPlaceholder: 'Markdown instructions the model follows',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  deleteTitle: 'Delete {name}',
  deleteDescription: 'This removes the skill and its files from disk. This cannot be undone.',
  deleteConfirm: 'Delete',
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

/** Simplified Chinese strings for every Skills tab locale key. */
export const zh: Record<SkillsLocaleKey, string> = {
  title: '技能',
  reposTitle: '技能仓库',
  addRepository: '添加仓库',
  addPlaceholder: '索引 URL，例如 https://example.com/skills.json',
  add: '添加',
  remove: '移除',
  refresh: '刷新',
  discoverTitle: '发现',
  searchPlaceholder: '搜索技能',
  install: '安装',
  installing: '安装中…',
  installed: '已安装',
  emptyDiscover: '没有匹配的技能。',
  emptyIndexes: '添加一个仓库索引 URL，即可浏览其中的技能。',
  installedTitle: '已安装',
  visibleEmpty: '技能注册表当前没有报告任何技能。',
  skillCount: '{count} 个技能',
  filterVisible: '筛选技能',
  emptyVisibleFilter: '没有匹配该筛选条件的技能。',
  scopeLine: '预设 {preset} · 目录 {cwd}',
  scopeDirectory: '{cwd}',
  modelInvocable: '模型可调用',
  userInvocable: '用户可调用',
  source: '来源',
  filesCount: '{count} 个文件',
  uninstall: '卸载',
  createSkill: '新建技能',
  editSkill: '编辑',
  deleteSkill: '删除',
  createTitle: '新建技能',
  editTitle: '编辑技能',
  createDescription: '将技能写入你的用户技能目录。',
  editDescription: '重写该技能的路由字段与说明正文。',
  nameLabel: '名称',
  namePlaceholder: 'kebab-case-名称',
  nameHint: '小写字母、数字和短横线。',
  descriptionLabel: '描述',
  descriptionPlaceholder: '模型应在何时使用该技能？',
  whenToUseLabel: '使用时机',
  whenToUsePlaceholder: '可选的额外路由指引',
  contentLabel: '说明正文',
  contentPlaceholder: '模型遵循的 Markdown 说明',
  save: '保存',
  cancel: '取消',
  close: '关闭',
  deleteTitle: '删除 {name}',
  deleteDescription: '这会将该技能及其文件从磁盘移除，且无法撤销。',
  deleteConfirm: '删除',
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
