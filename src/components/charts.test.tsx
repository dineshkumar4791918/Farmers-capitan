// Item 13: the cash-flow axis in Tamil. Tamil month names are wider than "Jan", and past twelve
// months every label carries a year as well, so the chart works out how many slots apart the
// labels have to stand and draws only those. The numbers here are the real ones: the bars span a
// 320-unit viewBox that is drawn across a 360 px phone, so one unit is about one CSS pixel.
import { describe, expect, it } from 'vitest'
import { axisLabelStep, labelWidth } from './charts'

const W = 320,
  padL = 4,
  FONT = 10
const slotFor = (n: number) => (W - padL) / n

const EN = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const TA = 'ஜன பிப் மார் ஏப் மே ஜூன் ஜூலை ஆக செப் அக் நவ டிச'.split(' ')

describe('axis labels never overlap', () => {
  it('draws every month of the default six-month view in both languages', () => {
    expect(axisLabelStep(EN, slotFor(6), FONT)).toBe(1)
    expect(axisLabelStep(TA, slotFor(6), FONT)).toBe(1)
  })
  it('keeps all twelve in English and drops every other one in Tamil', () => {
    expect(axisLabelStep(EN, slotFor(12), FONT)).toBe(1)
    expect(axisLabelStep(TA, slotFor(12), FONT)).toBe(2)
  })
  it('thins hard over three years, where the year suffix makes every label wider', () => {
    const withYear = (l: string[]) => l.map((m) => `${m}'25`)
    expect(axisLabelStep(withYear(EN), slotFor(36), FONT)).toBeGreaterThanOrEqual(4)
    expect(axisLabelStep(withYear(TA), slotFor(36), FONT)).toBeGreaterThanOrEqual(4)
  })
  it('never asks for less than one slot, whatever it is given', () => {
    expect(axisLabelStep([], slotFor(6), FONT)).toBe(1)
    expect(axisLabelStep(EN, 0, FONT)).toBeGreaterThan(1)
  })
  it('measures a Tamil word by its glyphs: the pulli rides on the consonant before it', () => {
    // "பிப்" is ப + ி + ப + ், four code points but three glyph widths.
    expect(labelWidth('பிப்', FONT)).toBeCloseTo(3 * FONT * 0.62, 5)
    expect(labelWidth('Jan', FONT)).toBeCloseTo(3 * FONT * 0.62, 5)
    // The chosen step leaves the widest label inside its slot.
    const step = axisLabelStep(TA, slotFor(12), FONT)
    const widest = Math.max(...TA.map((l) => labelWidth(l, FONT)))
    expect(widest).toBeLessThanOrEqual(slotFor(12) * step)
  })
})
