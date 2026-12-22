export type CsvRow = (string | number | undefined | null)[]

/**
 * A text a spreadsheet would run as a formula: anyone on the farm can type one into a name or a
 * note. A quote in front keeps it text. A negative figure must reach `toCsv` as a number, or it
 * is taken for one of these. This one is at the start of the text.
 */
const FORMULA = /^\s*[=+\-@\t\r]/
/** A piece a spreadsheet may split off, whatever its list separator, that would start a formula. */
const FORMULA_INSIDE = /([",;\t\n\r][ \t]*)(?=[=+\-@])/g
/** Quoted when it holds the quote, a line break, or anything some spreadsheet splits a line on. */
const NEEDS_QUOTES = /[",;\t\n\r]/

function cell(v: string | number | undefined | null): string {
  if (v === undefined || v === null) return ''
  if (typeof v === 'number') return String(v)
  const guarded = (FORMULA.test(v) ? `'${v}` : v).replace(FORMULA_INSIDE, "$1'")
  return NEEDS_QUOTES.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}

/** Build CSV text with a UTF-8 BOM so spreadsheets open Tamil text correctly. */
export function toCsv(header: string[], rows: CsvRow[]): string {
  const lines = [header.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))]
  return '﻿' + lines.join('\r\n') + '\r\n'
}

/** Paise to a plain rupee number for spreadsheets. */
export function rupees(paise: number | undefined): number | undefined {
  return paise === undefined ? undefined : Math.round(paise) / 100
}
