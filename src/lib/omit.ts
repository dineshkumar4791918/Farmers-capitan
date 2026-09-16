/** A shallow copy of `obj` without the given own keys (what `const { k: _, ...rest } = obj` gives, without the unused binding). */
export function omit<T extends object, K extends keyof T>(obj: T, ...keys: K[]): Omit<T, K> {
  const out = { ...obj } as Record<PropertyKey, unknown>
  for (const k of keys) delete out[k]
  return out as Omit<T, K>
}
