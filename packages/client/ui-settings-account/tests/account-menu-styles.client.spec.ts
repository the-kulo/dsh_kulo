/** Account-owned sidebar spacing and control sizes for the top account seat. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const css = readFileSync(new URL('../src/client/AccountMenu.module.css', import.meta.url), 'utf8')

it('keeps the account root flush inside the sidebar row', () => {
  expect(css).toMatch(/\.root\s*\{[^}]*flex: none;[^}]*display: flex;[^}]*align-items: center;/)
  expect(css).not.toMatch(/data-inset/)
})

it('sizes the launcher trigger and personal avatar for both sidebar widths', () => {
  expect(css).toMatch(/\.trigger\s*\{[^}]*width: 28px;[^}]*height: 28px;/)
  expect(css).toMatch(/\.trigger\[data-collapsed='true'\]\s*\{[^}]*width: 36px;[^}]*height: 36px;/)
  expect(css).toMatch(/\.avatar\s*\{[^}]*width: 24px;[^}]*height: 24px;/)
})
