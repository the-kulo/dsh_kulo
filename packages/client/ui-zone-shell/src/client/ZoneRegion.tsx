/**
 * The sidebar session-zone region filling the shell's `sidebar.workspaces`
 * hole. It owns the column container and renders the ordered zone entries;
 * each zone renders its own accordion (or rail button) and body, and receives
 * the region's delegated row/directory render slot as an owner prop.
 */
import clsx from 'clsx'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ZoneOwnerProps, ZoneRegionRenderSlot } from './contract/slots.ts'
import css from './ZoneRegion.module.css'

/**
 * Render the browsing region.
 * @param props - shell owner share plus the region's declared children.
 * @returns the zone list element tree.
 */
export function ZoneRegion({
  wide,
  expandSidebar,
  renderSlot,
}: PropsRuntime<'sidebar.workspaces'> & { renderSlot: ZoneRegionRenderSlot }) {
  const owner: ZoneOwnerProps = { wide, expandSidebar, renderSlot }
  return (
    <div className={clsx(css.root, !wide && css.rail)}>
      <div className={clsx(css.zones, !wide && css.railZones)}>
        {renderSlot('sidebar.workspaces.zone', owner)}
      </div>
    </div>
  )
}
