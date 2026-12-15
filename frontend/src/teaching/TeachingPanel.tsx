import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { teachingApi } from '../api/client'
import { Alert, Button } from '../components/ui'
import type { AnalysisResult } from '../data/mock'
import { panelState, tailoredSections, type Teaching, type TipSection } from './cues'
import './teaching.css'

/* "How to check this yourself", between the result and Forensics. Shares the
   Forensics disclosure's look so the two read as one group. Session-only,
   like the flagged areas: History keeps no cues. */
export const TeachingPanel: React.FC<{ result: AnalysisResult }> = ({ result }) => {
  const { teaching } = result
  if (!teaching) return null

  const { title, open } = panelState(teaching, result.verdict, Boolean(result.detectionError))
  return (
    <details className="ui-card ui-card--pad-lg forensics-disclosure" open={open}>
      <summary className="forensics-disclosure__summary">{title}</summary>
      <p className="forensics-intro">
        Use these tips to take a closer look yourself. One sign on its own isn’t proof.
      </p>
      {teaching.source === 'static' ? (
        <TipLibrarySections />
      ) : (
        <TailoredTips teaching={teaching} findingIds={(result.findings ?? []).map((f) => f.id)} />
      )}
      <p className="teaching-more">
        <Link to="/learn">See worked examples on the Learn page</Link>
      </p>
    </details>
  )
}

const TailoredTips: React.FC<{ teaching: Teaching; findingIds: string[] }> = ({ teaching, findingIds }) => {
  const sections = tailoredSections(teaching)
  const hasFindingTips = teaching.finding_tips.length > 0
  return (
    <>
      {hasFindingTips && (
        <>
          <h3 className="teaching-heading">In the areas we flagged</h3>
          <p className="teaching-note">An AI model estimated these areas, so their outlines are approximate.</p>
          <ul className="teaching-tips">
            {teaching.finding_tips.map((tip) => (
              <li key={tip.finding_id} className="teaching-tip">
                {/* Same number as the marker on the image */}
                <h4>
                  Area {findingIds.indexOf(tip.finding_id) + 1}: {tip.label}
                </h4>
                <p>
                  <strong>What to check:</strong> {tip.tip}
                </p>
              </li>
            ))}
          </ul>
          {sections.length > 0 && <h3 className="teaching-heading">Other things to check</h3>}
        </>
      )}
      <TipSections sections={sections} openFirst />
    </>
  )
}

const TipLibrarySections: React.FC = () => {
  const [sections, setSections] = useState<TipSection[] | null>(null)
  const [failed, setFailed] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    const { data } = await teachingApi.tips()
    if (data) setSections(data.categories)
    else setFailed(true)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (failed) {
    return (
      <Alert tone="info">
        <p>The tips couldn’t be loaded. Your result isn’t affected.</p>
        <Button variant="link" onClick={() => void load()}>
          Try again
        </Button>
      </Alert>
    )
  }
  if (!sections) return <p role="status">Loading tips…</p>
  return <TipSections sections={sections} />
}

const TipSections: React.FC<{ sections: TipSection[]; openFirst?: boolean }> = ({ sections, openFirst = false }) => (
  <div className="teaching-sections">
    {sections.map((section, index) => (
      <details key={section.id} className="teaching-section" open={openFirst && index === 0}>
        <summary className="teaching-section__summary">
          <span className="teaching-section__title">{section.title}</span>
          <span className="teaching-section__count">
            {section.tips.length} {section.tips.length === 1 ? 'tip' : 'tips'}
          </span>
          <span className="teaching-section__note">{section.note}</span>
        </summary>
        <ul className="teaching-tips">
          {section.tips.map((tip) => (
            <li key={tip.key} className="teaching-tip">
              <h4>{tip.label}</h4>
              <p>{tip.explanation}</p>
              <p>
                <strong>What to check:</strong> {tip.tip}
              </p>
              {tip.applies_because && (
                <p className="teaching-tip__why">Why you’re seeing this: {tip.applies_because}</p>
              )}
            </li>
          ))}
        </ul>
      </details>
    ))}
  </div>
)
