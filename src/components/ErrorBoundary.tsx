import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { recordError, type RedactNames } from '../lib/errorLog'
import { ReportProblemSheet } from './ReportProblem'

/**
 * Catches a rendering crash on one screen (backlog item 10) so the tab bar stays usable and
 * the user sees "Your data is safe" instead of a blank app. Key it on the pathname so
 * navigating away resets it.
 */
export class ErrorBoundary extends Component<
  { screen: string; names: RedactNames; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    recordError(error, this.props.screen, this.props.names)
  }

  reset = (): void => {
    this.setState({ failed: false })
  }

  render(): ReactNode {
    if (this.state.failed) return <CrashCard onReset={this.reset} />
    return this.props.children
  }
}

function CrashCard({ onReset }: { onReset: () => void }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const [report, setReport] = useState(false)
  const home = () => {
    nav('/')
    onReset()
  }
  return (
    <div className="page stack">
      <div className="card crash-card" role="alert">
        <h2>{t('problem.title')}</h2>
        <p>{t('problem.safe')}</p>
        <div className="btn-row">
          <button type="button" className="btn primary big" onClick={home}>
            {t('problem.home')}
          </button>
          <button type="button" className="btn big" onClick={() => setReport(true)}>
            {t('problem.report')}
          </button>
        </div>
      </div>
      <ReportProblemSheet open={report} onClose={() => setReport(false)} />
    </div>
  )
}
