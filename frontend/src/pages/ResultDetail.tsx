import React from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { hasManipulationScore, useAppState } from '../state/AppState'
import { Alert, ArrowLeftIcon, Button, PrinterIcon, VerdictBadge } from '../components/ui'
import { C2PA_EXPLAINER, C2PA_TITLE, C2PA_TRUST_NOTE, describeC2pa, EXIF_STRIPPED_NOTE, MAP_COPY } from '../components/forensicsCopy'
import { cx } from '../components/ui/cx'
import type { AnalysisResult } from '../data/mock'

/* Historical detail — mirrors the live Results hierarchy (verdict hero,
   reverse-search summary, file-forensics summary) using only the fields
   that were persisted. Older records without summaries simply omit those
   sections; no heatmaps or result URLs are attempted. */

function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : String(value)
}

function formatMetric(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : value.toFixed(2)
}

function formatOutliers(
  count: number | null | undefined,
  total: number | null | undefined,
): string {
  if (count === null || count === undefined) return '—'
  if (!total) return String(count)
  return `${count} / ${total} (${((100 * count) / total).toFixed(1)}%)`
}

function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—'
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </>
)

const ReverseSearchSection: React.FC<{ result: AnalysisResult }> = ({ result }) => {
  const summary = result.reverseSearchSummary
  if (!summary) return null
  const failed = summary.status === 'error'
  const stats = [
    { value: summary.totalCount, label: 'Results found', hint: 'Exact + visually similar' },
    { value: summary.exactCount, label: 'Exact matches', hint: 'The same image, found online' },
    { value: summary.visualCount, label: 'Visual matches', hint: 'Look alike, but not the same image' },
    { value: summary.relatedCount, label: 'Related content', hint: 'Related results from the search' },
  ]
  return (
    <section className="detail-section" aria-labelledby="detail-reverse-title">
      <h3 id="detail-reverse-title">Reverse Image Search</h3>
      {failed ? (
        <p className="detail-section-note">
          Online search could not be completed for this analysis, so no result
          counts were recorded. The detection result above is unaffected.
        </p>
      ) : (
        <>
          <div className="summary-stats">
            {stats.map((item) => (
              <div className="summary-stats__item" key={item.label}>
                <p className="summary-stats__number">{formatNumber(item.value)}</p>
                <p className="summary-stats__label">{item.label}</p>
                <p className="summary-stats__hint">{item.hint}</p>
              </div>
            ))}
          </div>
          <p className="detail-section-note">
            Counts reflect all matches returned by the search at analysis time;
            only the top results were shown then, and individual result links
            were not saved.
          </p>
        </>
      )}
    </section>
  )
}

const ForensicsSection: React.FC<{ result: AnalysisResult }> = ({ result }) => {
  const summary = result.forensicsSummary
  if (!summary) return null
  const { metadata, ela, noise, edges, c2pa } = summary
  const credentials = describeC2pa(c2pa)
  // The trust note only means something when the file has credentials.
  const hasCredentials = c2pa.status ? c2pa.status !== 'none' : c2pa.found
  return (
    <section className="detail-section" aria-labelledby="detail-forensics-title">
      <h3 id="detail-forensics-title">File Forensics</h3>

      <h4>Where this file came from</h4>
      <div className="detail-sub">
        <h5>{C2PA_TITLE}</h5>
        <p className="detail-section-note detail-origin__explainer">{C2PA_EXPLAINER}</p>
      </div>
      <Alert tone={credentials.tone} title={credentials.title}>
        <p className="detail-alert-text">{credentials.body}</p>
      </Alert>
      {hasCredentials && <p className="detail-section-note detail-origin__trust">{C2PA_TRUST_NOTE}</p>}
      <div className="detail-sub">
        <h5>File details</h5>
      </div>

      {metadata.available ? (
        <>
          <dl className="detail-kv">
            <Row label="Camera details">{metadata.hasExif ? 'Included in the file' : 'None'}</Row>
            <Row label="Location data">{metadata.hasGps ? 'Included in the file' : 'None'}</Row>
            <Row label="Format">{metadata.format ?? '—'}</Row>
            <Row label="Dimensions">
              {metadata.width !== null && metadata.height !== null
                ? `${metadata.width} × ${metadata.height}`
                : '—'}
            </Row>
            <Row label="File size">{formatFileSize(metadata.fileSize)}</Row>
          </dl>
          {!metadata.hasExif && <p className="detail-section-note">{EXIF_STRIPPED_NOTE}</p>}
        </>
      ) : (
        <p className="detail-section-note">
          File details were not available for this analysis.
          {metadata.fileSize !== null ? ` File size: ${formatFileSize(metadata.fileSize)}.` : ''}
        </p>
      )}

      <details className="detail-sub">
        <summary>Technical details</summary>
        <p className="detail-section-note">
          The maps from this analysis are not saved. These measurements describe the
          image and can’t show on their own whether it was edited.
        </p>

        <h5>{MAP_COPY.ela.title}</h5>
        {!ela.available ? (
          <p className="detail-section-note">Not available.</p>
        ) : (
          <>
            {ela.applicable === false && (
              <p className="detail-section-note">
                Error level analysis only works on JPEG files, so these values aren’t
                meaningful for this file.
              </p>
            )}
            <dl className="detail-kv">
              <Row label="Mean error">{formatMetric(ela.meanError)}</Row>
              <Row label="Max error">{formatMetric(ela.maxError)}</Row>
              <Row label="JPEG quality">{formatNumber(ela.jpegQuality)}</Row>
              <Row label="Outlier blocks">
                {formatOutliers(ela.outlierBlockCount, ela.totalBlockCount)}
              </Row>
            </dl>
          </>
        )}

        <h5>{MAP_COPY.noise.title}</h5>
        {noise.available ? (
          <dl className="detail-kv">
            <Row label="Mean block variance">{formatMetric(noise.meanBlockVariance)}</Row>
            <Row label="Standard deviation">{formatMetric(noise.stdBlockVariance)}</Row>
            <Row label="Outlier blocks">
              {formatOutliers(noise.outlierBlockCount, noise.totalBlockCount)}
            </Row>
          </dl>
        ) : (
          <p className="detail-section-note">Not available.</p>
        )}

        <h5>{MAP_COPY.edges.title}</h5>
        {edges.available ? (
          <dl className="detail-kv">
            <Row label="Mean edge density">{formatMetric(edges.meanEdgeDensity)}</Row>
            <Row label="Standard deviation">{formatMetric(edges.stdEdgeDensity)}</Row>
            <Row label="Max edge density">{formatMetric(edges.maxEdgeDensity)}</Row>
            <Row label="Outlier blocks">
              {formatOutliers(edges.outlierBlockCount, edges.totalBlockCount)}
            </Row>
          </dl>
        ) : (
          <p className="detail-section-note">Not available.</p>
        )}
      </details>
    </section>
  )
}

export const ResultDetail: React.FC = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const { history } = useAppState()

  const result = history.find((r) => r.id === id)
  if (!result) return <Navigate to="/history" replace />

  const hasScore = hasManipulationScore(result.verdictLabel)
  const score = Math.max(0, Math.min(100, Math.round(result.confidence)))

  return (
    <AppShell>
      {/* Print-only letterhead: hidden on screen, shown at the top of Print/Save-PDF. */}
      <div className="result-print-header">
        <img src="/assets/logo-teal.png" alt="Clarus" />
      </div>
      <div className="detail-back">
        <Button variant="link" size="sm" onClick={() => navigate('/history')}>
          <ArrowLeftIcon aria-hidden="true" />
          Back to results
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // Expand collapsed forensic sections so the printout is complete.
            document.querySelectorAll<HTMLDetailsElement>('.detail-sub').forEach((el) => {
              el.open = true
            })
            window.print()
          }}
        >
          <PrinterIcon aria-hidden="true" />
          Print / Save PDF
        </Button>
      </div>

      <div className="detail-layout">
        <section
          className={cx('result-card', 'result-hero', `result-hero--${result.verdict}`)}
          aria-labelledby="detail-verdict-title"
        >
          <div className="result-hero__top">
            <h2 className="result-label">Detection result</h2>
            <VerdictBadge verdict={result.verdict} label={result.verdictLabel} />
          </div>

          <div className="result-hero__verdict">
            <p id="detail-verdict-title" className="result-verdict">
              {result.verdictLabel}
            </p>
            {hasScore && (
              <div className="result-score" role="img" aria-label={`Manipulation score: ${score} out of 100`}>
                <span className="result-score__number" aria-hidden="true">
                  {score}
                  <small>/100</small>
                </span>
                <span className="result-score__label" aria-hidden="true">
                  Manipulation score
                </span>
              </div>
            )}
          </div>

          {hasScore && (
            <div className="result-scale" aria-hidden="true">
              <div className="result-scale__bar">
                <span className="result-scale__fill" style={{ width: `${score}%` }} />
                <span className="result-scale__marker" style={{ left: `${score}%` }} />
              </div>
              <div className="result-scale__ends">
                <span>Looks authentic</span>
                <span>Looks manipulated</span>
              </div>
            </div>
          )}

          <div className="result-hero__found">
            <h3 className="result-label">What we found</h3>
            <p className="result-found">{result.summary}</p>
            <p className="detail-meta">
              {result.fileName} · {result.timestamp}
            </p>
          </div>
        </section>

        <ReverseSearchSection result={result} />
        <ForensicsSection result={result} />
      </div>
    </AppShell>
  )
}
