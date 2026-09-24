import { useTranslation } from 'react-i18next'
import type { Farm } from '../db/types'
import { useIsOwner } from '../sync/role'

/**
 * The owner's note to the workers (docs/REDESIGN.md, the worker rule set): one card at the top
 * of Home and every list page on a worker's phone, in the info tint. The text is the farm row's
 * `note` (migration 0018), written under Settings; an owner's own phone does not show it, and
 * nothing shows when it is empty.
 */
export function OwnerNote({ farm }: { farm: Pick<Farm, 'note'> }) {
  const { t } = useTranslation()
  const owner = useIsOwner()
  const note = farm.note?.trim()
  if (owner || !note) return null
  return (
    <div className="note-card" role="note">
      <div className="from">{t('home.noteFrom')}</div>
      <p>{note}</p>
    </div>
  )
}
