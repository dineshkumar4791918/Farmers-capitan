import type { ReactNode } from 'react'
import { useIsOwner } from '../sync/role'

/**
 * Renders its children for the farm owner only. Workers get `fallback` (nothing by default).
 * Wrap money: prices, costs, profit, reports, market rates, and the owner's cloud controls.
 */
export function OwnerOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const owner = useIsOwner()
  return <>{owner ? children : fallback}</>
}
