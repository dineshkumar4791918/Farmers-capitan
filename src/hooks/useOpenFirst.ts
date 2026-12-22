import { useEffect } from 'react'
import { useMatch, useNavigate } from 'react-router-dom'
import { useIsWide } from '../lib/wide'

/**
 * On a wide screen a list with nothing chosen opens its first row beside it (SplitRoute). Only at
 * the list's own address, which opening a row leaves, so it can never fire twice in a row; and it
 * takes that address's place in the history, so Back does not land on it and open the row again.
 */
export function useOpenFirst(listPath: '/animals' | '/crops', firstRow: string | undefined): void {
  const wide = useIsWide()
  const nothingChosen = useMatch(listPath) !== null
  const nav = useNavigate()
  useEffect(() => {
    if (wide && nothingChosen && firstRow) nav(firstRow, { replace: true })
  }, [wide, nothingChosen, firstRow, nav])
}
