import { describe, expect, it } from 'vitest'
import { parseFindings } from '../src/judge.ts'

describe('parseFindings', () => {
  it('accepts a fenced array of well-formed entries', () => {
    const text = '```json\n'
      + '[{"rule":"hierarchy.competing-primaries","category":"visual-hierarchy","severity":"major",'
      + '"title":"Three primary buttons","detail":"A person cannot choose.", "element":"button.create"}]\n'
      + '```'
    const parsed = parseFindings(text)
    expect(parsed.dropped).toBe(0)
    expect(parsed.findings).toHaveLength(1)
    expect(parsed.findings[0]).toMatchObject({
      rule: 'hierarchy.competing-primaries',
      category: 'visual-hierarchy',
      severity: 'major',
      element: 'button.create',
    })
  })

  it('turns a null element into undefined', () => {
    const parsed = parseFindings('[{"rule":"spacing.rhythm","category":"spacing","severity":"nit","title":"Off grid","detail":"Gaps drift.","element":null}]')
    expect(parsed.findings[0]?.element).toBeUndefined()
  })

  it('drops entries with an unknown category or severity', () => {
    const parsed = parseFindings('['
      + '{"rule":"ok.rule","category":"spacing","severity":"minor","title":"Fine","detail":"Fine."},'
      + '{"rule":"bad.category","category":"vibes","severity":"minor","title":"Nope","detail":"Nope."},'
      + '{"rule":"bad.severity","category":"spacing","severity":"catastrophic","title":"Nope","detail":"Nope."},'
      + '{"rule":"missing.title","category":"spacing","severity":"minor","detail":"Nope."}'
      + ']')
    expect(parsed.findings.map(item => item.rule)).toEqual(['ok.rule'])
    expect(parsed.dropped).toBe(3)
  })

  it('returns no findings for text with no array', () => {
    expect(parseFindings('I see no problems here.').findings).toEqual([])
    expect(parseFindings('{"rule":"not-an-array"}').findings).toEqual([])
  })

  it('rejects malformed JSON without throwing', () => {
    expect(parseFindings('[{broken]').findings).toEqual([])
  })
})
