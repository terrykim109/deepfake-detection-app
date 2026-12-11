import type { Detection } from '../detection/detector'
import type { ForensicsSummary, ReverseSearchSummary } from '../api/client'

export interface AnalysisResult extends Detection {
  id: string
  fileName: string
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
