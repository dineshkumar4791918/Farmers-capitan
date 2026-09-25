import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { feedbackBody, mailtoUrl, whatsappUrl } from '../lib/feedback'
import { Sheet } from './ui'
import { requestWalkthrough } from './Walkthrough'
import { ReportProblemRow } from './ReportProblem'
import { Glyph } from './glyphs'

/** Extra rows for the More list: feedback, the guide, and privacy. Rendered inside the same <ul>. */
export function MoreExtras({ s }: { s: Snapshot }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const subject = t('onboard.feedbackSubject')
  const body = feedbackBody({
    version: __APP_VERSION__,
    farmLine: t('onboard.farmLine', {
      pens: s.pens.length,
      animals: s.animals.length,
      batches: s.batches.length,
      feedLogs: s.feedLogs.length,
    }),
    language: i18n.language,
    languageLabel: t('onboard.languageLine'),
    deviceLabel: t('onboard.deviceLine'),
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent,
    writeLabel: t('onboard.feedbackWrite'),
  })
  return (
    <>
      <li>
        <button type="button" className="row grow linkish" onClick={() => setOpen(true)}>
          <span className="row-icon">
            <Glyph name="messageCircle" />
          </span>
          <span className="title grow">{t('onboard.feedback')}</span>
          <span className="meta">›</span>
        </button>
      </li>
      <ReportProblemRow />
      <li>
        <button type="button" className="row grow linkish" onClick={requestWalkthrough}>
          <span className="row-icon">
            <Glyph name="bookOpen" />
          </span>
          <span className="title grow">{t('onboard.guideAgain')}</span>
          <span className="meta">›</span>
        </button>
      </li>
      <li>
        <Link to="/more/privacy" className="row grow">
          <span className="row-icon">
            <Glyph name="shieldCheck" />
          </span>
          <span className="title grow">{t('onboard.privacy')}</span>
          <span className="meta">›</span>
        </Link>
      </li>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('onboard.feedback')}>
        <p className="muted small" style={{ marginTop: 0 }}>
          {t('onboard.feedbackHint')}
        </p>
        <div className="btn-row">
          <a className="btn primary big" href={mailtoUrl(subject, body)} onClick={() => setOpen(false)}>
            {t('onboard.byEmail')}
          </a>
          <a
            className="btn big"
            href={whatsappUrl(subject, body)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
          >
            {t('onboard.byWhatsApp')}
          </a>
        </div>
      </Sheet>
    </>
  )
}
