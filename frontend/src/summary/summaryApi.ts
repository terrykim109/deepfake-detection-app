import { z } from 'zod'
import { getToken, type ForensicsResult } from '../api/client'
import type { AnalysisResult } from '../data/mock'

export const summaryLevelSchema = z.enum(['beginner', 'intermediate', 'technical'])
export type SummaryLevel = z.infer<typeof summaryLevelSchema>

const findingSchema = z.object({
  label: z.string().min(1).max(120),
  explanation: z.string().min(1).max(500),
})

// Compression, grain and detail checks: how many blocks each one marked.
// Mirrors BlockCheckEvidence in backend/routers/level_summary.py.
const blockCheckSchema = z.object({
  available: z.boolean(),
  outlier_block_count: z.number().int().min(0).max(1_000_000).nullish(),
  total_blocks: z.number().int().min(1).max(1_000_000).nullish(),
  error: z.string().max(300).nullish(),
}).strict()

const forensicsSchema = z.object({
  metadata: z.object({
    available: z.boolean(),
    format: z.string().max(40).nullish(),
    software: z.string().max(200).nullish(),
    camera_make: z.string().max(120).nullish(),
    camera_model: z.string().max(120).nullish(),
  }).strict(),
  ela: blockCheckSchema.extend({ applicable: z.boolean().nullish() }).strict(),
  noise: blockCheckSchema,
  edges: blockCheckSchema,
  c2pa: z.object({
    found: z.boolean(),
    status: z.enum(['none', 'valid', 'invalid', 'unverified']),
    ai_content: z.enum(['generated', 'composite']).nullish(),
    detail: z.string().max(500),
    claim_generator: z.string().max(200).nullish(),
  }).strict(),
}).strict()

const evidenceSchema = z.object({
  level: summaryLevelSchema,
  detector: z.object({
    status: z.enum(['available', 'failed']),
    verdict: z.enum(['real', 'warn', 'fake']),
    confidence: z.number().int().min(0).max(100),
    summary: z.string().min(1).max(1000),
    findings: z.array(findingSchema).max(3),
    error: z.string().max(500).nullable(),
  }),
  forensics: forensicsSchema.nullable(),
})

const deltaSchema = z.object({ text: z.string() })
const completeSchema = z.object({ summary: z.string().min(1), level: summaryLevelSchema, truncated: z.boolean() })
const errorSchema = z.object({ message: z.string() })
const contextSchema = z.object({ simulated_detector: z.boolean() })
const apiBase = import.meta.env.VITE_API_BASE ?? (import.meta.env.DEV ? 'http://localhost:8000' : '')

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim().slice(0, maxLength).trim()
}

function compactForensics(result: ForensicsResult | null): Record<string, unknown> | null {
  if (!result) return null
  const finiteInteger = (value: number | null | undefined, minimum: number, maximum: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= minimum && value <= maximum ? value : undefined
  // Counts come straight from the backend, which knows its own block grid.
  const blockCheck = (check: {
    available: boolean
    outlier_block_count?: number
    total_block_count?: number
    error?: string
  }) => {
    const total = check.available ? finiteInteger(check.total_block_count, 1, 1_000_000) : undefined
    const marked = check.available ? finiteInteger(check.outlier_block_count, 0, total ?? 0) : undefined
    return {
      available: check.available,
      outlier_block_count: total === undefined ? undefined : marked,
      total_blocks: marked === undefined ? undefined : total,
      error: cleanText(check.error, 300),
    }
  }
  const metadata = {
    available: result.metadata.available,
    format: cleanText(result.metadata.file_info?.format, 40),
    software: cleanText(result.metadata.software, 200),
    camera_make: cleanText(result.metadata.camera_make, 120),
    camera_model: cleanText(result.metadata.camera_model, 120),
  }
  const ela = {
    ...blockCheck(result.ela),
    applicable: result.ela.available ? result.ela.applicable : undefined,
  }
  const noise = blockCheck(result.noise)
  const edges = blockCheck(result.edges)
  const c2pa = {
    found: result.c2pa.found,
    status: result.c2pa.status ?? (result.c2pa.found ? 'unverified' : 'none'),
    ai_content: result.c2pa.ai_content ?? undefined,
    detail: cleanText(result.c2pa.detail, 500) ?? '',
    claim_generator: cleanText(result.c2pa.claim_generator, 200),
  }
  return { metadata, ela, noise, edges, c2pa }
}

function checkedEvent<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    console.error('Invalid summary stream event', parsed.error.issues)
    throw new Error('The summary response was invalid. Please try again.')
  }
  return parsed.data
}

export async function streamLevelSummary(
  result: AnalysisResult,
  forensics: ForensicsResult | null,
  level: SummaryLevel,
  onDelta: (text: string) => void,
  onContext: (simulated: boolean) => void,
  signal: AbortSignal,
): Promise<{ summary: string; truncated: boolean }> {
  const score = result.confidence
  if (!Number.isFinite(score) || score < 0 || score > 100 || (score > 0 && score < 1)) {
    throw new Error('The detector score is invalid for summarizing.')
  }
  const findings = (result.findings ?? []).map(({ label, explanation }) => ({
    label: cleanText(label, 120),
    explanation: cleanText(explanation, 500),
  })).filter((finding): finding is { label: string; explanation: string } => Boolean(finding.label && finding.explanation)).slice(0, 3)
  const parsedEvidence = evidenceSchema.safeParse({
    level,
    detector: {
      status: result.detectionError ? 'failed' : 'available',
      verdict: result.verdict,
      confidence: Math.round(score),
      summary: cleanText(result.summary, 1000) || '(no explanation supplied)',
      findings,
      error: cleanText(result.detectionError, 500) ?? null,
    },
    forensics: compactForensics(forensics),
  })
  if (!parsedEvidence.success) {
    console.error('Invalid summary evidence', parsedEvidence.error.issues)
    throw new Error('The analysis could not be prepared for summarizing.')
  }
  const token = getToken()
  const response = await fetch(`${apiBase}/api/summary/stream`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(parsedEvidence.data),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(typeof body.detail === 'string' ? body.detail : `Summary request failed (${response.status}).`)
  }
  if (!response.body) throw new Error('Summary streaming is unavailable.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done }).replace(/\r\n/g, '\n')
      const frames = buffer.split('\n\n')
      buffer = frames.pop() ?? ''
      for (const frame of frames) {
        const lines = frame.split('\n')
        const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim()
        const data = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n')
        if (!data) continue
        let payload: unknown
        try {
          payload = JSON.parse(data)
        } catch {
          throw new Error('The summary response was invalid. Please try again.')
        }
        if (event === 'context') onContext(checkedEvent(contextSchema, payload).simulated_detector)
        if (event === 'delta') onDelta(checkedEvent(deltaSchema, payload).text)
        if (event === 'error') throw new Error(checkedEvent(errorSchema, payload).message)
        if (event === 'complete') {
          const complete = checkedEvent(completeSchema, payload)
          if (complete.level !== level) throw new Error('The summary level did not match the request.')
          return { summary: complete.summary, truncated: complete.truncated }
        }
      }
      if (done) break
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  throw new Error('The summary stream ended before completion.')
}
