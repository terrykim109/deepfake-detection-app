import assert from 'node:assert/strict'
import test from 'node:test'
import { getUsageBucketForPeriod, paginateItems } from './adminUsage.ts'

const cardsFor = (usage, period) => {
  const bucket = getUsageBucketForPeriod(usage, period)
  return bucket && {
    total: bucket.totalAnalyses,
    successful: bucket.successfulAnalyses,
    failed: bucket.failedAnalyses,
  }
}

test('changing selected daily period updates all summary card values', () => {
  const usage = {
    interval: 'daily',
    totals: { totalAnalyses: 5, successfulAnalyses: 3, failedAnalyses: 2 },
    buckets: [
      { period: '2026-12-06', totalAnalyses: 2, successfulAnalyses: 1, failedAnalyses: 1 },
      { period: '2026-12-07', totalAnalyses: 3, successfulAnalyses: 2, failedAnalyses: 1 },
    ],
  }

  assert.deepEqual(cardsFor(usage, '2026-12-06'), { total: 2, successful: 1, failed: 1 })
  assert.deepEqual(cardsFor(usage, '2026-12-07'), { total: 3, successful: 2, failed: 1 })
})

test('changing selected weekly period updates all summary card values', () => {
  const usage = {
    interval: 'weekly',
    totals: { totalAnalyses: 9, successfulAnalyses: 5, failedAnalyses: 4 },
    buckets: [
      { period: '2026-11-30', totalAnalyses: 4, successfulAnalyses: 3, failedAnalyses: 1 },
      { period: '2026-12-07', totalAnalyses: 5, successfulAnalyses: 2, failedAnalyses: 3 },
    ],
  }

  assert.deepEqual(cardsFor(usage, '2026-11-30'), { total: 4, successful: 3, failed: 1 })
  assert.deepEqual(cardsFor(usage, '2026-12-07'), { total: 5, successful: 2, failed: 3 })
})

test('changing selected calendar month updates all summary card values', () => {
  const usage = {
    interval: 'monthly',
    totals: { totalAnalyses: 6, successfulAnalyses: 4, failedAnalyses: 2 },
    buckets: [
      { period: '2026-11', totalAnalyses: 2, successfulAnalyses: 1, failedAnalyses: 1 },
      { period: '2026-12', totalAnalyses: 4, successfulAnalyses: 3, failedAnalyses: 1 },
    ],
  }

  assert.deepEqual(cardsFor(usage, '2026-11'), { total: 2, successful: 1, failed: 1 })
  assert.deepEqual(cardsFor(usage, '2026-12'), { total: 4, successful: 3, failed: 1 })
})


test('paginateItems returns at most pageSize entries per page', () => {
  const items = Array.from({ length: 25 }, (_, i) => i)
  const page2 = paginateItems(items, 2)
  assert.equal(page2.pageCount, 3)
  assert.equal(page2.page, 2)
  assert.equal(page2.firstIndex, 10)
  assert.deepEqual(page2.items, [10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
})

test('paginateItems clamps out-of-range pages and handles empty lists', () => {
  const items = Array.from({ length: 25 }, (_, i) => i)
  const last = paginateItems(items, 99)
  assert.equal(last.page, 3)
  assert.deepEqual(last.items, [20, 21, 22, 23, 24])

  const empty = paginateItems([], 1)
  assert.equal(empty.pageCount, 1)
  assert.deepEqual(empty.items, [])
  assert.equal(empty.firstIndex, 0)

  const exact = paginateItems(Array.from({ length: 10 }, (_, i) => i), 1)
  assert.equal(exact.pageCount, 1)
  assert.equal(exact.items.length, 10)
})
