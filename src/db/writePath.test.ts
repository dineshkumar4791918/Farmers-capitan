// Guard for backlog item 11, "one write path per table": no screen writes a table directly.
// Every save and delete in src/pages and src/components must go through a module in src/db
// (animals, batches, breedings, expenses, farm, feedItems, logs, pens, purchases), where the
// validation, uniqueness and in-use rules live. The scan reads the screen sources from disk
// (Vite's raw glob import), so a new `db.pens.add(...)` in a page fails `npm test` and not
// just a code review.
import { describe, expect, it } from 'vitest'
import { singleFlight } from './writePath'

/** Every screen source, keyed by its path relative to src/db, read from disk as text. */
const SCREENS: Record<string, string> = import.meta.glob(
  ['../pages/**/*.{ts,tsx}', '../components/**/*.{ts,tsx}', '!**/*.test.*'],
  { query: '?raw', import: 'default', eager: true },
)

/** What a direct write looks like from a screen. */
const DIRECT_WRITES: RegExp[] = [
  /\bdb\.[A-Za-z]+\.(add|put|update|delete|bulkAdd|bulkPut|bulkDelete|modify|clear)\s*\(/,
  /\bdb\.(table|transaction)\s*\(/,
  /\bdb\.[A-Za-z]+\.where\(.*\.(modify|delete)\s*\(/,
  /\bsoftDelete\s*\(/,
]

/** `file:line: text` for every line of a file that matches a direct write (comment lines skipped). */
function directWritesIn(file: string, source: string): string[] {
  const hits: string[] = []
  source.split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return
    if (DIRECT_WRITES.some((re) => re.test(line)))
      hits.push(`${file.replace(/^\.\.\//, 'src/')}:${i + 1}: ${line.trim()}`)
  })
  return hits
}

describe('one write path per table', () => {
  it('the patterns recognise the writes they are meant to catch', () => {
    const samples = [
      'await db.pens.add({ id: newId(), farmId, name })',
      'db.animals.put(row)',
      'await db.farms.update(id, { name })',
      'db.batches.delete(id)',
      'db.animals.bulkAdd(rows)',
      "db.table('pens').update(id, x)",
      "db.transaction('rw', db.animals, async () => {})",
      "await softDelete('pens', id)",
      "db.pens.where('id').equals(id).modify({ name })",
    ]
    for (const s of samples)
      expect(
        DIRECT_WRITES.some((re) => re.test(s)),
        s,
      ).toBe(true)
    for (const s of [
      'await savePen(db, input)',
      "db.pens.where('farmId').equals(id).toArray()",
      'const dbg = db.animals.get(id)',
    ]) {
      expect(
        DIRECT_WRITES.some((re) => re.test(s)),
        s,
      ).toBe(false)
    }
  })

  it('no file under src/pages or src/components writes a table directly', () => {
    const files = Object.keys(SCREENS)
    expect(files.length).toBeGreaterThan(20)
    expect(
      files.some((f) => f.endsWith('/pages/Pens.tsx')) &&
        files.some((f) => f.endsWith('/components/HealthSchedules.tsx')),
    ).toBe(true)
    const hits = files.flatMap((f) => directWritesIn(f, SCREENS[f]))
    expect(hits, 'route these through a src/db module:\n' + hits.join('\n')).toEqual([])
  })
})

describe('singleFlight', () => {
  it('shares the running promise for the same key and runs again once it settled; other keys run in parallel', async () => {
    let calls = 0
    const job = async () => {
      const id = ++calls
      await new Promise((r) => setTimeout(r, 5))
      return id
    }
    const [a, b, c] = await Promise.all([singleFlight('k', job), singleFlight('k', job), singleFlight('other', job)])
    expect(a).toBe(b)
    expect(calls).toBe(2)
    expect(c).not.toBe(a)
    await singleFlight('k', job)
    expect(calls).toBe(3)
  })

  it('a rejected write clears the key, so the next tap runs again', async () => {
    let n = 0
    const failing = () => {
      n++
      return Promise.reject(new Error('boom'))
    }
    await expect(singleFlight('fail', failing)).rejects.toThrow('boom')
    await expect(singleFlight('fail', failing)).rejects.toThrow('boom')
    expect(n).toBe(2)
  })
})
