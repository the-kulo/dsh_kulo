/** `settings.mcp` namespace dictionaries for the MCP Settings page. */

export type McpLocaleKey =
  | 'title' | 'description' | 'refresh'
  | 'serversTitle' | 'addServer' | 'empty' | 'loading' | 'loadFailed' | 'retry'
  | 'stateConnected' | 'stateDisconnected' | 'stateDisabled' | 'stateFailed'
  | 'enabledLabel' | 'editServer' | 'deleteServer'
  | 'deleteTitle' | 'deleteDescription' | 'deleteConfirm'
  | 'transportLabel' | 'transportStdio' | 'transportHttp'
  | 'nameLabel' | 'namePlaceholder' | 'nameHint'
  | 'commandLabel' | 'commandPlaceholder'
  | 'argsLabel' | 'argsPlaceholder'
  | 'envLabel' | 'envPlaceholder'
  | 'cwdLabel' | 'cwdPlaceholder'
  | 'timeoutLabel' | 'timeoutPlaceholder' | 'timeoutHint'
  | 'urlLabel' | 'urlPlaceholder'
  | 'headersLabel' | 'headersPlaceholder'
  | 'createTitle' | 'editTitle' | 'createDescription' | 'editDescription'
  | 'save' | 'cancel' | 'close' | 'saveFailed'
  | 'toolsLabel' | 'toolCount' | 'noTools'
  | 'invalidName' | 'invalidCommand' | 'invalidUrl' | 'invalidEnv' | 'invalidHeaders' | 'invalidTimeout' | 'duplicateName'

/** English strings for every MCP Settings locale key. */
export const en: Record<McpLocaleKey, string> = {
  title: 'MCP',
  description: 'Connect MCP servers and make their tools available in every session.',
  refresh: 'Refresh',
  serversTitle: 'Servers',
  addServer: 'Add server',
  empty: 'No MCP server is configured yet.',
  loading: 'Loading…',
  loadFailed: 'MCP servers could not be loaded.',
  retry: 'Retry',
  stateConnected: 'Connected',
  stateDisconnected: 'Not connected',
  stateDisabled: 'Disabled',
  stateFailed: 'Unavailable',
  enabledLabel: 'Enabled',
  editServer: 'Edit',
  deleteServer: 'Delete',
  deleteTitle: 'Delete {name}',
  deleteDescription: 'This removes the server from the list. Its tools disappear from every session.',
  deleteConfirm: 'Delete',
  transportLabel: 'Transport',
  transportStdio: 'Local command',
  transportHttp: 'Streamable HTTP',
  nameLabel: 'Name',
  namePlaceholder: 'filesystem',
  nameHint: 'Letters, digits, dashes, and underscores; at most 32 characters.',
  commandLabel: 'Command',
  commandPlaceholder: 'npx',
  argsLabel: 'Arguments',
  argsPlaceholder: 'One argument per line, for example -y',
  envLabel: 'Environment',
  envPlaceholder: 'One NAME=VALUE per line',
  cwdLabel: 'Working directory',
  cwdPlaceholder: 'Optional; empty uses the Harness process directory',
  timeoutLabel: 'Timeout',
  timeoutPlaceholder: '60000',
  timeoutHint: 'Milliseconds per tool call; empty keeps the default.',
  urlLabel: 'URL',
  urlPlaceholder: 'https://example.com/mcp',
  headersLabel: 'Headers',
  headersPlaceholder: 'One Name: value per line',
  createTitle: 'Add MCP server',
  editTitle: 'Edit MCP server',
  createDescription: 'Connect a server and expose its tools to every session.',
  editDescription: 'Change how this server is started.',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  saveFailed: 'The server could not be saved.',
  toolsLabel: 'Tools',
  toolCount: '{count} tools',
  noTools: 'No tool registered yet.',
  invalidName: 'Use letters, digits, dashes, and underscores, at most 32 characters.',
  invalidCommand: 'Enter the executable that starts the server.',
  invalidUrl: 'Enter an absolute http(s) URL.',
  invalidEnv: 'Environment lines must look like NAME=VALUE.',
  invalidHeaders: 'Header lines must look like Name: value.',
  invalidTimeout: 'Enter a positive whole number of milliseconds.',
  duplicateName: 'Another server already uses this name.',
}

/** Simplified Chinese strings for every MCP Settings locale key. */
export const zh: Record<McpLocaleKey, string> = {
  title: 'MCP',
  description: '连接 MCP 服务器，并将其工具提供给所有会话。',
  refresh: '刷新',
  serversTitle: '服务器',
  addServer: '添加服务器',
  empty: '还没有配置任何 MCP 服务器。',
  loading: '加载中…',
  loadFailed: '无法加载 MCP 服务器。',
  retry: '重试',
  stateConnected: '已连接',
  stateDisconnected: '未连接',
  stateDisabled: '已禁用',
  stateFailed: '不可用',
  enabledLabel: '启用',
  editServer: '编辑',
  deleteServer: '删除',
  deleteTitle: '删除 {name}',
  deleteDescription: '这会将该服务器从列表中移除，其工具也会从所有会话中消失。',
  deleteConfirm: '删除',
  transportLabel: '传输方式',
  transportStdio: '本地命令',
  transportHttp: 'Streamable HTTP',
  nameLabel: '名称',
  namePlaceholder: 'filesystem',
  nameHint: '字母、数字、短横线和下划线，最多 32 个字符。',
  commandLabel: '命令',
  commandPlaceholder: 'npx',
  argsLabel: '参数',
  argsPlaceholder: '每行一个参数，例如 -y',
  envLabel: '环境变量',
  envPlaceholder: '每行一个 NAME=VALUE',
  cwdLabel: '工作目录',
  cwdPlaceholder: '可选；留空则使用 Harness 进程目录',
  timeoutLabel: '超时',
  timeoutPlaceholder: '60000',
  timeoutHint: '每次工具调用的毫秒数；留空使用默认值。',
  urlLabel: 'URL',
  urlPlaceholder: 'https://example.com/mcp',
  headersLabel: '请求头',
  headersPlaceholder: '每行一个 名称: 值',
  createTitle: '添加 MCP 服务器',
  editTitle: '编辑 MCP 服务器',
  createDescription: '连接一个服务器，并将其工具提供给所有会话。',
  editDescription: '修改该服务器的启动方式。',
  save: '保存',
  cancel: '取消',
  close: '关闭',
  saveFailed: '无法保存该服务器。',
  toolsLabel: '工具',
  toolCount: '{count} 个工具',
  noTools: '尚未注册任何工具。',
  invalidName: '请使用字母、数字、短横线和下划线，最多 32 个字符。',
  invalidCommand: '请输入启动该服务器的可执行文件。',
  invalidUrl: '请输入绝对的 http(s) URL。',
  invalidEnv: '环境变量行必须是 NAME=VALUE 形式。',
  invalidHeaders: '请求头行必须是“名称: 值”形式。',
  invalidTimeout: '请输入正整数毫秒。',
  duplicateName: '已有同名服务器。',
}
