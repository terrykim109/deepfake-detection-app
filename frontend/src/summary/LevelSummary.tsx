import { exportSummaryPdf } from './exportSummaryPdf'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { forensicsApi, type ForensicsResult } from '../api/client'
import type { AnalysisResult } from '../data/mock'
import {
  C2PA_DEFINITION,
  EDGES_DEFINITION,
  ELA_DEFINITION,
  NOISE_DEFINITION,
} from '../content/glossary'
import { streamLevelSummary, type SummaryLevel } from './summaryApi'
import './levelSummary.css'

interface Props {
  result: AnalysisResult
  previewUrl: string | null
}

interface CachedSummary {
  summary: string
  truncated: boolean
  simulated: boolean
  notices: string[]
}

interface GlossaryEntry {
  term: string
  aliases: string[]
  definition: string
}

const GLOSSARY: GlossaryEntry[] = [
  {
    term: 'Error Level Analysis',
    aliases: ['Error Level Analysis (ELA)', 'Error Level Analysis', 'ELA'],
    definition: ELA_DEFINITION,
  },
  // The summary names the noise and edge checks in several ways, so each entry
  // lists the wordings the model uses.
  {
    term: 'Noise analysis (Laplacian variance)',
    aliases: [
      'Laplacian variance',
      'noise analysis',
      'noise check',
      'pixel noise check',
    ],
    definition: NOISE_DEFINITION,
  },
  {
    term: 'Edge analysis',
    aliases: ['edge analysis', 'edge check', 'edge strength', 'detail check'],
    definition: EDGES_DEFINITION,
  },
  {
    term: 'C2PA',
    aliases: ['C2PA'],
    definition: C2PA_DEFINITION,
  },
  {
    term: 'Baseline',
    aliases: ['comparison baseline', 'reference baseline', 'baseline', 'baselines'],
    definition: 'A trusted comparison value used to interpret a measurement. Without one, a number has limited meaning by itself.',
  },
  {
    term: 'Outlier blocks',
    aliases: ['outlier blocks', 'outlier block'],
    definition: 'Small image sections whose measured values differ from the average under a chosen rule. They are not automatically edited areas.',
  },
]

const aliasToEntry = new Map(
  GLOSSARY.flatMap((entry) => entry.aliases.map((alias) => [alias.toLowerCase(), entry] as const)),
)
const glossaryPattern = GLOSSARY
  .flatMap((entry) => entry.aliases)
  .sort((left, right) => right.length - left.length)
  .map((alias) => {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const start = /^\w/.test(alias) ? '\\b' : ''
    const end = /\w$/.test(alias) ? '\\b' : ''
    return `${start}${escaped}${end}`
  })
  .join('|')
const glossaryMatcher = new RegExp(`(${glossaryPattern})`, 'gi')

const SUMMARY_HEADINGS = /(?:^|\s+)(OVERALL RESULT|VISUAL CLUES|FILE FINDINGS|WHY THIS SCORE|WHAT TO CHECK NEXT|FINDINGS|CONFIDENCE SCORE|REASONS FOR RESULT|FORENSICS OVERVIEW|BOTTOM LINE|AI DETECTION|SUPPORTING OR CONFLICTING EVIDENCE|FORENSICS FINDINGS|OVERALL INTERPRETATION|DETAILED FORENSIC INTERPRETATION|CROSS-METHOD ANALYSIS|TECHNICAL LIMITATIONS|FINAL SUMMARY):[ \t]*/g

function summarySections(summary: string, level: SummaryLevel) {
  const [intro, ...parts] = summary.split(SUMMARY_HEADINGS)
  const sections = intro.trim() ? [{ heading: '', body: intro.trim() }] : []
  for (let index = 0; index < parts.length; index += 2) {
    let heading = parts[index]
    if (level === 'beginner' && heading === 'OVERALL RESULT') heading = 'IMAGE CHECK RESULT'
    if (level === 'technical' && heading === 'FINAL SUMMARY') heading = 'FINAL ASSESSMENT'
    sections.push({ heading, body: parts[index + 1].trim() })
  }
  if (level === 'intermediate' && sections.some(({ heading, body }) => heading === 'OVERALL INTERPRETATION' && body)) {
    return sections.filter(({ heading }) => heading !== 'SUPPORTING OR CONFLICTING EVIDENCE')
  }
  return sections
}

function SummaryWithGlossary({ summary, level }: { summary: string; level: SummaryLevel }) {
  const [openId, setOpenId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setOpenId(null)
  }, [summary, level])

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.closest('[data-glossary-trigger], [data-glossary-popover]')) setOpenId(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenId(null)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [])

  const renderGlossaryText = (text: string, paragraphIndex: number) => {
    if (level === 'beginner') return text
    const nodes: Array<string | JSX.Element> = []
    let cursor = 0
    for (const match of text.matchAll(glossaryMatcher)) {
      const matched = match[0]
      const start = match.index ?? 0
      if (start > cursor) nodes.push(text.slice(cursor, start))
      const entry = aliasToEntry.get(matched.toLowerCase())
      if (!entry) {
        nodes.push(matched)
      } else {
        const id = `glossary-${paragraphIndex}-${start}`
        const definitionId = `${id}-definition`
        const isOpen = openId === id
        nodes.push(
          <span className="level-summary__glossary" key={id}>
            <button
              type="button"
              className="level-summary__glossary-trigger"
              data-glossary-trigger
              aria-expanded={isOpen}
              aria-describedby={isOpen ? definitionId : undefined}
              onClick={() => setOpenId(isOpen ? null : id)}
            >
              {matched}
            </button>
            {isOpen && (
              <span
                className="level-summary__glossary-popover"
                id={definitionId}
                role="dialog"
                aria-label={`${entry.term} definition`}
                data-glossary-popover
              >
                <strong>{entry.term}</strong>
                <span>{entry.definition}</span>
                <Link className="level-summary__glossary-link" to="/learn">
                  Explore on the Learn page
                </Link>
              </span>
            )}
          </span>,
        )
      }
      cursor = start + matched.length
    }
    if (cursor < text.length) nodes.push(text.slice(cursor))
    return nodes
  }

  return (
    <div ref={rootRef}>
      {summarySections(summary, level).map(({ heading, body }, index) => (
        <div className="level-summary__section" key={index}>
          {heading && <h3>{heading}</h3>}
          {body && <p>{renderGlossaryText(body, index)}</p>}
        </div>
      ))}
    </div>
  )
}

const UPLOAD_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/**
 * The name to upload the image under for forensics: its original file name,
 * which already passed the upload check. The display name can't be used: a
 * custom or "(n)"-numbered name like "photo.jpeg (2)" has no image extension
 * and the check would reject it. Older results without an original name fall
 * back to a name based on the image's type.
 */
function uploadNameFor(originalFileName: string | undefined, mimeType: string): string {
  if (originalFileName && /\.(?:jpe?g|png|webp)$/i.test(originalFileName.trim())) {
    return originalFileName.trim()
  }
  return `upload.${UPLOAD_EXTENSIONS[mimeType.toLowerCase()] ?? 'jpg'}`
}

const FORENSICS_UNAVAILABLE ='Forensic checks were unavailable, so this summary uses the detector result only.'
const PREVIEW_UNAVAILABLE = 'The image preview is unavailable, so this summary uses the detector result only.'
const SUMMARY_TRUNCATED = 'This summary was cut short. You can regenerate it for a complete version.'

export function LevelSummary({ result, previewUrl }: Props) {
  const [level, setLevel] = useState<SummaryLevel>('beginner')
  const [summary, setSummary] = useState('')
  const [error, setError] = useState('')
  const [notices, setNotices] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [takingLonger, setTakingLonger] = useState(false)
  const progressMessage = takingLonger
    ? 'Still writing your summary. This is taking a little longer than usual.'
    : 'Writing summary…'
  const [simulated, setSimulated] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')
  const controllerRef = useRef<AbortController | null>(null)
  // Reuse the forensics already loaded for the Results panel (same run that
  // produced result.forensics) instead of re-uploading the preview; only
  // fall back to a fresh /forensics/run when that data is absent.
  const forensicsRef = useRef<ForensicsResult | null>(result.forensics ?? null)
  const forensicsCheckedRef = useRef(false)
  const forensicsNoticeRef = useRef('')
  const summariesRef = useRef(new Map<SummaryLevel, CachedSummary>())
  const [cachedLevels, setCachedLevels] = useState<Set<SummaryLevel>>(() => new Set())
  const cached = cachedLevels.has(level)

  useEffect(() => () => controllerRef.current?.abort(), [])

  useEffect(() => {
    if (!busy) return
    const timer = window.setTimeout(() => setTakingLonger(true), 8000)
    return () => window.clearTimeout(timer)
  }, [busy])

  useEffect(() => {
    setCopyStatus('idle')
  }, [summary, level])

  const copySummary = async () => {
    if (!summary) return
    try {
      await navigator.clipboard.writeText(summarySections(summary, level)
        .map(({ heading, body }) => heading ? `${heading}:\n${body}` : body)
        .join('\n\n'))
      setCopyStatus('copied')
      window.setTimeout(() => setCopyStatus('idle'), 2000)
    } catch {
      setCopyStatus('error')
    }
  }

  const generate = async () => {
    if (busy) return
    const previous = summariesRef.current.get(level)
    const controller = new AbortController()
    controllerRef.current = controller
    setTakingLonger(false)
    setBusy(true)
    setError('')
    setNotices([])
    setSummary('')
    setSimulated(false)
    let simulatedForRequest = false

    try {
      if (!forensicsCheckedRef.current && previewUrl && !forensicsRef.current) {
        forensicsCheckedRef.current = true
        try {
          const blob = await fetch(previewUrl, { signal: controller.signal }).then((response) => response.blob())
          const file = new File([blob], uploadNameFor(result.originalFileName, blob.type), { type: blob.type })
          const response = await forensicsApi.run(file, controller.signal)
          if (response.data?.ok) {
            forensicsRef.current = response.data.forensics
          } else {
            forensicsNoticeRef.current = FORENSICS_UNAVAILABLE
            // Don't cache the failure: let a later generate retry the run.
            forensicsCheckedRef.current = false
          }
        } catch {
          if (controller.signal.aborted) return
          forensicsNoticeRef.current = FORENSICS_UNAVAILABLE
          forensicsCheckedRef.current = false
        }
      } else if (!previewUrl && !forensicsCheckedRef.current) {
        forensicsCheckedRef.current = true
        forensicsNoticeRef.current = PREVIEW_UNAVAILABLE
      }

      const requestNotices = forensicsNoticeRef.current ? [forensicsNoticeRef.current] : []
      setNotices(requestNotices)

      const completed = await streamLevelSummary(
        result,
        forensicsRef.current,
        level,
        (text) => setSummary((current) => current + text),
        (value) => {
          simulatedForRequest = value
          setSimulated(value)
        },
        controller.signal,
      )
      setSummary(completed.summary)
      const completedNotices = completed.truncated ? [...requestNotices, SUMMARY_TRUNCATED] : requestNotices
      summariesRef.current.set(level, { ...completed, simulated: simulatedForRequest, notices: completedNotices })
      setCachedLevels(new Set(summariesRef.current.keys()))
      if (completed.truncated) {
        setNotices(completedNotices)
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setSummary(previous?.summary ?? '')
        setSimulated(previous?.simulated ?? false)
        if (previous) setNotices(previous.notices)
        setError(cause instanceof Error ? cause.message : 'The summary could not be generated.')
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      setBusy(false)
    }
  }

  return (
    <section className="level-summary" aria-label="Detailed summary">
      <h2>Detailed summary</h2>
      {result.detectionError && (
        <p role="status">Image detection is unavailable right now, so we can’t give a verdict for this image. <Link to="/spot-the-difference">Learn what clues to look for</Link>.</p>
      )}
      <p>Generating a summary uploads your temporary preview to our server for in-memory forensic checks. Only text findings go to the AI summary service.</p>
      <div className="level-summary__controls">
        <label htmlFor="summary-level">Explanation level</label>
        <select id="summary-level" value={level} disabled={busy} onChange={(event) => {
          const next = event.target.value as SummaryLevel
          const saved = summariesRef.current.get(next)
          setLevel(next)
          setSummary(saved?.summary ?? '')
          setSimulated(saved?.simulated ?? false)
          setNotices(saved?.notices ?? [])
          setError('')
        }}>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="technical">Technical</option>
        </select>
        <button type="button" onClick={() => void generate()} disabled={busy}>
          {busy ? 'Generating…' : cached ? 'Regenerate' : 'Generate summary'}
        </button>
      </div>
      {notices.map((notice) => <p key={notice} className="level-summary__notice">{notice}</p>)}
      {simulated && <p className="level-summary__notice">Demo detection is active. Its verdict and score are simulated, so this summary cannot judge whether the image is AI-generated.</p>}
      {error && (
        <p role="alert" className="level-summary__error">
          {error} <Link to="/spot-the-difference">Practice spotting signs of image manipulation</Link>.
        </p>
      )}
      <div className="level-summary__result-bar">
        <p role="status" className="level-summary__status">{busy ? progressMessage : error && summary ? 'Previous summary shown' : summary ? 'Summary ready' : ''}</p>
        {summary && !busy && (
          <div className="level-summary__result-actions">
            <button type="button" className="level-summary__copy" onClick={() => void copySummary()}>
              {copyStatus === 'copied' ? 'Copied' : 'Copy summary'}
            </button>
            <button
              type="button"
              className="level-summary__copy"
              onClick={() => exportSummaryPdf(summarySections(summary, level), result.fileName || 'Image', level)}
            >
              Download PDF
            </button>
          </div>
        )}
      </div>
      {copyStatus === 'error' && (
        <p role="alert" className="level-summary__error">Could not copy the summary. Please select and copy it manually.</p>
      )}
      <div aria-busy={busy} className="level-summary__output">
        <SummaryWithGlossary summary={summary} level={level} />
      </div>
    </section>
  )
}
