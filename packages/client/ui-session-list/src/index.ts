/**
 * Shared session-list core for the sidebar zones: the pure tree/search
 * derivations, the zone membership rules, the row/accordion components, the
 * shared list bodies, the row slot contracts, and the `sessionList` copy
 * namespace. This package is a statically linked browser library with no
 * Cordis face; the region shell registers its dictionaries and zone plugins
 * compose its values.
 * @module @deepseek-ai/dsh-client-ui-session-list
 */
export * from './tree.ts'
export { AccordionSection, type AccordionSectionProps } from './AccordionSection.tsx'
export { ZoneFrame, type ZoneFrameProps } from './ZoneFrame.tsx'
export { ProjectRowItem, SearchResultItem, SecureFolderRow, SessionNodeItem, type RowDragProps } from './Rows.tsx'
export { default as rowsCss } from './Rows.module.css'
export {
  DragState, EmptySessions, FLAT_SESSION_ORDER_KEY, FlatList, FolderDragState, RemoteSearchState, SearchResults,
  SESSION_WATERMARK_AUTO_MAX, SESSION_WATERMARK_BASE, sessionDragOrder, raiseWatermarks, requiredWatermark,
  sanitizeSearchQuery, SEARCH_DEBOUNCE_MS, SEARCH_QUERY_MAX_CODE_UNITS, useNativeDragAcceptance, watermarkRows,
  WorkspaceDragState, ZoneList, ZoneSearchControl, ZoneViewOptionsMenu,
} from './list.tsx'
export type { SessionListProps, ZoneGroupBy, ZoneRowRenderSlot } from './list.tsx'
export { menuOpenStateFactory } from './contract.ts'
export { rowHalf } from './rows-util.ts'
export type {
  MenuOpenState, SessionRowOwnerProps, SessionRowScheduleOwnerProps, SessionRowTrailingOwnerProps, UseMenuOpenState,
} from './contract.ts'
export { en, zh } from './locales.ts'
export type { SessionListKey } from './locales.ts'
