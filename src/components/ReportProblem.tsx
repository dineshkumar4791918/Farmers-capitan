import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Sheet } from './ui'
import { errorReportBody, readErrors } from '../lib/errorLog'
import { mailtoUrl } from '../lib/feedback'
import { Glyph } from './glyphs'
import { useToast } from '../hooks/useToast'

/**
 * "Report a problem" (backlog item 10): shows exactly what would be sent, then opens the
 * phone's email app or copies the text. Nothing leaves the phone until the user taps Send.
 */
export function ReportProblemSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const toast = useToast()
  const version = __APP_VERSION__
  const device = typeof navigator === 'undefined' ? '' : navigator.userAgent
  // Read once per opening: the buffer holds redacted text only.
  const entries = useMemo(() => (open ? readErrors() : []), [open])
  const body = errorReportBody(entries, { version, device, language: i18n.language })
  const subject = `Farmers Captain problem report v${version}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body)
      toast(t('problem.copied'))
    } catch {
      toast(t('problem.copyFailed'))
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('problem.report')}>
      <p className="muted small" style={{ marginTop: 0 }}>
        {entries.length === 0 ? t('problem.none') : t('problem.willSend', { count: entries.length, version })}
      </p>
      <pre className="report-pre" data-testid="report-body">
        {body}
      </pre>
      <p className="muted small">{t('problem.notUntil')}</p>
      <div className="btn-row">
        <a className="btn primary big" href={mailtoUrl(subject, body)} onClick={onClose}>
          {t('problem.sendEmail')}
        </a>
        <button type="button" className="btn big" onClick={copy}>
          {t('problem.copy')}
        </button>
      </div>
      <button type="button" className="btn block ghost" style={{ marginTop: 8 }} onClick={onClose}>
        {t('common.cancel')}
      </button>
    </Sheet>
  )
}

/** A More-list row that opens the sheet. Rendered inside the same <ul> as the other rows. */
export function ReportProblemRow() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <li>
        <button type="button" className="row grow linkish" onClick={() => setOpen(true)}>
          <span className="row-icon">
            <Glyph name="triangleAlert" />
          </span>
          <span className="title grow">{t('problem.report')}</span>
          <span className="meta">›</span>
        </button>
      </li>
      <ReportProblemSheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}
