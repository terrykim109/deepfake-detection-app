import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  mergeHistoryRecords,
  normalizeForensicsSummary,
  normalizeReverseSearchSummary,
  sortHistoryRecords,
  toForensicsSummary,
  toReverseSearchSummary,
} from './historySummaries.ts'

const fullForensics = {
  metadata: {
    available: true,
    file_info: { format: 'JPEG', width: 800, height: 600, mode: 'RGB' },
    exif: { GPSLatitude: '51.5,-0.12', Software: 'SecretSoft', DateTimeOriginal: '2026:01:01' },
    has_gps: true,
    software: 'SecretSoft',
    camera_make: 'SecretMake',
    camera_model: 'SecretModel',
    date_taken: '2026:01:01 10:00:00',
  },
  ela: {
    available: true,
    image_base64: 'data:image/png;base64,SECRETELA',
    mean_error: 1.5,
    max_error: 42,
    jpeg_quality: 90,
    outlier_block_count: 4,
    total_block_count: 1875,
    block_size: 16,
  },
  noise: { available: false, error: 'boom' },
  edges: {
    available: true,
    image_base64: 'data:image/png;base64,SECRETEDGES',
    mean_edge_density: 9.25,
    std_edge_density: 4.5,
    max_edge_density: 99,
    outlier_block_count: 1,
    total_block_count: 1875,
    block_size: 16,
  },
  c2pa: {
    available: true,
    found: true,
    status: 'valid',
    detail: 'Content credentials were found and match this file.',
    claim_generator: 'Some Generator 1.0',
    signer: 'SecretSigner',
    ai_content: 'generated',
  },
}

test('toForensicsSummary keeps scalars and drops EXIF/identifiers/heatmaps', () => {
  const summary = toForensicsSummary(fullForensics, 54321)
  assert.equal(summary.metadata.format, 'JPEG')
  assert.equal(summary.metadata.width, 800)
  assert.equal(summary.metadata.fileSize, 54321)
  assert.equal(summary.metadata.hasExif, true)
  assert.equal(summary.metadata.hasGps, true)
  assert.equal(summary.ela.meanError, 1.5)
  assert.equal(summary.noise.available, false)
  assert.equal(summary.noise.meanBlockVariance, null)
  assert.equal(summary.c2pa.available, true)
  assert.equal(summary.c2pa.claimGenerator, 'Some Generator 1.0')
  assert.equal(summary.c2pa.status, 'valid')
  assert.equal(summary.c2pa.aiContent, 'generated')

  const blob = JSON.stringify(summary)
  for (const forbidden of ['SECRET', 'SecretSoft', 'SecretMake', 'SecretSigner', '51.5', 'image_base64', '2026:01:01']) {
    assert.ok(!blob.includes(forbidden), `must not leak ${forbidden}`)
  }
})

test('toForensicsSummary / toReverseSearchSummary handle missing payloads', () => {
  assert.equal(toForensicsSummary(null), null)
  assert.equal(toForensicsSummary(undefined), null)
  assert.equal(toReverseSearchSummary(null), null)
  assert.deepEqual(
    toReverseSearchSummary({
      status: 'ok', totalCount: 7, exactCount: 2, visualCount: 5, relatedCount: 3,
      results: [], error: null, disclaimer: '',
    }),
    { status: 'ok', totalCount: 7, exactCount: 2, visualCount: 5, relatedCount: 3 },
  )
})

test('C2PA: completed vs failed vs legacy records', () => {
  // Completed, nothing found
  const done = toForensicsSummary({
    ...fullForensics,
    c2pa: { available: true, found: false, status: 'none', detail: 'No content credentials', claim_generator: null },
  })
  assert.equal(done.c2pa.available, true)
  assert.equal(done.c2pa.found, false)
  assert.equal(done.c2pa.status, 'none')

  // _safe() failure shape
  const failed = toForensicsSummary({ ...fullForensics, c2pa: { available: false, error: 'boom' } })
  assert.equal(failed.c2pa.available, false)
  assert.equal(failed.c2pa.found, false)
  assert.equal(failed.c2pa.status, null)

  // Legacy persisted summary without the new fields -> unknown (null), not false
  const legacy = normalizeForensicsSummary({ c2pa: { found: true, claimGenerator: 'Old' } }).c2pa
  assert.equal(legacy.available, null)
  assert.equal(legacy.status, null)
  assert.equal(legacy.aiContent, null)
  assert.equal(legacy.found, true)

  // Values outside the whitelist are dropped
  const odd = normalizeForensicsSummary({ c2pa: { status: 'trusted!', aiContent: 'maybe' } }).c2pa
  assert.equal(odd.status, null)
  assert.equal(odd.aiContent, null)
})

test('ELA applicability is kept, and unknown for older records', () => {
  const png = toForensicsSummary({ ...fullForensics, ela: { ...fullForensics.ela, applicable: false } })
  assert.equal(png.ela.applicable, false)
  assert.equal(normalizeForensicsSummary({ ela: { available: true } }).ela.applicable, null)
})

test('normalizers tolerate older records without the new fields', () => {
  assert.equal(normalizeReverseSearchSummary(undefined), null)
  assert.equal(normalizeReverseSearchSummary(null), null)
  assert.equal(normalizeForensicsSummary(undefined), null)
  assert.equal(normalizeForensicsSummary('garbage'), null)
  // Extra/unsafe keys are stripped.
  const cleaned = normalizeForensicsSummary({
    metadata: { available: true, format: 'PNG', exif: { GPSLatitude: 'x' }, software: 'S' },
    ela: { available: true, meanError: 1, image_base64: 'SECRET' },
    noise: {}, edges: {}, c2pa: { found: false },
    unexpected: 'SECRET',
  })
  const blob = JSON.stringify(cleaned)
  assert.ok(!blob.includes('SECRET'))
  assert.ok(!blob.includes('GPSLatitude'))
})

test('Firestore records take precedence over local records with same id', () => {
  const local = [
    { id: 'R1', fileName: 'a.jpg', summary: 'old local', reverseSearchSummary: null, forensicsSummary: null },
    { id: 'R_LOCAL_ONLY', fileName: 'b.jpg', summary: 'local only' },
  ]
  const firebase = [
    {
      id: 'R1', fileName: 'a.jpg', summary: 'new firestore',
      reverseSearchSummary: { status: 'ok', totalCount: 3, exactCount: 1, visualCount: 2, relatedCount: 0 },
      forensicsSummary: { metadata: { available: true } },
    },
  ]
  const merged = mergeHistoryRecords(local, firebase)
  const r1 = merged.find((r) => r.id === 'R1')
  assert.equal(r1.summary, 'new firestore')
  assert.equal(r1.reverseSearchSummary.totalCount, 3)
  assert.ok(merged.some((r) => r.id === 'R_LOCAL_ONLY'))
})

test('sortHistoryRecords: newest/oldest order by createdAt', () => {
  const rows = [
    { id: 'mid', createdAt: '2026-03-02T00:00:00Z', confidence: 50, verdictLabel: 'Inconclusive' },
    { id: 'new', createdAt: '2026-03-03T00:00:00Z', confidence: 10, verdictLabel: 'Likely Authentic' },
    { id: 'old', createdAt: '2026-03-01T00:00:00Z', confidence: 90, verdictLabel: 'Likely Manipulated' },
  ]
  assert.deepEqual(sortHistoryRecords(rows, 'newest').map((r) => r.id), ['new', 'mid', 'old'])
  assert.deepEqual(sortHistoryRecords(rows, 'oldest').map((r) => r.id), ['old', 'mid', 'new'])
})

test('sortHistoryRecords: score sorts order purely by manipulation score, unavailable last', () => {
  const rows = [
    { id: 'warn85', createdAt: '2026-03-01T00:00:00Z', confidence: 85, verdictLabel: 'Possible manipulation' },
    { id: 'fake45', createdAt: '2026-03-02T00:00:00Z', confidence: 45, verdictLabel: 'Likely manipulated' },
    { id: 'real10', createdAt: '2026-03-03T00:00:00Z', confidence: 10, verdictLabel: 'No manipulation detected' },
    { id: 'failed', createdAt: '2026-03-04T00:00:00Z', confidence: 0, verdictLabel: 'Detection unavailable' },
  ]
  // Pure score order — the 85-point warn legitimately outranks the 45-point fake.
  assert.deepEqual(sortHistoryRecords(rows, 'score-desc').map((r) => r.id), ['warn85', 'fake45', 'real10', 'failed'])
  assert.deepEqual(sortHistoryRecords(rows, 'score-asc').map((r) => r.id), ['real10', 'fake45', 'warn85', 'failed'])
})

test('sortHistoryRecords: score ties break newest-first and input is not mutated', () => {
  const rows = [
    { id: 'older', createdAt: '2026-03-01T00:00:00Z', confidence: 50, verdictLabel: 'Inconclusive' },
    { id: 'newer', createdAt: '2026-03-02T00:00:00Z', confidence: 50, verdictLabel: 'Inconclusive' },
  ]
  assert.deepEqual(sortHistoryRecords(rows, 'score-desc').map((r) => r.id), ['newer', 'older'])
  assert.deepEqual(rows.map((r) => r.id), ['older', 'newer'])
})
