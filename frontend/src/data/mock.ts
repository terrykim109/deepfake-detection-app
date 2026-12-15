import type { Detection } from '../detection/detector'
import type { ForensicsSummary, ReverseSearchSummary } from '../api/client'

export interface AnalysisResult extends Detection {
  id: string
  /** The name shown in History; the user can rename it. */
  fileName: string
  /** The uploaded file's own name, kept for the record. Renaming never changes it. */
  originalFileName?: string
  timestamp: string
  createdAt: string
  /** Privacy metadata — original image is never stored with history. */
  imageDeleted?: boolean
  imageStoredAt?: string | null
  imageDeletedAt?: string | null
  privacyMessage?: string
  /** Persisted scalar summaries (safe for localStorage/history; no EXIF/heatmaps). */
  reverseSearchSummary?: ReverseSearchSummary | null
  forensicsSummary?: ForensicsSummary | null
}
