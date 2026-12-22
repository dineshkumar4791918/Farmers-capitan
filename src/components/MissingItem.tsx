import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useIsWide } from '../lib/wide'

/**
 * An item's page when nothing has its id any more: deleted here or on another phone, or an old
 * address. A phone offers the way back. On a wide screen the list beside it is the way back
 * (SplitRoute), so the page says why it is empty instead.
 */
export function MissingItem() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const wide = useIsWide()
  return (
    <div className="page">
      {wide ? (
        <p className="muted" role="status">
          {t('common.gone')}
        </p>
      ) : (
        <button className="btn ghost go-back" aria-label="back" onClick={() => nav(-1)}>
          ‹ {t('common.back')}
        </button>
      )}
    </div>
  )
}
