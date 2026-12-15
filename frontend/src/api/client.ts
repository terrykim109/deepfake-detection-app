import type {
  AboutContent,
  AdminContentResponse,
  LandingContent,
  PublishedContentResponse,
} from '../content/types'
import type { Teaching, TipLibrary } from '../teaching/cues'

export type {
  AboutContent,
  LandingContent,
  AdminContentResponse,
  PublishedContentResponse,
}

// Local: hit FastAPI on :8000.
// Production (Vercel): use same-origin "" so /api/* is rewritten to the backend
// service in vercel.json. Do NOT default production to localhost — the user's
// browser cannot reach your machine.
const API_BASE =
  import.meta.env.VITE_API_BASE ??
  (import.meta.env.DEV ? 'http://localhost:8000' : '')

interface ApiResponse<T> {
  data?: T
  error?: string
}

let tokenGetter: () => string | null = () => null

export function setTokenGetter(fn: () => string | null) {
  tokenGetter = fn
}

export function getToken() {
  return tokenGetter()
}

function authHeaders(base?: HeadersInit, explicitToken?: string | null): Headers {
  const headers = new Headers(base)
  const token = explicitToken ?? tokenGetter()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return headers
}

function errorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const response = data as Record<string, unknown>
    for (const key of ['detection_error', 'diagnostic_error', 'diagnosticError', 'detail']) {
      const value = response[key]
      if (typeof value === 'string' && value.trim()) return value
    }
  }
  if (data && typeof data === 'object' && 'detail' in data) {
    const detail = (data as { detail: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      return detail
        .map((item) =>
          item && typeof item === 'object' && 'msg' in item
            ? String((item as { msg: unknown }).msg)
            : JSON.stringify(item),
        )
        .join('; ')
    }
  }
  return `Error ${status}`
}

async function request<T>(
  path: string,
  init?: RequestInit,
  explicitToken?: string | null,
): Promise<ApiResponse<T>> {
  try {
    const headers = authHeaders(init?.headers, explicitToken)
    if (!headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { error: errorMessage(data, res.status) }
    return { data }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error'
    if (/failed to fetch|networkerror|load failed/i.test(message)) {
      const target = API_BASE || window.location.origin
      return {
        error:
          'Cannot reach the API at ' +
          target +
          '. If this is production, ensure the Vercel backend service is deployed and /api rewrites are active.',
      }
    }
    return { error: message }
  }
}

async function get<T>(path: string, explicitToken?: string | null): Promise<ApiResponse<T>> {
  return request<T>(path, undefined, explicitToken)
}

async function post<T>(
  path: string,
  body: unknown,
  explicitToken?: string | null,
): Promise<ApiResponse<T>> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(body) }, explicitToken)
}

async function put<T>(
  path: string,
  body: unknown,
  explicitToken?: string | null,
): Promise<ApiResponse<T>> {
  return request<T>(path, { method: 'PUT', body: JSON.stringify(body) }, explicitToken)
}

export interface UserResponse {
  id: string
  user_id: string
  email: string
  display_name: string | null
  username?: string
  first_name?: string
  last_name?: string
  phone?: string
  auth_provider: string
  created_at: string
  /** False when the user opted out of having analyses saved to history. */
  save_history?: boolean
}

export interface TokenResponse {
  access_token: string
  token_type: string
  user: UserResponse
}

export interface SessionConfig {
  timeout_minutes: number
}

export interface AnalysisUsage {
  user_id: string
  active: boolean
  request_timestamps: string[]
  count_24h: number
  max_24h: number
  remaining_24h: number
}

export interface DashboardStats {
  totalAnalyzed: number
  flaggedManipulated: number
  noStrongIndicators: number
  unclassifiedCompleted: number
}

export interface ReverseSearchSummary {
  status: string
  totalCount: number
  exactCount: number
  visualCount: number
  relatedCount: number
}

export interface ForensicsMetadataSummary {
  available: boolean
  format: string | null
  width: number | null
  height: number | null
  mode: string | null
  fileSize: number | null
  hasExif: boolean
  hasGps: boolean
}

export interface ForensicsElaSummary {
  available: boolean
  /** false for non-JPEG files; null for records saved before this was recorded. */
  applicable: boolean | null
  meanError: number | null
  maxError: number | null
  jpegQuality: number | null
  outlierBlockCount: number | null
  totalBlockCount: number | null
}

export interface ForensicsNoiseSummary {
  available: boolean
  meanBlockVariance: number | null
  stdBlockVariance: number | null
  outlierBlockCount: number | null
  totalBlockCount: number | null
}

export interface ForensicsEdgesSummary {
  available: boolean
  meanEdgeDensity: number | null
  stdEdgeDensity: number | null
  maxEdgeDensity: number | null
  outlierBlockCount: number | null
  totalBlockCount: number | null
}

/** none: no credentials; valid: intact; invalid: file changed after signing;
    unverified: a C2PA-like signature that could not be checked. */
export type C2paStatus = 'none' | 'valid' | 'invalid' | 'unverified'

/** What the credentials declare about AI: the whole image, or parts of it. */
export type C2paAiContent = 'generated' | 'composite'

export interface ForensicsC2paSummary {
  /** null for records persisted before this field existed (unknown). */
  available: boolean | null
  found: boolean
  /** null for older records, whose `found` came from an unverified byte search. */
  status: C2paStatus | null
  aiContent: C2paAiContent | null
  claimGenerator: string | null
}

/** Persistable scalar-only forensics subset (no EXIF/GPS/identifiers/heatmaps). */
export interface ForensicsSummary {
  metadata: ForensicsMetadataSummary
  ela: ForensicsElaSummary
  noise: ForensicsNoiseSummary
  edges: ForensicsEdgesSummary
  c2pa: ForensicsC2paSummary
}

export interface DashboardRecentAnalysis {
  id: string
  requestId: string | null
  resultId: string | null
  fileName: string | null
  /** The uploaded file's own name; missing on records saved before it was kept. */
  originalFileName?: string | null
  verdict: 'real' | 'warn' | 'fake' | null
  verdictLabel: string | null
  confidence: number | null
  summary: string | null
  createdAt: string | null
  reverseSearchSummary?: ReverseSearchSummary | null
  forensicsSummary?: ForensicsSummary | null
}

export interface AnalysisDashboardResponse {
  stats: DashboardStats
  recentAnalyses: DashboardRecentAnalysis[]
}

export type AnalysisHistoryRecord = DashboardRecentAnalysis

export interface TempImageInfo {
  image_id: string
  filename?: string
  size?: number
  stored_at?: string | null
  delete_by?: string
  deleted_at?: string | null
  delete_reason?: string
  lifetime_seconds?: number | null
  deleted?: boolean
  max_retention_seconds?: number
}

export interface AnalysisPrivacy {
  temporary_only?: boolean
  image_deleted?: boolean
  message: string
  stored_at?: string | null
  deleted_at?: string | null
  lifetime_seconds?: number | null
  max_retention_seconds?: number
}

export interface AnalysisStartResponse {
  ok: boolean
  usage: AnalysisUsage
  image: TempImageInfo
  privacy: AnalysisPrivacy
}

export interface AnalysisFinishResponse {
  ok: boolean
  outcome: 'success' | 'failure' | 'cancelled'
  usage: AnalysisUsage
  image: TempImageInfo
  privacy: AnalysisPrivacy
}

export interface AnalysisFindingPayload {
  id: string
  label: string
  explanation: string
  x: number
  y: number
  w: number
  h: number
}

export type OnlineMatchType = 'exact' | 'visual' | 'related'

export interface OnlineSearchResultItem {
  title: string
  link: string
  source: string
  thumbnail: string | null
  match_type: OnlineMatchType
  position: number | null
}

export interface OnlineSearchPayload {
  status: 'ok' | 'empty' | 'error'
  total_count: number
  exact_count: number
  visual_count: number
  related_count: number
  results: OnlineSearchResultItem[]
  error: string | null
  disclaimer: string
}

export interface AnalysisRunResultPayload {
  id: string
  verdict: string
  verdict_label: string
  confidence: number
  summary: string
  /** The name this result is saved under in history — already de-duplicated. */
  file_name: string
  original_file_name?: string
  created_at: string
  provider?: string
  findings?: AnalysisFindingPayload[]
}

export interface AnalysisRunResponse {
  ok: boolean
  status: string
  result?: AnalysisRunResultPayload | null
  detection_error?: string | null
  online_search?: OnlineSearchPayload
  forensics?: ForensicsResult | null
  teaching?: Teaching
  image?: TempImageInfo
  privacy?: AnalysisPrivacy
  usage?: AnalysisUsage
  provider?: string
}

export type AdminInterval = 'daily' | 'weekly' | 'monthly'

export interface AdminUsageBucket {
  period: string
  totalAnalyses: number
  successfulAnalyses: number
  failedAnalyses: number
}

export interface AdminUsageResponse {
  interval: AdminInterval
  totals: Omit<AdminUsageBucket, 'period'>
  buckets: AdminUsageBucket[]
}

export interface AdminAnalysis {
  requestId: string
  userId: string
  status: string
  createdAt: string | null
  completedAt: string | null
  confidence: number | null
  error: string | null
  startedAt: string | null
  provider: string | null
  reverseSearchStatus: string | null
  forensicsStatus: string | null
  diagnosticError: string | null
}

export interface AdminAnalysesResponse {
  analyses: AdminAnalysis[]
}

export interface AdminAnalysisDetail extends AdminAnalysis {
  email: string
}

export interface AdminUser {
  userId: string
  email: string
  displayName: string | null
  createdAt: string | null
  lastLogin: string | null
  isVerified: boolean
  role: 'admin' | 'user'
  status: 'active' | 'disabled'
}

export interface AdminUsersResponse {
  totalUsers: number
  verifiedUsers: number
  unverifiedUsers: number
  users: AdminUser[]
}

export const adminApi = {
  usage: (interval: AdminInterval) =>
    get<AdminUsageResponse>(`/api/admin/usage?interval=${interval}`),
  analyses: () => get<AdminAnalysesResponse>('/api/admin/analyses'),
  analysisDetail: (requestId: string) =>
    get<AdminAnalysisDetail>(`/api/admin/analyses/${encodeURIComponent(requestId)}`),
  users: () => get<AdminUsersResponse>('/api/admin/users'),
  setUserAdmin: (userId: string, admin: boolean) =>
    put<AdminUser>(`/api/admin/users/${encodeURIComponent(userId)}/admin`, { admin }),
}

export const contentApi = {
  publishedLanding: () =>
    get<PublishedContentResponse<LandingContent>>('/api/content/landing'),
  publishedAbout: () =>
    get<PublishedContentResponse<AboutContent>>('/api/content/about'),
  adminLanding: () =>
    get<AdminContentResponse<LandingContent>>('/api/admin/content/landing'),
  adminAbout: () =>
    get<AdminContentResponse<AboutContent>>('/api/admin/content/about'),
  saveLandingDraft: (content: LandingContent) =>
    put<AdminContentResponse<LandingContent>>('/api/admin/content/landing/draft', { content }),
  saveAboutDraft: (content: AboutContent) =>
    put<AdminContentResponse<AboutContent>>('/api/admin/content/about/draft', { content }),
  publishLanding: () =>
    post<AdminContentResponse<LandingContent>>('/api/admin/content/landing/publish', {}),
  publishAbout: () =>
    post<AdminContentResponse<AboutContent>>('/api/admin/content/about/publish', {}),
}

async function postForm<T>(path: string, form: FormData, signal?: AbortSignal): Promise<ApiResponse<T>> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      body: form,
      signal,
      headers: authHeaders(),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) return { error: errorMessage(data, res.status) }
    return { data }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    return { error: err instanceof Error ? err.message : 'Network error' }
  }
}

export const authApi = {
  signup: (email: string, password: string, displayName?: string) =>
    post<TokenResponse>('/api/auth/signup', { email, password, display_name: displayName }),

  login: (email: string, password: string) =>
    post<TokenResponse>('/api/auth/login', { email, password }),

  logout: (userId?: string) =>
    post('/api/auth/logout', { user_id: userId }),

  me: (token?: string | null) => get<UserResponse>('/api/auth/me', token),

  sessionConfig: () => get<SessionConfig>('/api/auth/session-config'),

  syncUser: (
    user: {
      email: string
      display_name?: string | null
      auth_provider?: string
    },
    token?: string | null,
  ) => post<UserResponse>('/api/users/sync', user, token),

  updateProfile: (
    userId: string,
    profile: { username: string; email?: string; save_history?: boolean },
    token?: string | null,
  ) => put<UserResponse>(`/api/users/${userId}/profile`, profile, token),

  // Public: sign-up runs before the user has a token
  usernameAvailable: (username: string) =>
    get<{ available: boolean; detail: string }>(
      `/api/users/username-available?username=${encodeURIComponent(username)}`,
    ),
}

export const analysisApi = {
  usage: (userId: string) =>
    get<AnalysisUsage>(`/api/analysis/usage?user_id=${encodeURIComponent(userId)}`),

  dashboard: (limit = 5) =>
    get<AnalysisDashboardResponse>(`/api/analysis/dashboard?limit=${encodeURIComponent(String(limit))}`),

  history: () => get<AnalysisHistoryRecord[]>('/api/analysis/history'),

  /** Ids deleted on any device, used to drop this browser's cached copies. */
  deletedHistoryIds: () => get<{ ids: string[] }>('/api/analysis/history/deleted'),

  /** Save a result under a custom name; the server may add a "(n)" suffix. */
  renameHistoryItem: (id: string, name: string) =>
    request<{ id: string; fileName: string }>(`/api/analysis/history/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    }),

  hideHistoryItem: (id: string) =>
    request<{ ok: boolean }>(`/api/analysis/history/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  validate: (userId: string, file: File) => {
    const form = new FormData()
    form.append('user_id', userId)
    form.append('file', file)
    return postForm<{ ok: boolean; status?: string; usage: AnalysisUsage }>('/api/analysis/validate', form)
  },

  /** Full DFD-02 path: validate → temp store → detect → delete → result */
  run: (userId: string, file: File, signal?: AbortSignal) => {
    const form = new FormData()
    form.append('user_id', userId)
    form.append('file', file)
    return postForm<AnalysisRunResponse>('/api/analysis/run', form, signal)
  },

  /** Stores the image temporarily and starts the analysis slot. */
  start: (userId: string, file: File) => {
    const form = new FormData()
    form.append('user_id', userId)
    form.append('file', file)
    return postForm<AnalysisStartResponse>('/api/analysis/start', form)
  },

  /** Deletes the temp image (success, failure, or cancel) and frees the slot. */
  finish: (userId: string, imageId: string, outcome: 'success' | 'failure' | 'cancelled') => {
    const form = new FormData()
    form.append('user_id', userId)
    form.append('image_id', imageId)
    form.append('outcome', outcome)
    return postForm<AnalysisFinishResponse>('/api/analysis/finish', form)
  },
}

export const accountApi = {
  /** Deletes the signed-in account and all its data. `confirm` is the phrase the user typed. */
  delete: (confirm: string, idToken?: string) =>
    request<{ ok: boolean }>(`/api/account?confirm=${encodeURIComponent(confirm)}`, { method: 'DELETE' }, idToken),
}

export const teachingApi = {
  tips: () => get<TipLibrary>('/api/teaching/tips'),
}

export interface ForensicsMetadataResult {
  available: boolean
  file_info?: { format: string | null; width: number; height: number; mode: string }
  exif?: Record<string, unknown>
  has_gps?: boolean
  software?: string | null
  camera_make?: string | null
  camera_model?: string | null
  date_taken?: string | null
  error?: string
}

export interface ForensicsElaResult {
  available: boolean
  /** ELA is only meaningful for JPEG files. */
  applicable?: boolean
  note?: string | null
  image_base64?: string
  mean_error?: number
  max_error?: number
  jpeg_quality?: number
  outlier_block_count?: number
  total_block_count?: number
  block_size?: number
  error?: string
}

export interface ForensicsNoiseResult {
  available: boolean
  image_base64?: string
  mean_block_variance?: number
  std_block_variance?: number
  outlier_block_count?: number
  total_block_count?: number
  block_size?: number
  error?: string
}

export interface ForensicsEdgesResult {
  available: boolean
  image_base64?: string
  mean_edge_density?: number
  std_edge_density?: number
  max_edge_density?: number
  outlier_block_count?: number
  total_block_count?: number
  block_size?: number
  error?: string
}

export interface ForensicsC2paResult {
  available?: boolean
  found: boolean
  status?: C2paStatus
  detail: string
  claim_generator?: string | null
  /** Who signed the credentials. Shown live only; never persisted. */
  signer?: string | null
  ai_content?: C2paAiContent | null
}

export interface ForensicsResult {
  metadata: ForensicsMetadataResult
  ela: ForensicsElaResult
  noise: ForensicsNoiseResult
  edges: ForensicsEdgesResult
  c2pa: ForensicsC2paResult
}

export interface ForensicsRunResponse {
  ok: boolean
  status: string
  file_name: string
  forensics: ForensicsResult
}

export const forensicsApi = {
  /** Independent forensics engine: metadata/EXIF, ELA, noise, C2PA. */
  run: (file: File, signal?: AbortSignal) => {
    const form = new FormData()
    form.append('file', file)
    return postForm<ForensicsRunResponse>('/api/forensics/run', form, signal)
  },
}
