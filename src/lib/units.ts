// The name of a unit on the screen. Feed units and the three output units are translated; a
// harvest unit (item 15) is one of the picklist entries, also translated, or a name the farmer
// typed, which is shown as typed in either language.

import type { Translate, TranslationKey } from '../i18n'

const KNOWN = new Set(['kg', 'bundle', 'litre', 'count', 'bucket', 'mug', 'bag', 'nos', 'bunch', 'tonne', 'quintal'])

export function unitLabel(t: Translate, unit: string): string {
  return KNOWN.has(unit) ? t(`units.${unit}` as TranslationKey) : unit
}
