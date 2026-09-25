import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { Field, Input, PageHead, Pill } from '../components/ui'
import { Members } from '../components/Members'
import { Glyph } from '../components/glyphs'
import { sendOtp, signOut, verifyOtp } from '../cloud/supabase'
import type { CloudState } from '../hooks/useCloud'
import { useToast } from '../hooks/useToast'
import { INSUFFICIENT_PRIVILEGE, RPC, USAGE_WARN_AT, type FarmMembership, type FarmUsage } from '../sync/contract'
import { getEngine } from '../sync'
import { useLinkedFarm, useSyncStatus } from '../sync/useSync'

/** More → Cloud: sign in, upload or open a farm, sync status, members (owner), delete (owner). `s` is null when the phone has no farm yet. */
export default function Cloud({ s, cloud }: { s: Snapshot | null; cloud: CloudState }) {
  const { t } = useTranslation()
  const toast = useToast()
  const nav = useNavigate()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [farms, setFarms] = useState<FarmMembership[] | null>(null)
  const [usage, setUsage] = useState<(FarmUsage & { farmId: string }) | null>(null)
  const session = cloud.configured ? cloud.session : null
  const userId = session?.user.id
  const linked = useLinkedFarm(userId)
  const status = useSyncStatus()

  const refresh = useCallback(() => {
    const engine = getEngine()
    return engine.api
      .rpc(RPC.acceptInvites)
      .then(() => engine.api.rpc<FarmMembership[]>(RPC.myFarms))
      .then(
        (list) => setFarms(list),
        () => {
          setFarms([])
          toast(t('sync.failed'))
        },
      )
  }, [t, toast])
  useEffect(() => {
    if (!userId) return
    void refresh()
    return () => setFarms(null) // signed out: no farm list until the next sign-in has loaded one
  }, [userId, refresh])

  // How full the farm is against the quotas of migration 0008, so the ceiling is a warning
  // weeks ahead rather than a feed log that will not save one morning.
  const linkedFarmId = linked?.farmId
  useEffect(() => {
    if (!linkedFarmId) return
    let alive = true
    void getEngine()
      .api.rpc<FarmUsage>(RPC.farmUsage, { p_farm_id: linkedFarmId })
      .then(
        (u) => {
          if (alive) setUsage({ ...u, farmId: linkedFarmId })
        },
        () => {
          if (alive) setUsage(null)
        },
      )
    return () => {
      alive = false
    }
  }, [linkedFarmId, status.at])
  // Carries its farm id rather than being cleared in the effect, so a figure from the farm this
  // phone followed a moment ago can never be shown against the one it follows now.
  const room = usage && usage.farmId === linkedFarmId ? usage : null

  if (!cloud.configured) {
    return (
      <div className="page stack">
        <PageHead title={t('sync.title')} back />
        <div className="banner warn">{t('cloud.notConfigured')}</div>
      </div>
    )
  }

  const send = async () => {
    setBusy(true)
    try {
      await sendOtp(email.trim())
      setSent(true)
      toast(t('cloud.codeSent'))
    } catch {
      toast(t('cloud.failed'))
    } finally {
      setBusy(false)
    }
  }
  const verify = async () => {
    setBusy(true)
    try {
      await verifyOtp(email.trim(), code.trim())
    } catch {
      toast(t('cloud.invalidCode'))
    } finally {
      setBusy(false)
    }
  }
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      if (done) toast(done)
    } catch (e) {
      const err = e as { kind?: string; message?: string }
      const full = err.message?.includes(INSUFFICIENT_PRIVILEGE) && err.message.includes('already owns')
      toast(full ? t('sync.tooManyFarms') : err.kind === 'offline' ? t('cloud.offline') : t('sync.failed'))
    } finally {
      setBusy(false)
    }
  }
  const syncNow = () => linked && run(() => getEngine().sync(linked.farmId))
  const upload = () =>
    userId &&
    run(async () => {
      await getEngine().uploadFarm(userId)
      await refresh()
    }, t('sync.uploaded'))
  const open = (fm: FarmMembership) => {
    if (!userId || !confirm(t('sync.openWarning'))) return
    void run(async () => {
      await getEngine().openFarm(fm.farm_id, fm.role, userId)
      nav('/')
    })
  }
  const remove = () => {
    if (!linked || !confirm(t('sync.deleteConfirm'))) return
    void run(async () => {
      await getEngine().deleteFarm(linked.farmId)
      nav('/')
    }, t('sync.deleted'))
  }

  /**
   * Signing out of a linked farm takes the farm off this phone with it. Without that, the next
   * account to sign in on a shared phone opens the previous farm, money included: the phone
   * keeps the rows and the local role, and neither is tied to who is signed in.
   *
   * A farm that is not linked lives nowhere else, so signing out leaves it alone.
   */
  const leave = async () => {
    await getEngine().leaveFarm()
    nav('/')
  }
  const signOutNow = () => {
    if (!linked) return run(() => signOut())
    const unpushed = status.pendingCount ?? 0
    if (unpushed > 0 && !confirm(t('sync.signOutPending', { count: unpushed }))) return
    if (!confirm(t('sync.signOutWarning'))) return
    return run(async () => {
      await leave()
      await signOut()
    }, t('sync.signedOut'))
  }
  const syncAndSignOut = () =>
    linked &&
    run(async () => {
      await getEngine().sync(linked.farmId)
      await leave()
      await signOut()
    }, t('sync.signedOut'))
  const leaveNow = () => {
    if (!linked || !confirm(t('sync.leaveConfirm'))) return
    void run(leave, t('sync.left'))
  }

  const localInCloud = !!s && farms?.some((fm) => fm.farm_id === s.farm.id)
  const stateText =
    status.state === 'idle' ? (linked?.lastPulledAt ? t('sync.ok') : t('sync.idle')) : t(`sync.${status.state}`)
  const stateTone =
    status.state === 'syncing'
      ? 'dim'
      : status.state === 'ok' || status.state === 'idle'
        ? 'ok'
        : status.state === 'offline'
          ? 'warn'
          : 'bad'
  const last = status.at ?? linked?.lastPulledAt

  return (
    <div className="page stack">
      <PageHead title={t('sync.title')} back />
      {!cloud.ready ? null : !session ? (
        <div className="card">
          <p className="muted small" style={{ marginTop: 0 }}>
            {t('sync.intro')}
          </p>
          <Field label={t('cloud.email')}>
            <Input
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={sent}
            />
          </Field>
          {!sent ? (
            <button className="btn primary block" disabled={busy || !/.+@.+\..+/.test(email)} onClick={send}>
              {t('cloud.sendCode')}
            </button>
          ) : (
            <>
              <Field label={t('cloud.code')}>
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoFocus
                />
              </Field>
              <div className="btn-row">
                <button
                  className="btn"
                  onClick={() => {
                    setSent(false)
                    setCode('')
                  }}
                >
                  {t('common.back')}
                </button>
                <button className="btn primary" disabled={busy || code.trim().length < 6} onClick={verify}>
                  {t('cloud.verify')}
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="card">
            <div className="row between">
              <div className="grow">
                <div className="muted small">{t('cloud.signedInAs')}</div>
                <div style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{session.user.email}</div>
              </div>
              <button className="btn" disabled={busy} onClick={() => void signOutNow()}>
                {t('cloud.signOut')}
              </button>
            </div>
          </div>

          {linked && s && status.state === 'privilege' && (
            // Access removed (docs/REDESIGN.md, 6e): the one card, with the way to clear this phone.
            <div className="card empty-card">
              <div className="trio" aria-hidden="true">
                <span className="tile-icon">
                  <svg
                    viewBox="0 0 24 24"
                    width="28"
                    height="28"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
              </div>
              <h2>{t('sync.revokedTitle')}</h2>
              <p>{t('sync.revokedBody')}</p>
              <button className="btn danger block" disabled={busy} onClick={leaveNow}>
                {t('sync.revokedClear')}
              </button>
            </div>
          )}

          {linked && s && (
            <div className="card">
              <div className="row between">
                <h2 style={{ margin: 0 }}>{t('sync.status')}</h2>
                <Pill tone={stateTone}>{stateText}</Pill>
              </div>
              <p className="muted small">{t('sync.linkedAs', { name: s.farm.name, role: t(`sync.${linked.role}`) })}</p>
              <div className="muted small">
                {t('sync.lastSync')}: {last ? new Date(last).toLocaleString() : t('sync.never')}
              </div>
              {status.message && status.state !== 'ok' && status.state !== 'syncing' && (
                <div className="small neg" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>
                  {status.message}
                </div>
              )}
              {status.rejected && (
                <div className="small" style={{ marginTop: 6 }}>
                  {t('sync.rejected', { count: status.rejected.length })}
                </div>
              )}
              {room && (
                <>
                  {/* How full the farm is, as a bar (docs/REDESIGN.md): amber near the ceiling, red at it. */}
                  <div
                    className={
                      'cover' +
                      (room.rows >= room.max_rows ? ' bad' : room.rows >= room.max_rows * USAGE_WARN_AT ? ' warn' : '')
                    }
                  >
                    <div className="bar">
                      <span style={{ width: `${Math.min(100, (room.rows / Math.max(1, room.max_rows)) * 100)}%` }} />
                    </div>
                    <span className="days">{Math.round((room.rows / Math.max(1, room.max_rows)) * 100)}%</span>
                  </div>
                  <div
                    className={room.rows >= room.max_rows * USAGE_WARN_AT ? 'small neg' : 'muted small'}
                    style={{ marginTop: 6 }}
                  >
                    {room.rows >= room.max_rows
                      ? t('sync.usageFull')
                      : room.rows >= room.max_rows * USAGE_WARN_AT
                        ? t('sync.usageNear', { used: room.rows, max: room.max_rows })
                        : t('sync.usage', { used: room.rows, max: room.max_rows })}
                  </div>
                </>
              )}
              <button
                className="btn primary block"
                style={{ marginTop: 10 }}
                disabled={busy || status.state === 'syncing'}
                onClick={syncNow}
              >
                <Glyph name="refresh" /> {status.state === 'syncing' ? t('sync.syncing') : t('sync.syncNow')}
              </button>
              {!!status.pendingCount && status.state !== 'privilege' && (
                <button
                  className="btn block"
                  style={{ marginTop: 8 }}
                  disabled={busy || status.state === 'syncing'}
                  onClick={() => void syncAndSignOut()}
                >
                  {t('sync.signOutSyncFirst')}
                </button>
              )}
            </div>
          )}

          {linked && s && linked.role === 'owner' && (
            <Members farmId={linked.farmId} api={getEngine().api} selfId={session.user.id} />
          )}

          {!linked && s && farms && !localInCloud && (
            <div className="card">
              <h2>{t('sync.uploadTitle')}</h2>
              <p className="muted small">{t('sync.uploadBody')}</p>
              <button className="btn primary block" disabled={busy} onClick={upload}>
                {busy ? t('sync.syncing') : t('sync.upload')}
              </button>
            </div>
          )}

          {farms && farms.length === 0 && (
            <div className="banner warn">
              <span className="grow">
                {t('sync.noFarms')} {t('sync.askOwner', { email: session.user.email })}
              </span>
            </div>
          )}

          {farms && farms.length > 0 && (
            <div className="card pad0">
              <div className="muted small" style={{ padding: '10px 14px 0' }}>
                {t('sync.farms')}
              </div>
              <ul className="list">
                {farms.map((fm) => {
                  const here = linked?.farmId === fm.farm_id
                  return (
                    <li key={fm.farm_id}>
                      <div className="grow">
                        <div className="title">
                          {fm.name} {here && <Pill tone="ok">{t('sync.thisPhone')}</Pill>}
                        </div>
                        <div className="meta">
                          {t(`sync.${fm.role}`)} · {fm.currency}
                        </div>
                      </div>
                      {!here && (
                        <button className="btn" style={{ minHeight: 36 }} disabled={busy} onClick={() => open(fm)}>
                          {t('sync.open')}
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {linked && s && status.state !== 'privilege' && (
            <button className="btn block" disabled={busy} onClick={leaveNow}>
              {t('sync.leaveFarm')}
            </button>
          )}

          {linked && s && linked.role === 'owner' && (
            <button className="btn danger block" disabled={busy} onClick={remove}>
              {t('sync.deleteFarm')}
            </button>
          )}
        </>
      )}
    </div>
  )
}
