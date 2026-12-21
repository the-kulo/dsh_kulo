/**
 * The shared chrome of one sidebar session zone: a rail icon button when the
 * sidebar is collapsed, otherwise an accordion section. The zone owns its
 * title, new-conversation action, and body; this frame owns only the
 * collapse/expand geometry and the rail presentation.
 */
import { type ReactNode } from 'react'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { AccordionSection } from './AccordionSection.tsx'
import css from './zone.module.css'

/** Props of one zone frame. */
export interface ZoneFrameProps {
  /** Zone identity in the persisted active-zone fact. */
  sectionKey: string
  /** Localized zone title. */
  title: string
  /** Localized label of the New conversation action. */
  newLabel: string
  /** Whether the body renders; collapsing keeps the header visible. */
  expanded: boolean
  /** Persist one expansion change; collapsing clears the active zone. */
  onExpandedChange: (expanded: boolean) => void
  /** Create one new conversation in this zone. */
  onNew: () => void
  /** Shell fold state: wide renders the accordion, rail the icon button. */
  wide: boolean
  /** Rail icons request expansion from the shell. */
  expandSidebar: () => void
  /** Rail glyph. */
  icon: ReactNode
  /** Zone body; rendered only while expanded. */
  children: ReactNode
}

/**
 * Render one zone's rail button or accordion.
 * @param props - zone identity, titles, expansion state, and body.
 * @returns the rail button or accordion element.
 */
export function ZoneFrame({
  sectionKey, title, newLabel, expanded, onExpandedChange, onNew, wide, expandSidebar, icon, children,
}: ZoneFrameProps) {
  if (!wide) {
    return (
      <Tooltip label={title} delayMs={500}>
        <button
          type="button"
          className={css.railButton}
          aria-label={title}
          onClick={() => { onExpandedChange(true); expandSidebar() }}
        >
          {icon}
        </button>
      </Tooltip>
    )
  }
  return (
    <AccordionSection
      sectionKey={sectionKey}
      title={title}
      expanded={expanded}
      onExpandedChange={onExpandedChange}
      newLabel={newLabel}
      onNew={onNew}
    >
      {children}
    </AccordionSection>
  )
}
