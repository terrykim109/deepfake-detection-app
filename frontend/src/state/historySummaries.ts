/* Pure helpers for the persistable reverse-search / forensics summaries.
   Kept free of React/JSX so they can be unit-tested directly.
   These whitelists mirror backend/analysis_tracking.py + backend/forensics:
   scalar fields only — never raw EXIF, GPS, identifiers, or base64 heatmaps. */

import type {
  C2paAiContent,
  C2paStatus,
  ForensicsResult,
  ForensicsSummary,
  ReverseSearchSummary,
} from '../api/client'
import type { OnlineSearchInfo } from '../detection/detector'
import type { AnalysisResult } from '../data/mock'

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function intOrNull(value: unknown): number | null {
  const n = numOrNull(value)
  return n === null ? null : Math.max(0, Math.trunc(n))
}

function strOrNull(value: unknown, limit = 100): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text ? text.slice(0, limit) : null
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : null
}

const C2PA_STATUSES: readonly C2paStatus[] = ['none', 'valid', 'invalid', 'unverified']
const C2PA_AI_CONTENT: readonly C2paAiContent[] = ['generated', 'composite']

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** Validate/whitelist a reverseSearchSummary from any source (API, localStorage). */
export function normalizeReverseSearchSummary(
  value: unknown,
): ReverseSearchSummary | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const status = strOrNull(raw.status) ?? 'error'
  return {
    // Backend stores completed/success as "ok" in summaries; keep others as-is.
    status: status === 'completed' || status === 'success' ? 'ok' : status,
    totalCount: intOrNull(raw.totalCount) ?? 0,
    exactCount: intOrNull(raw.exactCount) ?? 0,
    visualCount: intOrNull(raw.visualCount) ?? 0,
    relatedCount: intOrNull(raw.relatedCount) ?? 0,
  }
}

/** Validate/whitelist a forensicsSummary from any source (API, localStorage). */
export function normalizeForensicsSummary(value: unknown): ForensicsSummary | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const metadata = asRecord(raw.metadata)
  const ela = asRecord(raw.ela)
  const noise = asRecord(raw.noise)
  const edges = asRecord(raw.edges)
  const c2pa = asRecord(raw.c2pa)
  return {
    metadata: {
      available: Boolean(metadata.available),
      format: strOrNull(metadata.format),
      width: intOrNull(metadata.width),
      height: intOrNull(metadata.height),
      mode: strOrNull(metadata.mode),
      fileSize: intOrNull(metadata.fileSize),
      hasExif: Boolean(metadata.hasExif),
      hasGps: Boolean(metadata.hasGps),
    },
    ela: {
      available: Boolean(ela.available),
      applicable: typeof ela.applicable === 'boolean' ? ela.applicable : null,
      meanError: numOrNull(ela.meanError),
      maxError: numOrNull(ela.maxError),
      jpegQuality: intOrNull(ela.jpegQuality),
      outlierBlockCount: intOrNull(ela.outlierBlockCount),
      totalBlockCount: intOrNull(ela.totalBlockCount),
    },
    noise: {
      available: Boolean(noise.available),
      meanBlockVariance: numOrNull(noise.meanBlockVariance),
      stdBlockVariance: numOrNull(noise.stdBlockVariance),
      outlierBlockCount: intOrNull(noise.outlierBlockCount),
      totalBlockCount: intOrNull(noise.totalBlockCount),
    },
    edges: {
      available: Boolean(edges.available),
      meanEdgeDensity: numOrNull(edges.meanEdgeDensity),
      stdEdgeDensity: numOrNull(edges.stdEdgeDensity),
      maxEdgeDensity: numOrNull(edges.maxEdgeDensity),
      outlierBlockCount: intOrNull(edges.outlierBlockCount),
      totalBlockCount: intOrNull(edges.totalBlockCount),
    },
    c2pa: {
      // null = unknown (legacy records persisted before this field existed)
      available: typeof c2pa.available === 'boolean' ? c2pa.available : null,
      found: Boolean(c2pa.found),
      status: oneOf(c2pa.status, C2PA_STATUSES),
      aiContent: oneOf(c2pa.aiContent, C2PA_AI_CONTENT),
      claimGenerator: strOrNull(c2pa.claimGenerator, 200),
    },
  }
}

/** Derive the persistable reverse-search summary from the live session payload. */
export function toReverseSearchSummary(
  info: OnlineSearchInfo | null | undefined,
): ReverseSearchSummary | null {
  if (!info) return null
  return normalizeReverseSearchSummary({
    status: info.status,
    totalCount: info.totalCount,
    exactCount: info.exactCount,
    visualCount: info.visualCount,
    relatedCount: info.relatedCount,
  })
}

/** Derive the persistable forensics summary from the full live payload,
    dropping raw EXIF, GPS, camera/software/date fields, and heatmaps. */
export function toForensicsSummary(
  forensics: ForensicsResult | null | undefined,
  fileSize?: number | null,
): ForensicsSummary | null {
  if (!forensics) return null
  const { metadata, ela, noise, edges, c2pa } = forensics
  const exif = metadata?.exif
  return normalizeForensicsSummary({
    metadata: {
      available: Boolean(metadata?.available),
      format: metadata?.file_info?.format ?? null,
      width: metadata?.file_info?.width ?? null,
      height: metadata?.file_info?.height ?? null,
      mode: metadata?.file_info?.mode ?? null,
      fileSize: fileSize ?? null,
      hasExif: Boolean(exif && typeof exif === 'object' && Object.keys(exif).length > 0),
      hasGps: Boolean(metadata?.has_gps),
    },
    ela: {
      available: Boolean(ela?.available),
      applicable: ela?.applicable ?? null,
      meanError: ela?.mean_error ?? null,
      maxError: ela?.max_error ?? null,
      jpegQuality: ela?.jpeg_quality ?? null,
      outlierBlockCount: ela?.outlier_block_count ?? null,
      totalBlockCount: ela?.total_block_count ?? null,
    },
    noise: {
      available: Boolean(noise?.available),
      meanBlockVariance: noise?.mean_block_variance ?? null,
      stdBlockVariance: noise?.std_block_variance ?? null,
      outlierBlockCount: noise?.outlier_block_count ?? null,
      totalBlockCount: noise?.total_block_count ?? null,
    },
    edges: {
      available: Boolean(edges?.available),
      meanEdgeDensity: edges?.mean_edge_density ?? null,
      stdEdgeDensity: edges?.std_edge_density ?? null,
      maxEdgeDensity: edges?.max_edge_density ?? null,
      outlierBlockCount: edges?.outlier_block_count ?? null,
      totalBlockCount: edges?.total_block_count ?? null,
    },
    c2pa: {
      // check_c2pa() always reports `available`; a _safe() failure reports false.
      available: Boolean(c2pa?.available),
      found: Boolean(c2pa?.found),
      status: c2pa?.status ?? null,
      aiContent: c2pa?.ai_content ?? null,
      // The signer is deliberately not persisted (may identify a person or device).
      claimGenerator: c2pa?.claim_generator ?? null,
    },
  })
}

/** Merge local (localStorage) and Firestore history by id.
    Firestore records are authoritative when ids collide, so an older,
    incomplete local entry never shadows newly persisted summaries.
    Local-only records (e.g. partial failures never stored server-side) survive. */
export function mergeHistoryRecords(
  local: AnalysisResult[],
  firebase: AnalysisResult[],
): AnalysisResult[] {
  const byId = new Map<string, AnalysisResult>()
  local.forEach((row) => byId.set(row.id, row))
  firebase.forEach((row) => byId.set(row.id, row))
  return Array.from(byId.values())
}

export type HistorySortOrder = 'newest' | 'oldest' | 'score-desc' | 'score-asc'

/* Mirror of the unavailable labels in AppState/httpDetector (kept local so
   this module stays dependency-free for unit tests). */
const UNAVAILABLE_RESULT_LABELS = new Set(['result unavailable', 'detection unavailable'])

/** Order history records. Score sorts use the manipulation score itself
    (unavailable / failed runs, whose stored 0 is a placeholder, go last in
    both directions); ties break newest-first. */
export function sortHistoryRecords(
  records: AnalysisResult[],
  order: HistorySortOrder,
): AnalysisResult[] {
  const newestFirst = (a: AnalysisResult, b: AnalysisResult) =>
    Date.parse(b.createdAt) - Date.parse(a.createdAt)
  if (order === 'newest') return [...records].sort(newestFirst)
  if (order === 'oldest') return [...records].sort((a, b) => newestFirst(b, a))
  const scored = (r: AnalysisResult) =>
    !UNAVAILABLE_RESULT_LABELS.has((r.verdictLabel ?? '').trim().toLowerCase())
  return [...records].sort((a, b) => {
    if (scored(a) !== scored(b)) return scored(a) ? -1 : 1
    const byScore =
      order === 'score-desc' ? b.confidence - a.confidence : a.confidence - b.confidence
    return byScore || newestFirst(a, b)
  })
}
