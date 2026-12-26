/** Locale bundles for the git binding settings section. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

/** Locale keys the git section renders. */
export type GitSettingsKey =
  | 'nav'
  | 'title'
  | 'sectionIntro'
  | 'workspaceSelect'
  | 'workspacePlaceholder'
  | 'workspaceSearch'
  | 'noWorkspace'
  | 'noWorkspaceHint'
  | 'boundBadge'
  | 'boundSummary'
  | 'remoteUrl'
  | 'remoteUrlPlaceholder'
  | 'branch'
  | 'branchChain'
  | 'branchChainPlaceholder'
  | 'branchChainHint'
  | 'branchChainEditHint'
  | 'bindFormHint'
  | 'autoCommit'
  | 'autoCommitHint'
  | 'autoPush'
  | 'autoPushHint'
  | 'sessionFullAccess'
  | 'sessionFullAccessHint'
  | 'push'
  | 'pushFailed'
  | 'policyFailed'
  | 'bind'
  | 'unbind'
  | 'editBinding'
  | 'cancelEdit'
  | 'saveChanges'
  | 'chainRequired'
  | 'currentBinding'
  | 'boundTo'
  | 'loading'
  | 'remoteRequired'
  | 'bindFailed'
  | 'unbindFailed'
  | 'boundAt'
  | 'promote'
  | 'promoteTo'
  | 'promoteFailed'
  | 'switchBranch'
  | 'activeBranch'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Git binding settings-section copy. */
    'settings.git': GitSettingsKey
  }
}

/** English copy. */
export const en: Record<GitSettingsKey, string> = {
  nav: 'Git',
  title: 'Git repository',
  sectionIntro: 'Bind this workspace to a remote git repository. Auto-commit saves each agent turn that changed files.',
  workspaceSelect: 'Workspace',
  workspacePlaceholder: 'Select a workspace',
  workspaceSearch: 'Search workspaces',
  noWorkspace: 'Select a workspace to configure its git binding.',
  noWorkspaceHint: 'The git binding is per workspace. Choose a workspace above, then bind it to a remote repository.',
  boundBadge: 'Bound',
  boundSummary: '{bound}/{total} workspaces bound',
  remoteUrl: 'Remote URL',
  remoteUrlPlaceholder: 'git@github.com:org/repo.git',
  branch: 'Branch',
  branchChain: 'Branch chain',
  branchChainPlaceholder: 'feature, verify, stable',
  branchChainHint: 'Ordered promotion chain. Changes flow from the first branch to the last.',
  branchChainEditHint: 'Replaces the recorded promotion chain. Repository branches are not touched; switch branches from the binding card.',
  bindFormHint: 'Binding initializes git in the workspace directory when needed, configures the origin remote, and checks out the entry branch.',
  autoCommit: 'Auto-commit after each agent turn',
  autoCommitHint: 'The harness commits changes after every agent turn that modified files in the workspace.',
  autoPush: 'Auto-push to the remote',
  autoPushHint: 'Turn-end auto-commits and promotions publish their branch to the bound remote.',
  sessionFullAccess: 'New sessions use full access',
  sessionFullAccessHint: 'Sessions created in this workspace start with danger-full-access (no sandbox confinement and no approval prompts), so git writes outside the workspace are not denied. Existing sessions keep their own permission.',
  push: 'Push now',
  pushFailed: 'Push failed',
  policyFailed: 'Update failed',
  bind: 'Bind',
  unbind: 'Unbind',
  editBinding: 'Edit',
  cancelEdit: 'Cancel',
  saveChanges: 'Save changes',
  chainRequired: 'The branch chain cannot be empty.',
  currentBinding: 'Current binding',
  boundTo: 'Bound to {remote} on branch {branch}',
  loading: 'Working…',
  remoteRequired: 'Remote URL is required.',
  bindFailed: 'Bind failed',
  unbindFailed: 'Unbind failed',
  boundAt: 'Bound at',
  promote: 'Promote',
  promoteTo: 'Promote to {branch}',
  promoteFailed: 'Promotion failed',
  switchBranch: 'Switch branch',
  activeBranch: 'Active branch',
}

/** Simplified Chinese copy. */
export const zh: Record<GitSettingsKey, string> = {
  nav: 'Git',
  title: 'Git 仓库',
  sectionIntro: '将当前工作区绑定到远程 Git 仓库。开启自动提交后，每次 Agent 轮次修改文件后会自动保存。',
  workspaceSelect: '工作区',
  workspacePlaceholder: '选择工作区',
  workspaceSearch: '搜索工作区',
  noWorkspace: '请选择一个工作区以配置 Git 绑定。',
  noWorkspaceHint: 'Git 绑定以工作区为单位。请先在上方选择一个工作区，然后将其绑定到远程仓库。',
  boundBadge: '已绑定',
  boundSummary: '已绑定 {bound}/{total} 个工作区',
  remoteUrl: '远程地址',
  remoteUrlPlaceholder: 'git@github.com:org/repo.git',
  branch: '分支',
  branchChain: '分支链',
  branchChainPlaceholder: 'feature, verify, stable',
  branchChainHint: '按顺序晋升的分支链，改动从第一个分支流向最后一个分支。',
  branchChainEditHint: '替换记录的晋升链；仓库分支不受影响，切换分支请在绑定卡片中操作。',
  bindFormHint: '绑定会在需要时在工作区目录初始化 Git、配置 origin 远程，并检出入口分支。',
  autoCommit: '每次 Agent 轮次后自动提交',
  autoCommitHint: '每次 Agent 轮次修改工作区文件后，自动执行 Git 提交。',
  autoPush: '自动推送到远端',
  autoPushHint: '每次 Agent 轮次后的自动提交、以及每次晋升，都会把对应分支推送到绑定的远端。',
  sessionFullAccess: '新建会话使用完全权限',
  sessionFullAccessHint: '在该工作区新建的会话以 danger-full-access 启动（不限制沙箱、不弹出授权确认），避免工作区之外的 git 写入被拒绝。已有会话保持各自的权限。',
  push: '立即推送',
  pushFailed: '推送失败',
  policyFailed: '更新失败',
  bind: '绑定',
  unbind: '解绑',
  editBinding: '编辑',
  cancelEdit: '取消',
  saveChanges: '保存修改',
  chainRequired: '分支链不能为空。',
  currentBinding: '当前绑定',
  boundTo: '已绑定至 {remote}（分支 {branch}）',
  loading: '处理中…',
  remoteRequired: '请输入远程仓库地址。',
  bindFailed: '绑定失败',
  unbindFailed: '解绑失败',
  boundAt: '绑定时间',
  promote: '晋升',
  promoteTo: '晋升到 {branch}',
  promoteFailed: '晋升失败',
  switchBranch: '切换分支',
  activeBranch: '当前分支',
}
