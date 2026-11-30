import type { WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { folderGroupKey, UNGROUPED_KEY } from '@deepseek-ai/dsh-client-ui-session-list'

/**
 * Remove secure-zone directories and their children from the Workspace
 * browser, including records created before the directory joined the zone.
 * @param workspaces - authoritative Workspace records.
 * @param isolationRoots - the zone root and all registered secure folders.
 * @returns ordinary Workspace records in their original order.
 */
export function omitSecureWorkspaces(
  workspaces: readonly WorkspaceView[],
  isolationRoots: readonly string[],
): WorkspaceView[] {
  return workspaces.filter(workspace =>
    folderGroupKey(workspace.path, isolationRoots) === UNGROUPED_KEY)
}
