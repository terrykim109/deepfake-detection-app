import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth, type AuthState, type AuthActions } from './useAuth'
import { type AnalysisResult } from '../data/mock'
import { analysisApi, type AnalysisHistoryRecord } from '../api/client'
import {
  createHttpDetector,
  DETECTION_UNAVAILABLE_LABEL,
  isLocalOnlyResultId,
  LOCAL_RESULT_ID_PREFIX,
} from '../detection/httpDetector'
import type { AnalysisStage, Detector, Verdict } from '../detection/detector'
import { ANALYSIS_STAGE_LABELS } from '../detection/detector'
import { validateUploadSelection } from '../upload/validateUpload'
import { historyNameError, uniqueHistoryName } from './historyNames'

export type SortOrder = 'newest' | 'oldest' | 'manipulated' | 'authentic'

/* Result orders: verdict first, then the manipulation score in the same
   direction, then newest. A failed run has no verdict, so it goes last. */
const VERDICT_RANK: Record<Verdict, number> = { fake: 0, warn: 1, real: 2 }
import { createHttpDetector, DETECTION_UNAVAILABLE_LABEL } from '../detection/httpDetector'
import type { AnalysisStage, Detector } from '../detection/detector'
import { ANALYSIS_STAGE_LABELS } from '../detection/detector'
import { validateUploadSelection } from '../upload/validateUpload'
import {
  mergeHistoryRecords,
  normalizeForensicsSummary,
  normalizeReverseSearchSummary,
  sortHistoryRecords,
  toForensicsSummary,
  toReverseSearchSummary,
  type HistorySortOrder,
} from './historySummaries'

export type SortOrder = HistorySortOrder
const UNAVAILABLE_RESULT_LABELS = new Set([
  'result unavailable',
  DETECTION_UNAVAILABLE_LABEL.toLowerCase(),
])

const HISTORY_STORAGE_PREFIX = 'dfd.history.'

function historyKey(userId: string) {
  return `${HISTORY_STORAGE_PREFIX}${userId}`
}

function loadHistory(userId: string | null | undefined): AnalysisResult[] {
  if (!userId) return []
  try {
    const raw = localStorage.getItem(historyKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row) =>
        row &&
        typeof row === 'object' &&
        typeof row.id === 'string' &&
        typeof row.fileName === 'string',
    ) as AnalysisResult[]
  } catch {
    return []
  }
}

function persistHistory(userId: string | null | undefined, rows: AnalysisResult[]) {
  if (!userId) return
  try {
    localStorage.setItem(historyKey(userId), JSON.stringify(rows))
  } catch {
    /* ignore quota / private mode */
  }
}

/** Edits History rows; returns the same array when there is nothing to change. */
type HistoryChange = (rows: AnalysisResult[]) => AnalysisResult[]

/* Re-reads storage right before writing, so this tab's change is applied on top
   of whatever other tabs saved instead of overwriting it with an older list. */
function updateStoredHistory(userId: string | null | undefined, change: HistoryChange) {
  const rows = loadHistory(userId)
  const next = change(rows)
  if (next !== rows) persistHistory(userId, next)
}

type AppStateValue = AuthState & AuthActions & {
  history: AnalysisResult[]
  historyLoading: boolean
  historyLoadError: string | null
  sortOrder: SortOrder
  setSortOrder: (order: SortOrder) => void
  sortedHistory: AnalysisResult[]
  deleteResult: (id: string) => Promise<void>
  currentResult: AnalysisResult | null
  previewUrl: string | null
  analyzing: boolean
  analysisStage: AnalysisStage
  analysisStageLabel: string
  runAnalysis: (file: File, preview: string | null, signal?: AbortSignal) => Promise<void>
  /** Rename a result already in History. Resolves to the name actually stored,
      which gets a "(n)" suffix when another history entry already uses it. */
  renameResult: (id: string, name: string) => Promise<string>
  clearAnalysis: () => void
}

const AppStateContext = createContext<AppStateValue | null>(null)

function formatTimestamp(d = new Date()): string {
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function fromFirebaseHistory(record: AnalysisHistoryRecord): AnalysisResult {
  const parsedDate = record.createdAt ? new Date(record.createdAt) : null
  const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null
  return {
    id: record.id,
    fileName: record.fileName ?? 'Image name unavailable',
    timestamp: validDate ? formatTimestamp(validDate) : 'Date unavailable',
    createdAt: validDate?.toISOString() ?? '1970-01-01T00:00:00.000Z',
    verdict: record.verdict ?? 'warn',
    verdictLabel: record.verdictLabel ?? 'Result unavailable',
    confidence: record.confidence ?? 0,
    summary: record.summary ?? 'Analysis details are unavailable.',
    imageDeleted: true,
    imageStoredAt: null,
    imageDeletedAt: null,
    privacyMessage: 'The original image is not stored in history.',
    // Older Firestore records lack these; normalize handles absence -> null.
    reverseSearchSummary: normalizeReverseSearchSummary(record.reverseSearchSummary),
    forensicsSummary: normalizeForensicsSummary(record.forensicsSummary),
  }
}

function revokePreview(preview: string | null) {
  if (!preview) return
  try {
    URL.revokeObjectURL(preview)
  } catch {
    /* ignore */
  }
}

function toHistorySafe(result: AnalysisResult): AnalysisResult {
  const {
    id,
    fileName,
    timestamp,
    createdAt,
    verdict,
    verdictLabel,
    confidence,
    summary,
    imageDeleted,
    imageStoredAt,
    imageDeletedAt,
    privacyMessage,
    reverseSearchSummary,
    forensicsSummary,
  } = result
  return {
    id,
    fileName,
    timestamp,
    createdAt,
    verdict,
    verdictLabel,
    confidence,
    summary,
    imageDeleted: imageDeleted ?? true,
    imageStoredAt: imageStoredAt ?? null,
    imageDeletedAt: imageDeletedAt ?? null,
    privacyMessage,
    // Safe scalar summaries only — raw EXIF/heatmaps are never persisted here.
    reverseSearchSummary: normalizeReverseSearchSummary(reverseSearchSummary),
    forensicsSummary: normalizeForensicsSummary(forensicsSummary),
  }
}

/** False for a failed or incomplete run, whose stored score is a placeholder 0. */
export function hasManipulationScore(verdictLabel: string | null | undefined): boolean {
  return !UNAVAILABLE_RESULT_LABELS.has((verdictLabel ?? '').trim().toLowerCase())
}

export function isFlaggedAsManipulated(result: AnalysisResult): boolean {
  return (
    (result.verdict === 'fake' || result.verdict === 'warn') &&
    !UNAVAILABLE_RESULT_LABELS.has(result.verdictLabel.trim().toLowerCase())
  )
}

export const AppStateProvider: React.FC<{
  children: React.ReactNode
  detector?: Detector
}> = ({ children, detector }) => {
  const authState = useAuth()
  const userIdRef = useRef<string | null>(null)
  userIdRef.current = authState.user?.user_id ?? null

  const activeDetector = useMemo(
    () => detector ?? createHttpDetector(() => userIdRef.current),
    [detector],
  )

  const userId = authState.user?.user_id ?? null
  const [history, setHistory] = useState<AnalysisResult[]>(() => loadHistory(userId))
  const [firebaseHistory, setFirebaseHistory] = useState<AnalysisResult[]>([])
  const [historyLoading, setHistoryLoading] = useState(Boolean(userId))
  const [historyLoadError, setHistoryLoadError] = useState<string | null>(null)
  const [sortOrder, setSortOrder] = useState<SortOrder>('newest')
  const [currentResult, setCurrentResult] = useState<AnalysisResult | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisStage, setAnalysisStage] = useState<AnalysisStage>('idle')
  const analyzingRef = useRef(false)
  const previewUrlRef = useRef<string | null>(null)

  /* Renames and deletes confirmed since the current history load began. The
     server may have read its list before them, so its reply can be out of date. */
  const editsSinceLoad = useRef({ renamed: new Map<string, string>(), deleted: new Set<string>() })

  const changeHistory = useCallback((change: HistoryChange) => {
    setHistory(change)
    updateStoredHistory(userIdRef.current, change)
  }, [])

  // Keep the browser cache available while loading the complete account history.
  useEffect(() => {
    editsSinceLoad.current = { renamed: new Map(), deleted: new Set() }
    setHistory(loadHistory(userId))
    setFirebaseHistory([])
    setHistoryLoadError(null)

    if (authState.loading) {
      setHistoryLoading(Boolean(userId))
      return
    }
    if (!userId) {
      setHistoryLoading(false)
      return
    }

    let cancelled = false
    setHistoryLoading(true)
    analysisApi.history().then((response) => {
      if (cancelled) return
      if (response.error) {
        setHistoryLoadError(response.error)
      } else if (response.data) {
        const { renamed, deleted } = editsSinceLoad.current
        setFirebaseHistory(
          response.data
            .map(fromFirebaseHistory)
            .filter((r) => !deleted.has(r.id))
            .map((r) => ({ ...r, fileName: renamed.get(r.id) ?? r.fileName })),
        )
      } else {
        setHistoryLoadError('Could not load your history. Please try again.')
      }
      setHistoryLoading(false)
    })

    // Drop cached copies of results deleted on another device. Only ids the
    // server reports as deleted: a row merely missing from its history may be a
    // failed run, or predate result ids, and exist nowhere but here.
    analysisApi.deletedHistoryIds().then((response) => {
      if (cancelled || !response.data?.ids?.length) return
      const deleted = new Set(response.data.ids)
      changeHistory((rows) =>
        rows.some((r) => deleted.has(r.id)) ? rows.filter((r) => !deleted.has(r.id)) : rows,
      )
    })

    return () => {
      cancelled = true
    }
  }, [userId, authState.loading, changeHistory])

  const allHistory = useMemo(() => {
    // Server rows go in last so they win: a result may have been renamed on
    // another device since this browser cached it.
    const recordsById = new Map<string, AnalysisResult>()
    history.forEach((row) => recordsById.set(row.id, row))
    firebaseHistory.forEach((row) => recordsById.set(row.id, row))
    return Array.from(recordsById.values())
  }, [firebaseHistory, history])

  const sortedHistory = useMemo(() => {
    const newestFirst = (a: AnalysisResult, b: AnalysisResult) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
    if (sortOrder === 'newest') return [...allHistory].sort(newestFirst)
    if (sortOrder === 'oldest') return [...allHistory].sort((a, b) => newestFirst(b, a))

    const dir = sortOrder === 'manipulated' ? 1 : -1
    const rank = (r: AnalysisResult) =>
      r.verdictLabel === DETECTION_UNAVAILABLE_LABEL ? 3 : sortOrder === 'manipulated' ? VERDICT_RANK[r.verdict] : 2 - VERDICT_RANK[r.verdict]
    return [...allHistory].sort(
      (a, b) => rank(a) - rank(b) || dir * (b.confidence - a.confidence) || newestFirst(a, b),
    )
  }, [allHistory, sortOrder])

  const clearAnalysis = useCallback(() => {
    revokePreview(previewUrlRef.current)
    previewUrlRef.current = null
    setCurrentResult(null)
    setPreviewUrl(null)
    setAnalysisStage('idle')
  }, [])

  const allHistoryRef = useRef(allHistory)
  allHistoryRef.current = allHistory

  const renameResult = useCallback(async (id: string, name: string) => {
    const problem = historyNameError(name)
    if (problem) throw new Error(problem)

    let finalName: string
    if (isLocalOnlyResultId(id)) {
      // No server record to rename: de-duplicate against this browser's history.
      finalName = uniqueHistoryName(
        name,
        allHistoryRef.current.filter((r) => r.id !== id).map((r) => r.fileName),
      )
    } else {
      const response = await analysisApi.renameHistoryItem(id, name.trim())
      if (response.error || !response.data) {
        throw new Error(response.error || 'Could not save this name. Please try again.')
      }
      finalName = response.data.fileName
    }

    const rename = (rows: AnalysisResult[]) =>
      rows.map((r) => (r.id === id ? { ...r, fileName: finalName } : r))
    editsSinceLoad.current.renamed.set(id, finalName)
    setFirebaseHistory(rename)
    changeHistory(rename)
    setCurrentResult((current) => (current?.id === id ? { ...current, fileName: finalName } : current))
    return finalName
  }, [changeHistory])

  const deleteResult = useCallback(async (id: string) => {
    const response = await analysisApi.hideHistoryItem(id)
    if (response.error) throw new Error(response.error)

    const remove: HistoryChange = (rows) => rows.filter((r) => r.id !== id)
    editsSinceLoad.current.deleted.add(id)
    setFirebaseHistory(remove)
    changeHistory(remove)
  }, [changeHistory])

  const runAnalysis = useCallback(
    async (file: File, preview: string | null, signal?: AbortSignal) => {
      if (!authState.user?.user_id) {
        throw new Error('Please log in before uploading an image for analysis.')
      }
      if (analyzingRef.current || authState.loading) {
        throw new Error(
          'You already have an analysis in progress. Please wait for it to finish before uploading another image.',
        )
      }

      const local = await validateUploadSelection([file])
      if (!local.ok) throw new Error(local.message)

      analyzingRef.current = true
      setAnalyzing(true)
      setAnalysisStage('validating')

      try {
        const detection = await activeDetector.analyze(file, signal, setAnalysisStage)
        if (signal?.aborted) throw new DOMException('Analysis aborted', 'AbortError')

        // Keep a session-only local preview for Results zoom; server still deletes the file.
        if (previewUrlRef.current && previewUrlRef.current !== preview) {
          revokePreview(previewUrlRef.current)
        }
        previewUrlRef.current = preview
        setPreviewUrl(preview)

        const now = new Date()
        const result: AnalysisResult = {
          verdict: detection.verdict,
          verdictLabel: detection.verdictLabel,
          confidence: detection.confidence,
          summary: detection.summary,
          id: detection.id || `${LOCAL_RESULT_ID_PREFIX}${now.getTime()}`,
          // The server names results it keeps; a run it has no record of is
          // named here, against this browser's history, by the same rule.
          fileName:
            detection.fileName ||
            uniqueHistoryName(file.name, allHistoryRef.current.map((r) => r.fileName)),
          timestamp: formatTimestamp(now),
          createdAt: detection.createdAt || now.toISOString(),
          imageDeleted: detection.imageDeleted ?? true,
          imageStoredAt: detection.imageStoredAt ?? null,
          imageDeletedAt: detection.imageDeletedAt ?? null,
          privacyMessage:
            detection.privacyMessage ||
            'Your original image has been deleted from our servers. Only this analysis result was kept.',
          // Session-only region cues for zoom explanations — omitted from History.
          findings: detection.findings ?? [],
          // Session-only reverse image search — omitted from History.
          onlineSearch: detection.onlineSearch ?? null,
          detectionError: detection.detectionError ?? null,
          // Session-only forensics (heavy base64 heatmaps) — omitted from History.
          forensics: detection.forensics ?? null,
          // Persisted scalar summaries (whitelisted; safe for localStorage).
          reverseSearchSummary: toReverseSearchSummary(detection.onlineSearch),
          forensicsSummary: toForensicsSummary(detection.forensics, file.size),
        }
        setCurrentResult(result)
        // Every completed analysis is real history (metadata only — no image).
        const safe = toHistorySafe(result)
        changeHistory((rows) => (rows.some((r) => r.id === safe.id) ? rows : [safe, ...rows]))
        setAnalysisStage('completed')
      } catch (err) {
        setAnalysisStage('failed')
        revokePreview(preview)
        if (previewUrlRef.current === preview) previewUrlRef.current = null
        setPreviewUrl(null)

        const aborted =
          (err instanceof DOMException && err.name === 'AbortError') || Boolean(signal?.aborted)
        if (aborted) throw err

        const message =
          err instanceof Error
            ? err.message
            : 'Analysis could not be completed. Please try uploading again.'
        throw new Error(message)
      } finally {
        analyzingRef.current = false
        setAnalyzing(false)
      }
    },
    [authState.user, authState.loading, activeDetector, changeHistory],
  )

  return (
    <AppStateContext.Provider
      value={{
        ...authState,
        history: allHistory,
        historyLoading,
        historyLoadError,
        sortOrder,
        setSortOrder,
        sortedHistory,
        deleteResult,
        currentResult,
        previewUrl,
        analyzing,
        analysisStage,
        analysisStageLabel: ANALYSIS_STAGE_LABELS[analysisStage],
        runAnalysis,
        renameResult,
        clearAnalysis,
      }}
    >
      {children}
    </AppStateContext.Provider>
  )
}

export const useAppState = (): AppStateValue => {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useAppState must be used inside AppStateProvider')
  return ctx
}
