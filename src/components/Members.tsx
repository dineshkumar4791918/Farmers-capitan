import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Role } from '../db/types'
import { RPC, type FarmMembers } from '../sync/contract'
import type { SyncApi } from '../sync/engine'
import { useToast } from '../hooks/useToast'
import { Field, Input, Pill, Select } from './ui'
import { setMembers } from '../sync/members'
import { useBusy } from '../hooks/useBusy'

/** Owner only: members and pending invites of the farm, invite by email with a role, cancel an invite, remove a member. */
export function Members({ farmId, api, selfId }: { farmId: string; api: SyncApi; selfId: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [data, setData] = useState<FarmMembers | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('worker')
  const [busy, run] = useBusy()

  const refresh = useCallback(
    () =>
      api
        .rpc<FarmMembers>(RPC.listMembers, { p_farm_id: farmId })
        .then((r) => {
          setData(r)
          setMembers(farmId, r.members) // cached for the "logged by" labels on timelines
        })
        .catch(() => {
          /* offline: keep what we have */
        }),
    [api, farmId],
  )
  useEffect(() => {
    void refresh()
  }, [refresh])

  const call = (fn: () => Promise<unknown>, done?: string) =>
    run(async () => {
      try {
        await fn()
        if (done) toast(done)
        await refresh()
      } catch {
        toast(t('sync.failed'))
      }
    })
  const invite = () =>
    call(async () => {
      await api.rpc(RPC.inviteMember, { p_farm_id: farmId, p_email: email.trim(), p_role: role })
      setEmail('')
    }, t('sync.invited'))
  const cancel = (id: string) => call(() => api.rpc(RPC.cancelInvite, { p_invite_id: id }))
  const remove = (userId: string) => {
    if (confirm(t('sync.removeConfirm')))
      void call(() => api.rpc(RPC.removeMember, { p_farm_id: farmId, p_user_id: userId }))
  }

  return (
    <div className="card">
      <h2>{t('sync.members')}</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('sync.workerHint')}
      </p>
      {data && (
        <ul className="list" style={{ marginBottom: 10 }}>
          {data.members.map((m) => (
            <li key={m.user_id}>
              <div className="grow">
                <div className="title" style={{ overflowWrap: 'anywhere' }}>
                  {m.email ?? m.user_id}
                  {m.user_id === selfId && <span className="muted small"> ({t('sync.you')})</span>}
                </div>
                <div className="meta">
                  <Pill tone={m.role === 'owner' ? 'ok' : 'dim'}>{t(`sync.${m.role}`)}</Pill>
                </div>
              </div>
              {m.user_id !== selfId && (
                <button
                  className="btn ghost"
                  style={{ minHeight: 36, color: 'var(--red)' }}
                  disabled={busy}
                  onClick={() => remove(m.user_id)}
                >
                  {t('sync.remove')}
                </button>
              )}
            </li>
          ))}
          {data.invites.map((i) => (
            <li key={i.id}>
              <div className="grow">
                <div className="title" style={{ overflowWrap: 'anywhere' }}>
                  {i.email}
                </div>
                <div className="meta">
                  <Pill tone="warn">{t('sync.invites')}</Pill> {t(`sync.${i.role}`)}
                </div>
              </div>
              <button className="btn ghost" style={{ minHeight: 36 }} disabled={busy} onClick={() => cancel(i.id)}>
                {t('sync.cancelInvite')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="field-row">
        <Field label={t('sync.inviteEmail')}>
          <Input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label={t('sync.inviteRole')}>
          <Select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            options={[
              { value: 'worker', label: t('sync.worker') },
              { value: 'owner', label: t('sync.owner') },
            ]}
          />
        </Field>
      </div>
      <button className="btn primary block" disabled={busy || !/.+@.+\..+/.test(email)} onClick={invite}>
        {t('sync.invite')}
      </button>
    </div>
  )
}
