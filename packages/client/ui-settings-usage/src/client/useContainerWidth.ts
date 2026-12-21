/**
 * Measure a container's content width and keep it current across resizes.
 * @module @deepseek-ai/dsh-client-ui-settings-usage/client/useContainerWidth
 */

import { useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { VIEW_WIDTH } from './chartShared.ts'

/**
 * Track one container's content width.
 * @returns the container ref and its current width in CSS pixels.
 */
export function useContainerWidth(): { readonly ref: RefObject<HTMLDivElement | null>, readonly width: number } {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(VIEW_WIDTH)

  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const update = (available: number): void => {
      if (available > 0) setWidth(available)
    }
    update(element.clientWidth)
    const observer = new ResizeObserver(entries => {
      update(entries[0]?.contentRect.width ?? 0)
    })
    observer.observe(element)
    return () => { observer.disconnect() }
  }, [])

  return { ref, width }
}
