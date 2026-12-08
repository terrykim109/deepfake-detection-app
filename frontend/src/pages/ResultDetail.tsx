import { Navigate, useParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { hasManipulationScore, useAppState } from '../state/AppState'
import { Card, PageHeader, ScoreDial, VerdictBadge } from '../components/ui'

/* Figma frame "Result from History" (20:45) — the score ellipse and summary. */
export const ResultDetail: React.FC = () => {
  const { id } = useParams()
  const { history } = useAppState()

  const result = history.find((r) => r.id === id)
  if (!result) return <Navigate to="/history" replace />

  return (
    <AppShell>
      <PageHeader title="Saved result" />

      <Card className="detail-card" padding="lg">
        <ScoreDial value={hasManipulationScore(result.verdictLabel) ? result.confidence : null} verdict={result.verdict} />
        <VerdictBadge verdict={result.verdict} label={result.verdictLabel} />

        <p className="detail-text">{result.summary}</p>

        <p className="detail-meta">
          {result.fileName} · {result.timestamp}
        </p>
      </Card>
    </AppShell>
  )
}
