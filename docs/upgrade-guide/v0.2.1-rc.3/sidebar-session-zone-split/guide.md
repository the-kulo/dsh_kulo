---
kind: upgrade-guide
description: "The sidebar session zones moved from @deepseek-ai/dsh-client-ui-workspace to @deepseek-ai/dsh-client-ui-zone-shell plus one plugin per zone."
---

# The sidebar session zones split into zone plugins

English | [中文](guide.zh.md)

## Change

Through v0.2.1-rc.3 the sidebar session-zone region (workspace, quick answers, secure zone) shipped as one plugin, `@deepseek-ai/dsh-client-ui-workspace`, which also declared the Session row slots (`sidebar.workspaces.session.menu.item`, `sidebar.workspaces.session.row.action`, and `sidebar.session.row.leading|trailing|hover`). It is replaced by:

- `@deepseek-ai/dsh-client-ui-zone-shell` — the region shell: `sidebar.workspaces`, the zone list, the shared row slots, the row actions/dialogs, and session navigation;
- `@deepseek-ai/dsh-client-ui-zone-workspace`, `@deepseek-ai/dsh-client-ui-zone-quick-qa`, `@deepseek-ai/dsh-client-ui-zone-secure` — one plugin per zone;
- `@deepseek-ai/dsh-client-ui-session-list` — a statically linked library that now declares the Session row slots and owns the shared list/row components.

The persisted workspace view state moved from `dsh.workspace.view.v5` to `dsh.zone.workspace.view.v1`; quick answers, the secure zone, and the active zone use the new `dsh.zone.quickQa.view.v1`, `dsh.zone.secure.view.v1`, and `dsh.zone.active.v1` keys. Zone membership no longer falls back to the `quick-qa`/`secure` agent preset: a zone is identified by its `zone` Session projection, plus the secure-zone cwd containment rule.

## Migration

1. In `cordis.yml` / `cordis.patch.yml`, replace the `ui-workspace` entry with `ui-zone-shell`, `ui-zone-workspace`, `ui-zone-quick-qa`, and `ui-zone-secure`. `ui-session-list` is a static library and takes no entry.
2. Update every plugin that imports `@deepseek-ai/dsh-client-ui-workspace/client`: the zone slot owners (`ZoneOwnerProps`, `ZoneParentInject`, `DirectoryFlowOwnerProps`) now come from `@deepseek-ai/dsh-client-ui-zone-shell/client`; the Session row slot types and shared list components come from `@deepseek-ai/dsh-client-ui-session-list`.
3. Update `tsconfig.json` references from `../ui-workspace` to `../ui-zone-shell`, and add `../ui-zone-workspace` / `../ui-zone-quick-qa` / `../ui-zone-secure` for the zone plugins.
4. Saved sidebar view state is not carried over automatically. To preserve it, copy the `dsh.workspace.view.v5` fields (`groupBy`, `orderBy`, `groupExpansion`, `sessionOrderByAccount`, `archivedFilter`) into `dsh.zone.workspace.view.v1`, copy `zoneListView['quick-qa'|'secure']` into the two new zone keys, then delete the old key.
5. Confirm: run `pnpm run build`, open the Web app, and check that the three zone headers render, expanding one folds the other two, and a workspace session appears under its default workspace.
