import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  analysisApi,
  type AnalysisDashboardResponse,
  type DashboardRecentAnalysis,
} from '../api/client'
import { AppShell } from '../components/AppShell'
import { useAppState } from '../state/AppState'
import {
  Alert,
  Button,
  Card,
  ClockIcon,
  EmptyState,
  ImageIcon,
  Spinner,
  UploadIcon,
  VerdictBadge,
} from '../components/ui'

const RECENT_LIMIT = 5

function formatDateTime(value: string | null): string | null {
  if (!value) return null
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return null
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function resolveDisplayName(
  username: string | undefined,
  displayName: string | null | undefined,
  userId: string | undefined,
): string {
  const candidates = [username, displayName]
  for (const candidate of candidates) {
    const trimmed = (candidate || '').trim()
    if (trimmed && trimmed !== userId) {
      return trimmed
    }
  }
  return ''
}

export const Home: React.FC = () => {
  const navigate = useNavigate()
  const { user, profile, history } = useAppState()

  const [dashboard, setDashboard] = useState<AnalysisDashboardResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const userId = user?.user_id

  const loadDashboard = useCallback(async () => {
    if (!userId) return
    setLoading(true)
    setError('')
    const res = await analysisApi.dashboard(RECENT_LIMIT)
    if (res.error || !res.data) {
      setDashboard(null)
      setError(res.error || 'Could not load your dashboard data.')
      setLoading(false)
      return
    }
    setDashboard(res.data)
    setLoading(false)
  }, [userId])

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }

    setLoading(true)
    setError('')
    analysisApi.dashboard(RECENT_LIMIT).then((res) => {
      if (!active) return
      if (res.error || !res.data) {
        setDashboard(null)
        setError(res.error || 'Could not load your dashboard data.')
      } else {
        setDashboard(res.data)
      }
      setLoading(false)
    })

    return () => {
      active = false
    }
  }, [userId])

  const savedHistoryIds = useMemo(
    () => new Set(history.map((item) => item.id)),
    [history],
  )

  const displayName = resolveDisplayName(
    profile.username || user?.username,
    user?.display_name,
    user?.user_id,
  )

  const stats = dashboard?.stats ?? null
  const recentAnalyses: DashboardRecentAnalysis[] = dashboard?.recentAnalyses ?? []

  const allCompletedUnclassified = Boolean(
    stats &&
      stats.totalAnalyzed > 0 &&
      stats.unclassifiedCompleted === stats.totalAnalyzed,
  )
  const classifiedCount = stats
    ? Math.max(0, stats.totalAnalyzed - stats.unclassifiedCompleted)
    : 0

  return (
    <AppShell>
      <div className="home-page">
        <section className="home-welcome" aria-labelledby="home-welcome-title">
          <div className="home-welcome__copy">
            <h1 id="home-welcome-title" className="home-welcome__title">
              {displayName ? `Welcome back, ${displayName}` : 'Welcome back'}
            </h1>
            <p className="home-welcome__subtitle">
              Review your image analysis activity or start a new deepfake screening.
            </p>
          </div>

          <div className="home-welcome__action">
            <Button
              size="lg"
              className="home-cta"
              onClick={() => navigate('/upload')}
            >
              <UploadIcon className="home-cta__icon" />
              Start New Analysis
            </Button>
          </div>
        </section>

        <section className="home-section" aria-labelledby="home-stats-heading">
          <div className="home-section__head">
            <h2 id="home-stats-heading" className="home-section__title">
              Analysis overview
            </h2>
          </div>

          {loading ? (
            <Card padding="md" className="home-state-card">
              <div className="home-loading" role="status">
                <Spinner size="sm" />
                <span>Loading your analysis statistics…</span>
              </div>
            </Card>
          ) : error || !stats ? (
            <Card padding="md" className="home-state-card">
              <Alert tone="error">
                {error || 'Analysis statistics are currently unavailable.'}
              </Alert>
              <div className="home-retry">
                <Button variant="ghost" size="sm" onClick={() => void loadDashboard()}>
                  Try again
                </Button>
              </div>
            </Card>
          ) : (
            <>
              <div className="home-stats">
                <Card padding="md" className="home-stat">
                  <p className="home-stat__label">Total images analysed</p>
                  <p className="home-stat__value">{stats.totalAnalyzed}</p>
                  <p className="home-stat__note">
                    Completed single-image analyses in your account history
                  </p>
                </Card>

                <Card padding="md" className="home-stat">
                  <p className="home-stat__label">Flagged as potentially manipulated</p>
                  <p className="home-stat__value">
                    {allCompletedUnclassified ? 'Unavailable' : stats.flaggedManipulated}
                  </p>
                  <p className="home-stat__note">
                    {allCompletedUnclassified
                      ? 'Earlier analyses were recorded without a stored verdict.'
                      : stats.unclassifiedCompleted > 0
                        ? `Likely or possible manipulation across ${classifiedCount} classified analyses`
                        : 'Likely or possible manipulation indicators'}
                  </p>
                </Card>

                <Card padding="md" className="home-stat">
                  <p className="home-stat__label">No strong manipulation indicators</p>
                  <p className="home-stat__value">
                    {allCompletedUnclassified ? 'Unavailable' : stats.noStrongIndicators}
                  </p>
                  <p className="home-stat__note">
                    {allCompletedUnclassified
                      ? 'Earlier analyses were recorded without a stored verdict.'
                      : 'Screening found no strong indicators (not a guarantee of authenticity)'}
                  </p>
                </Card>
              </div>

              {stats.unclassifiedCompleted > 0 && !allCompletedUnclassified && (
                <p className="home-stats-footnote">
                  {stats.unclassifiedCompleted} older completed{' '}
                  {stats.unclassifiedCompleted === 1 ? 'analysis was' : 'analyses were'}{' '}
                  recorded before verdict classifications were stored and{' '}
                  {stats.unclassifiedCompleted === 1 ? 'is' : 'are'} excluded from the
                  verdict breakdown.
                </p>
              )}
            </>
          )}
        </section>

        <div className="home-grid">
          <section className="home-section home-recent" aria-labelledby="home-recent-heading">
            <div className="home-section__head">
              <h2 id="home-recent-heading" className="home-section__title">
                Recent analyses
              </h2>
              <Button variant="link" size="sm" onClick={() => navigate('/history')}>
                View all history
              </Button>
            </div>

            <Card padding="md" className="home-recent__card">
              {loading ? (
                <div className="home-loading" role="status">
                  <Spinner size="sm" />
                  <span>Loading your recent analyses…</span>
                </div>
              ) : error || !stats ? (
                <div className="home-state-card">
                  <Alert tone="error">
                    {error || 'Recent analyses could not be loaded.'}
                  </Alert>
                  <div className="home-retry">
                    <Button variant="ghost" size="sm" onClick={() => void loadDashboard()}>
                      Try again
                    </Button>
                  </div>
                </div>
              ) : recentAnalyses.length === 0 ? (
                <EmptyState
                  icon="/assets/icon-file.svg"
                  message="You haven't analysed any images yet."
                  action={
                    <Button size="md" onClick={() => navigate('/upload')}>
                      Start New Analysis
                    </Button>
                  }
                />
              ) : (
                <ul className="home-recent__list">
                  {recentAnalyses.map((item) => {
                    const formattedDate = formatDateTime(item.createdAt)
                    const canOpenDetail = Boolean(item.id && savedHistoryIds.has(item.id))
                    const rowKey = item.requestId || item.id

                    const content = (
                      <>
                        <span className="home-recent__thumb" aria-hidden="true">
                          <ImageIcon />
                        </span>
                        <span className="home-recent__info">
                          <span className="home-recent__name">
                            {item.fileName || 'Filename not recorded'}
                          </span>
                          <span className="home-recent__meta">
                            {item.verdict ? (
                              <VerdictBadge
                                verdict={item.verdict}
                                label={item.verdictLabel || undefined}
                                size="sm"
                              />
                            ) : (
                              <span className="home-recent__unclassified">
                                Verdict not recorded
                              </span>
                            )}
                            {typeof item.confidence === 'number' && (
                              <span>{item.confidence}% confidence</span>
                            )}
                          </span>
                          {formattedDate && (
                            <span className="home-recent__time">{formattedDate}</span>
                          )}
                        </span>
                        {canOpenDetail && (
                          <span className="home-recent__cta" aria-hidden="true">
                            View
                          </span>
                        )}
                      </>
                    )

                    return (
                      <Card
                        as="li"
                        padding="none"
                        interactive={canOpenDetail}
                        className="home-recent__row"
                        key={rowKey}
                      >
                        {canOpenDetail ? (
                          <button
                            type="button"
                            className="home-recent__open"
                            onClick={() => navigate(`/result/${item.id}`)}
                          >
                            {content}
                          </button>
                        ) : (
                          <div className="home-recent__static">{content}</div>
                        )}
                      </Card>
                    )
                  })}
                </ul>
              )}
            </Card>
          </section>

          <aside className="home-section home-quick" aria-labelledby="home-quick-heading">
            <div className="home-section__head">
              <h2 id="home-quick-heading" className="home-section__title">
                Quick access
              </h2>
            </div>

            <div className="home-quick__list">
              <Card padding="md" className="home-quick__card">
                <div className="home-quick__icon" aria-hidden="true">
                  <ClockIcon />
                </div>
                <div className="home-quick__body">
                  <h3 className="home-quick__title">Analysis History</h3>
                  <p className="home-quick__desc">
                    Browse, sort, and manage your saved analysis results.
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/history')}>
                  Open History
                </Button>
              </Card>

              <Card padding="md" className="home-quick__card">
                <div className="home-quick__icon" aria-hidden="true">
                  <UploadIcon />
                </div>
                <div className="home-quick__body">
                  <h3 className="home-quick__title">Analyze an Image</h3>
                  <p className="home-quick__desc">
                    Upload a JPG, PNG, or WEBP image for deepfake screening.
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/upload')}>
                  Go to Analyze
                </Button>
              </Card>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  )
}
