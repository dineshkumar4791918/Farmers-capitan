import { useTranslation } from 'react-i18next'
import type { BatchCost } from '../calc/products'
import type { Product } from '../db/types'
import { money } from '../lib/format'
import { unitLabel } from '../lib/units'
import { OwnerOnly } from './OwnerOnly'
import { Money, Tile } from './ui'

/**
 * What a batch came to (item 22), for the owner: what a unit cost, what it sells at, and what
 * making it earned over selling the raw. A cost that cannot be worked out says what is missing
 * and shows no figure. Against raw needs no feed logs, so it can stand beside that.
 */
export function ResultCard({ batch, product }: { batch: BatchCost; product: Product }) {
  const { t } = useTranslation()
  const known = batch.costPerUnit !== undefined
  return (
    <OwnerOnly>
      {!known && (
        <div className="card">
          <h2>{t('products.costIncomplete')}</h2>
          {batch.missing.map((m) => (
            <p key={m} className="muted">
              {t(`products.missing_${m}`)}
            </p>
          ))}
        </div>
      )}
      <div className="tiles result-tiles">
        {known && (
          <Tile
            label={t('products.costPerTile', { unit: unitLabel(t, product.unit) })}
            value={money(batch.costPerUnit!)}
          />
        )}
        {known && !!product.salePrice && <Tile label={t('products.sellsAt')} value={money(product.salePrice)} />}
        {batch.againstRaw !== undefined && (
          <Tile label={t('products.againstRaw')} value={<Money v={batch.againstRaw} sign />} />
        )}
      </div>
    </OwnerOnly>
  )
}
