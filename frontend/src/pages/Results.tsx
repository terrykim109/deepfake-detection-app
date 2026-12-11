import React, { useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { AppShell } from '../components/AppShell'
import { Modal } from '../components/Modal'
import { ImageZoom } from '../components/ImageZoom'
import { OnlineSearchPanel } from '../components/OnlineSearchPanel'
import { ForensicsPanel } from '../components/ForensicsPanel'
import { useAppState } from '../state/AppState'
import { Button, CheckCircleIcon, InfoIcon } from '../components/ui'
import { cx } from '../components/ui/cx'
import '../styles/forensicsTest.css'

/* Fixed advisory text required on every result (SDS §4.1.2.7, BR-12 / FR-11). */
const DISCLAIMER =
  'This tool provides a preliminary screening only. It is not a forensic, legal, academic, or identity-verification authority. Results are estimates and should not be treated as definitive proof. Always verify important media through additional sources.'

/* Figma option D titles; the backend's labels ("…detected") run to three lines at this size */
const VERDICT_TITLE = {
  warn: 'Possible manipulation',
  fake: 'Likely manipulated',
  real: 'No signs of manipulation',
} as const

/** Text cut to `lines` lines, with Read more only when it actually overflows. */
const ClampedText: React.FC<{
  lines: number
  className?: string
  children: React.ReactNode
}> = ({ lines, className, children }) => {
  const ref = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false)
  const [overflows, setOverflows] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || open) return
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [children, open])

  return (
    <>
      <p
        ref={ref}
        className={cx('result-clamp', open && 'is-open', className)}
        style={{ '--lines': lines } as React.CSSProperties}
      >
        {children}
      </p>
      {overflows && (
        <button type="button" className="result-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Show less' : 'Read more'}
        </button>
      )}
    </>
  )
}

/* Compact at-a-glance strip built only from data already shown below. */
const AnalysisOverview: React.FC = () => {
  const { currentResult } = useAppState()
  if (!currentResult) return null
  const { onlineSearch, forensics, findings } = currentResult
  const searchValue = !onlineSearch
    ? 'Not returned'
    : onlineSearch.status === 'error'
      ? 'Unavailable'
      : `${onlineSearch.totalCount} result${onlineSearch.totalCount === 1 ? '' : 's'} found`
  const forensicsValue = !forensics
    ? 'Not returned'
    : forensics.metadata?.available
      ? `${forensics.metadata.file_info?.format ?? 'Image'} · ${forensics.metadata.file_info?.width ?? '—'} × ${forensics.metadata.file_info?.height ?? '—'}`
      : 'Partially available'
  const items = [
    { label: 'Reverse image search', value: searchValue, note: onlineSearch && onlineSearch.status !== 'error' ? `${onlineSearch.exactCount} exact · ${onlineSearch.visualCount} visual` : undefined },
    { label: 'File forensics', value: forensicsValue, note: forensics?.c2pa.found ? 'C2PA signature detected' : undefined },
    { label: 'Flagged regions', value: findings && findings.length > 0 ? `${findings.length} region${findings.length === 1 ? '' : 's'} marked` : 'None marked', note: undefined },
  ]
  return (
    <dl className="result-overview" aria-label="Analysis overview">
      {items.map((item) => (
        <div className="result-overview__item" key={item.label}>
          <dt className="result-overview__label">{item.label}</dt>
          <dd className="result-overview__value">{item.value}</dd>
          {item.note ? <p className="result-overview__note">{item.note}</p> : null}
        </div>
      ))}
    </dl>
  )
}

/* Figma: "Results — 3 options", option D. Image and flagged areas on the
   left; verdict, manipulation score and what the models found on the
   right, then the detailed summary and online search. Forensics stays
   collapsed below.

   After analysis the original image is deleted from our servers (FR-12).
   A session-only local preview remains so the user can inspect/zoom. */
export const Results: React.FC = () => {
  const navigate = useNavigate()
  const { currentResult, previewUrl, saveResult, isSaved, clearAnalysis } = useAppState()
  const [saved, setSaved] = useState(false)
  const alreadySaved = currentResult ? isSaved(currentResult.id) : false

  if (!currentResult) return <Navigate to="/upload" replace />

  const save = () => {
    // History stores the result metadata only — never the original image
    saveResult(currentResult)
    setSaved(true)
  }

  const analyzeAnother = () => {
    clearAnalysis()
    navigate('/upload')
  }

  const privacyText =
    currentResult.privacyMessage ||
    'Your original image has been deleted from our servers. Only this analysis result was kept.'

  // confidence is the ensemble's manipulation likelihood (0 authentic, 100 manipulated).
  // A failed detection comes back as 0, which must not read as "looks authentic".
  const hasScore = !currentResult.detectionError
  const score = Math.max(0, Math.min(100, Math.round(currentResult.confidence)))

  return (
    <AppShell>
      <h1 className="visually-hidden">Analysis result</h1>

      <div className="result-layout">
        <section className="result-card result-image" aria-labelledby="result-image-title">
          <header className="result-image__head">
            <h2 id="result-image-title" className="result-label">
              Your image
            </h2>
            <span className="result-image__meta">
              <span className="result-image__file">{currentResult.fileName}</span>
              <span className="result-image__time">Analyzed {currentResult.timestamp}</span>
            </span>
          </header>

          {previewUrl ? (
            <ImageZoom src={previewUrl} alt={currentResult.fileName} findings={currentResult.findings} />
          ) : (
            <div className="result-thumb" aria-hidden="true">
              <img className="icon" src="/assets/icon-image.svg" alt="" />
              <p className="result-thumb-note">Original image removed</p>
            </div>
          )}

          <div className="result-actions">
            <Button variant="ghost" size="lg" onClick={analyzeAnother}>
              Analyze another
            </Button>
            <Button size="lg" onClick={save} disabled={alreadySaved}>
              {alreadySaved ? 'Saved' : 'Save result'}
            </Button>
          </div>
        </section>

        <div className="result-main">
          <section
            className={cx('result-card', 'result-hero', `result-hero--${currentResult.verdict}`)}
            aria-labelledby="result-verdict"
          >
            <div className="result-hero__top">
              <h2 className="result-label">Result</h2>
              <span className="result-chip">
                <InfoIcon />
                Screening estimate, not proof
              </span>
            </div>

            <div className="result-hero__verdict">
              <p id="result-verdict" className="result-verdict">
                {hasScore ? VERDICT_TITLE[currentResult.verdict] : currentResult.verdictLabel}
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
              <ClampedText lines={2} className="result-found">
                {currentResult.summary}
              </ClampedText>
            </div>
          </section>

          <AnalysisOverview />

          {/* The level summary service and its component (LevelSummary) are on
              feature/generated-summary. Until that merges, this box shows the
              controls disabled and generates nothing. */}
          <details className="result-card result-summary-disclosure">
            <summary className="result-summary-disclosure__summary">
              Detailed summary
              <span className="result-summary-disclosure__hint">Not connected yet</span>
            </summary>
            <div className="result-summary-disclosure__body">
              <div className="result-summary__head">
                <h2 id="detailed-summary-title" className="visually-hidden">
                  Detailed summary
                </h2>
                <p className="result-summary__notice">
                  Generating a summary uploads your temporary preview to our server for in-memory forensic checks.
                  Only text findings go to the AI summary service.
                </p>
              </div>
              <div className="result-summary__controls">
                <label htmlFor="summary-level">Explanation level</label>
                <select id="summary-level" className="result-summary__select" defaultValue="beginner" disabled>
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="technical">Technical</option>
                </select>
                <button type="button" className="result-summary__generate" disabled>
                  Generate summary
                </button>
              </div>
              <p className="result-summary__status" role="status">
                Summary generation isn’t connected yet.
              </p>
            </div>
          </details>

          <OnlineSearchPanel data={currentResult.onlineSearch} />
        </div>
      </div>

      {currentResult.forensics && (
        <details className="ui-card forensics-disclosure">
          <summary className="forensics-disclosure__summary">
            File forensics
            <span className="forensics-disclosure__hint">Metadata · ELA · Noise · Edges · C2PA</span>
          </summary>
          <ForensicsPanel forensics={currentResult.forensics} />
        </details>
      )}

      <p className="result-fineprint">
        {privacyText} {DISCLAIMER}
      </p>

      {saved && (
        <Modal
          title="Results Saved"
          subtitle={'Results can be viewed in the “History” Page. The original image was not saved.'}
          icon={<CheckCircleIcon />}
          tone="success"
          onClose={() => setSaved(false)}
          actions={<Button onClick={() => setSaved(false)}>OK</Button>}
        />
      )}
    </AppShell>
  )
}
