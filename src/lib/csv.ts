export type CsvRow = (string | number | undefined | null)[]

function cell(v: string | number | undefined | null): string {
  if (v === undefined || v === null) return ''
  const s = typeof v === 'number' ? String(v) : v
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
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
