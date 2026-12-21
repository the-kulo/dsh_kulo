/** Locale bundles for the Model gateway settings page. */

import type { SettingsFormLabels } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Locale keys the page renders. */
export type ModelGatewayLocaleKey =
  | 'save' | 'saving' | 'saveFailed' | 'readOnly' | 'unavailable'
  | 'close' | 'done' | 'unsavedHint'
  | 'gatewayNav' | 'gatewayTitle' | 'gatewayDescription' | 'gatewayUnavailable'
  | 'gatewayEnabled' | 'gatewayEnabledHint'
  | 'routingTitle' | 'routingDescription' | 'routingBoardHint' | 'routingBoardEmpty'
  | 'topologySource' | 'routeZoneRank' | 'routeNodeLabel'
  | 'topologyCanvas' | 'canvasFit' | 'canvasReset' | 'zoomIn' | 'zoomOut' | 'zoomValue'
  | 'routingZone' | 'routingProvider' | 'routingModel'
  | 'catalogNotListed' | 'catalogLoading' | 'catalogError' | 'catalogEmpty'
  | 'routingAdd'
  | 'routeAddTitle' | 'routeEditTitle' | 'routeEditorHint' | 'routeDelete' | 'routeCreate'
  | 'zoneWorkspace' | 'zoneQuickQa'
  | 'profileTitle' | 'profileHint'
  | 'level' | 'level1' | 'level2' | 'level3' | 'level4' | 'level5'
  | 'cost' | 'costUndeclared' | 'costFree' | 'costLow' | 'costStandard' | 'costHigh'
  | 'speed' | 'speedUndeclared' | 'speedFast' | 'speedBalanced' | 'speedSlow'
  | 'contextWindow' | 'contextWindowUndeclared'
  | 'modalities' | 'modalityText' | 'modalityImage'
  | 'natures' | 'natureCode' | 'natureTest' | 'natureResearch'
  | 'natureDiscussion' | 'natureSensitive' | 'natureSimple'
  | 'routingLevel'
  | 'gatewayConflict'
  | 'poolsTitle' | 'poolsDescription' | 'poolsEmpty' | 'poolsAdd'
  | 'poolEditTitle' | 'poolEditorHint' | 'poolDelete'
  | 'poolName' | 'poolNamePlaceholder' | 'poolUnnamed'
  | 'poolSticky' | 'poolStickyHint' | 'poolStickyBadge'
  | 'poolQuota' | 'poolQuotaHint' | 'poolQuotaPlaceholder' | 'poolQuotaPerDay' | 'poolQuotaUnlimited'
  | 'poolModels' | 'poolModelsHint' | 'poolPrefixes' | 'poolPrefixesHint'
  | 'poolAddMember' | 'poolRemoveMember' | 'poolRowModels' | 'poolRowPrefixes'
  | 'poolPickModel' | 'poolModelPlaceholder' | 'poolPrefixPlaceholder'

/** English copy. */
export const en: Record<ModelGatewayLocaleKey, string> = {
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  close: 'Close',
  done: 'Done',
  unsavedHint: 'Unsaved changes',
  gatewayNav: 'Model gateway',
  gatewayTitle: 'Model gateway',
  gatewayDescription: 'View and edit the route table used when a model request fails, ranked by each model’s six dimensions.',
  gatewayUnavailable: 'Model gateway settings are not composed in this deployment.',
  gatewayEnabled: 'Enable gateway failover',
  gatewayEnabledHint: 'When enabled, a failed request advances to the next route in ranking order: intelligence level first, then nature match, speed, and price.',
  routingTitle: 'Routing topology',
  routingDescription: 'Each zone keeps its own chain from the request, ranked by intelligence level, then nature match, declared speed, and declared price.',
  routingBoardHint: 'Drag a node by its header to rearrange; click a route node to edit its route and six-dimension profile.',
  routingBoardEmpty: 'No routes yet.',
  topologySource: 'Request',
  routeZoneRank: '#{rank} {zone}',
  routeNodeLabel: '{model} · {provider} · {ranks}',
  topologyCanvas: 'Routing topology canvas',
  canvasFit: 'Fit canvas',
  canvasReset: 'Reset layout',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  zoomValue: '{percent}%',
  routingZone: 'Zone',
  routingProvider: 'Provider',
  routingModel: 'Model',
  catalogNotListed: 'Not in model catalog',
  catalogLoading: 'Loading model catalog…',
  catalogError: 'Could not load the model catalog.',
  catalogEmpty: 'The model catalog is empty.',
  routingAdd: 'Add route',
  routeAddTitle: 'Add route',
  routeEditTitle: 'Edit route',
  routeEditorHint: 'Set the provider, model, and the six routing dimensions.',
  routeDelete: 'Delete route',
  routeCreate: 'Create route',
  zoneWorkspace: 'Workspace',
  zoneQuickQa: 'Quick answers',
  profileTitle: 'Six-dimension profile',
  profileHint: 'Level first: a higher level is better in every dimension; nature, speed, and price only break ties inside one level.',
  level: 'Level',
  level1: 'Level 1',
  level2: 'Level 2',
  level3: 'Level 3',
  level4: 'Level 4',
  level5: 'Level 5',
  cost: 'Price',
  costUndeclared: 'Undeclared',
  costFree: 'Free',
  costLow: 'Low',
  costStandard: 'Standard',
  costHigh: 'High',
  speed: 'Speed',
  speedUndeclared: 'Undeclared',
  speedFast: 'Fast',
  speedBalanced: 'Balanced',
  speedSlow: 'Slow',
  contextWindow: 'Context window',
  contextWindowUndeclared: 'From model catalog',
  modalities: 'Modalities',
  modalityText: 'Text',
  modalityImage: 'Image',
  natures: 'Work natures',
  natureCode: 'Code',
  natureTest: 'Testing',
  natureResearch: 'Research',
  natureDiscussion: 'Discussion',
  natureSensitive: 'Sensitive',
  natureSimple: 'Simple',
  routingLevel: 'Level',
  gatewayConflict: 'Settings changed elsewhere. Discard your draft and try again.',
  poolsTitle: 'Model pools',
  poolsDescription: 'Pools group models for sticky routing and daily token quotas. A session that used a model in a sticky pool stays inside that pool afterwards.',
  poolsEmpty: 'No pools yet.',
  poolsAdd: 'Add pool',
  poolEditTitle: 'Edit pool',
  poolEditorHint: 'Set the pool name, sticky binding, daily token quota, and its models and prefixes.',
  poolDelete: 'Delete pool',
  poolName: 'Pool name',
  poolNamePlaceholder: 'Pool name',
  poolUnnamed: '(unnamed)',
  poolSticky: 'Sticky binding',
  poolStickyHint: 'After a session used a model in this pool, later requests stay inside the pool.',
  poolStickyBadge: 'Sticky',
  poolQuota: 'Daily token quota',
  poolQuotaHint: 'Tokens the pool may consume per day. Leave empty for no limit.',
  poolQuotaPlaceholder: 'Unlimited',
  poolQuotaPerDay: '{tokens} per day',
  poolQuotaUnlimited: 'No daily limit',
  poolModels: 'Models',
  poolModelsHint: 'Exact model ids. A model belongs to the first pool in the table that claims it.',
  poolPrefixes: 'Prefixes',
  poolPrefixesHint: 'Model id prefixes that join this pool when no exact member claims them.',
  poolAddMember: 'Add',
  poolRemoveMember: 'Remove',
  poolRowModels: '{count} models',
  poolRowPrefixes: '{count} prefixes',
  poolPickModel: 'Choose a model',
  poolModelPlaceholder: 'Model id',
  poolPrefixPlaceholder: 'Prefix',
}

/** Simplified Chinese copy. */
export const zh: Record<ModelGatewayLocaleKey, string> = {
  save: '保存',
  saving: '保存中…',
  saveFailed: '本部署没有接受这些值，已保留供你修改。',
  readOnly: '本部署的设置为只读。',
  unavailable: '该插件当前未加载，暂时无法配置。',
  close: '关闭',
  done: '完成',
  unsavedHint: '有未保存的修改',
  gatewayNav: '模型网关',
  gatewayTitle: '模型网关',
  gatewayDescription: '查看并修改模型请求失败时使用的路由表，按每个模型的六个维度排序。',
  gatewayUnavailable: '当前部署未启用模型网关设置。',
  gatewayEnabled: '启用网关故障切换',
  gatewayEnabledHint: '启用后，请求失败会按排序切换到下一条路由：先看智慧档位，再看擅长匹配、速度和价格。',
  routingTitle: '路由拓扑',
  routingDescription: '每个区域各有一条从请求出发的链，按智慧档位排序，同档内再看擅长匹配、声明速度和声明价格。',
  routingBoardHint: '拖动节点标题栏可调整位置；点击路由节点即可修改路由及其六维画像。',
  routingBoardEmpty: '暂无路由。',
  topologySource: '请求',
  routeZoneRank: '第 {rank} 顺位 · {zone}',
  routeNodeLabel: '{model} · {provider} · {ranks}',
  topologyCanvas: '路由拓扑画布',
  canvasFit: '适应画布',
  canvasReset: '重置布局',
  zoomIn: '放大',
  zoomOut: '缩小',
  zoomValue: '{percent}%',
  routingZone: '区域',
  routingProvider: '提供方',
  routingModel: '模型',
  catalogNotListed: '未在模型目录中',
  catalogLoading: '正在加载模型目录…',
  catalogError: '模型目录加载失败。',
  catalogEmpty: '模型目录为空。',
  routingAdd: '新增路由',
  routeAddTitle: '新增路由',
  routeEditTitle: '修改路由',
  routeEditorHint: '设置提供方、模型以及六个路由维度。',
  routeDelete: '删除路由',
  routeCreate: '创建路由',
  zoneWorkspace: '工作区',
  zoneQuickQa: '轻问答',
  profileTitle: '六维画像',
  profileHint: '先看档位：档位越高越强；擅长方向、速度和价格只在同一档内区分先后。',
  level: '档位',
  level1: '1 档',
  level2: '2 档',
  level3: '3 档',
  level4: '4 档',
  level5: '5 档',
  cost: '价格',
  costUndeclared: '未声明',
  costFree: '免费',
  costLow: '低',
  costStandard: '标准',
  costHigh: '高',
  speed: '速度',
  speedUndeclared: '未声明',
  speedFast: '快',
  speedBalanced: '均衡',
  speedSlow: '慢',
  contextWindow: '上下文窗口',
  contextWindowUndeclared: '取模型目录',
  modalities: '多模态',
  modalityText: '文本',
  modalityImage: '图像',
  natures: '擅长方向',
  natureCode: '代码',
  natureTest: '测试',
  natureResearch: '研究',
  natureDiscussion: '讨论',
  natureSensitive: '敏感',
  natureSimple: '简单',
  routingLevel: '档位',
  gatewayConflict: '设置已在其他位置更新。请放弃修改后重试。',
  poolsTitle: '模型池',
  poolsDescription: '模型池把模型分组，用于粘性路由和每日 token 额度。会话用过粘性池内的模型后，后续请求会一直留在该池内。',
  poolsEmpty: '暂无模型池。',
  poolsAdd: '新增模型池',
  poolEditTitle: '编辑模型池',
  poolEditorHint: '设置池名称、粘性绑定、每日 token 额度，以及池内的模型与前缀。',
  poolDelete: '删除模型池',
  poolName: '池名称',
  poolNamePlaceholder: '池名称',
  poolUnnamed: '（未命名）',
  poolSticky: '粘性绑定',
  poolStickyHint: '会话用过池内模型后，后续请求只在这个池内选择。',
  poolStickyBadge: '粘性',
  poolQuota: '每日 token 额度',
  poolQuotaHint: '该池每天可消耗的 token 数，留空表示不限。',
  poolQuotaPlaceholder: '不限',
  poolQuotaPerDay: '每天 {tokens}',
  poolQuotaUnlimited: '不限每日额度',
  poolModels: '模型',
  poolModelsHint: '精确模型 id。一个模型归属表中第一个认领它的池。',
  poolPrefixes: '前缀',
  poolPrefixesHint: '模型 id 前缀，当没有精确成员认领时加入该池。',
  poolAddMember: '添加',
  poolRemoveMember: '移除',
  poolRowModels: '{count} 个模型',
  poolRowPrefixes: '{count} 个前缀',
  poolPickModel: '选择模型',
  poolModelPlaceholder: '模型 id',
  poolPrefixPlaceholder: '前缀',
}

/** Translate seat over this page's dictionary, with `{name}` template params. */
export type ModelGatewayTranslate =
  (key: ModelGatewayLocaleKey, params?: Record<string, unknown>) => string

/**
 * The form frame's copy, read from this page's dictionary.
 * @param t - the page's locale reader.
 * @returns the labels the shared settings form renders.
 */
export function formLabels(t: ModelGatewayTranslate): SettingsFormLabels {
  return { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
}
