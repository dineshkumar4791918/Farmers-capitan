// When the sync runs (docs/SYNC_DESIGN.md "Client notes"): at start, every 5 minutes, 20 s
// after the last local write, when the phone comes back online, when the app comes back to
// the foreground after 30 s or more, and after a failed run with backoff (30 s, 1 min, 2 min,
// then every 5 min until a run succeeds). It also keeps the status's pendingCount fresh after
// every local write. Nothing here ever blocks a local write on connectivity.
//
// The browser pieces (window, document, timers) come in through SchedulerHost so the
// scheduler runs under fake timers in tests (scheduler.test.ts).

import type { SyncEngine, SyncStateName } from './engine'

export const EVERY_MS = 5 * 60_000
export const QUIET_MS = 20_000
export const VISIBLE_STALE_MS = 30_000
export const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000] as const
/** Coalesces the pending-count refresh after a burst of writes. */
export const PENDING_DEBOUNCE_MS = 300

export interface SchedulerHost {
  online(): boolean
  visible(): boolean
  /** Subscribes to the browser's 'online' or 'visibilitychange' event; returns the unsubscribe. */
  on(event: 'online' | 'visibilitychange', fn: () => void): () => void
  /** Subscribes to local writes (FarmDB.onWrite); returns the unsubscribe. */
  onWrite(fn: () => void): () => void
}

/** The real browser and the app database. */
export function browserHost(db: { onWrite(fn: () => void): () => void }): SchedulerHost {
  return {
    online: () => navigator.onLine,
    visible: () => document.visibilityState !== 'hidden',
    on: (event, fn) => {
      const target: EventTarget = event === 'online' ? window : document
      target.addEventListener(event, fn)
      return () => target.removeEventListener(event, fn)
    },
    onWrite: (fn) => db.onWrite(fn),
  }
}

export class SyncScheduler {
  /** Failed runs since the last success; picks the backoff delay. */
  failures = 0
  /** Set when the server refused this phone's membership; the triggers are stopped for good. */
  revoked = false
  /** Delay of the retry currently scheduled, for the UI and tests. */
  retryInMs: number | undefined
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private quietTimer: ReturnType<typeof setTimeout> | undefined
  private pendingTimer: ReturnType<typeof setTimeout> | undefined
  private every: ReturnType<typeof setInterval> | undefined
  private lastOkAt: number | undefined
  private stops: (() => void)[] = []
  private tasks = new Set<Promise<unknown>>()

  constructor(
    readonly engine: SyncEngine,
    readonly farmId: string,
    readonly host: SchedulerHost,
  ) {}

  /** Starts the triggers and runs once. Returns the stop function. */
  start(): () => void {
    this.every = setInterval(this.run, EVERY_MS)
    this.stops.push(this.host.on('online', this.onOnline))
    this.stops.push(this.host.on('visibilitychange', this.onVisibility))
    this.stops.push(this.host.onWrite(this.onWrite))
    void this.run()
    return () => this.stop()
  }

  stop(): void {
    clearInterval(this.every)
    clearTimeout(this.retryTimer)
    clearTimeout(this.quietTimer)
    clearTimeout(this.pendingTimer)
    this.retryInMs = undefined
    for (const s of this.stops) s()
    this.stops = []
  }

  /** One run: skipped while offline (the 'online' event will bring it back); a failure schedules the retry. */
  run = (): Promise<void> => this.track(this.attempt())

  private async attempt(): Promise<void> {
    clearTimeout(this.retryTimer)
    this.retryInMs = undefined
    if (!this.host.online()) {
      await this.engine.refreshPendingCount().catch(() => {})
      return
    }
    try {
      await this.engine.sync(this.farmId)
      this.failures = 0
      this.lastOkAt = Date.now()
    } catch (e) {
      this.failures++
      await this.engine.refreshPendingCount().catch(() => {})
      // Access withdrawn: the owner removed this member, or the farm is gone. Retrying cannot
      // fix that, and a phone that retries every 5 minutes forever is how a removed worker ends
      // up keeping the herd. Stop the triggers and leave the screen to offer "Leave this farm".
      if ((e as { kind?: SyncStateName }).kind === 'privilege') {
        this.revoked = true
        this.stop()
        return
      }
      this.scheduleRetry()
    }
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.tasks.add(p)
    p.finally(() => {
      this.tasks.delete(p)
    }).catch(() => {})
    return p
  }

  /** Resolves once every run and pending-count refresh started so far has finished (for tests). */
  async settled(): Promise<void> {
    while (this.tasks.size) await Promise.allSettled([...this.tasks])
  }

  /** Back online: the backoff restarts and the sync runs at once. */
  onOnline = (): void => {
    this.failures = 0
    void this.run()
  }

  /** App back in the foreground: sync when the last success is 30 s old or more. */
  onVisibility = (): void => {
    if (!this.host.visible()) return
    if (this.lastOkAt !== undefined && Date.now() - this.lastOkAt < VISIBLE_STALE_MS) return
    void this.run()
  }

  /** A local write: refresh the pending count soon and sync after 20 s of quiet. */
  onWrite = (): void => {
    clearTimeout(this.pendingTimer)
    this.pendingTimer = setTimeout(() => {
      void this.track(this.engine.refreshPendingCount().catch(() => {}))
    }, PENDING_DEBOUNCE_MS)
    clearTimeout(this.quietTimer)
    this.quietTimer = setTimeout(this.run, QUIET_MS)
  }

  private scheduleRetry(): void {
    const delay = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length) - 1]
    this.retryInMs = delay
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(this.run, delay)
  }
}
