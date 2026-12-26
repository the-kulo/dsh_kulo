// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { buildRenderApp } from '../src/client/app.tsx'

let runtime: SlotTestRuntime | undefined

afterEach(async () => {
  cleanup()
  await runtime?.dispose()
  runtime = undefined
})

async function bench() {
  runtime = await SlotTestRuntime.create()
  await runtime.root.declare({}, () => <div data-testid="frame" />)
  return { runtime, renderApp: buildRenderApp({ ctx: runtime.ctx }) }
}

describe('buildRenderApp', () => {
  it('fails loud when the slot registry is unavailable', () => {
    const renderApp = buildRenderApp({ ctx: new Context() })
    expect(() => renderApp()).toThrow()
  })

  it('renders the root slot tree', async () => {
    const b = await bench()
    const view = render(<>{b.renderApp()}</>)
    expect(view.getByTestId('frame')).toBeTruthy()
  })

  it('renders an empty tree while root is unregistered and mounts later root entries without remounting the shell', async () => {
    const rt = await SlotTestRuntime.create()
    try {
      const renderApp = buildRenderApp({ ctx: rt.ctx })
      const view = render(<>{renderApp()}</>)
      expect(view.container.textContent).toBe('')

      let dispose!: () => void
      await act(async () => { dispose = rt.slots.register({ name: 'root' }, () => <div data-testid="late-root" />) })
      expect(view.getByTestId('late-root')).toBeTruthy()

      await act(async () => { dispose() })
      expect(view.queryByTestId('late-root')).toBeNull()
      expect(view.container).not.toBeNull()

      await act(async () => { rt.slots.register({ name: 'root' }, () => <div data-testid="reloaded-root" />) })
      expect(view.getByTestId('reloaded-root')).toBeTruthy()
      view.unmount()
    } finally {
      await rt.dispose()
    }
  })

})
