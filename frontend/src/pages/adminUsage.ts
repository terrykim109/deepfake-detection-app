import type { AdminUsageBucket, AdminUsageResponse } from '../api/client'

export function getUsageBucketForPeriod(
  usage: AdminUsageResponse | null,
  period: string | null,
): AdminUsageBucket | null {
  if (!usage) return null
  if (period) return usage.buckets.find((bucket) => bucket.period === period) ?? null
  return usage.buckets[usage.buckets.length - 1] ?? null
}

/** Slice one page of a list (mirrors the History pagination behaviour:
    page is clamped into range, so shrinking results never strand the user). */
export function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize = 10,
): { items: T[]; page: number; pageCount: number; firstIndex: number; total: number } {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const visiblePage = Math.min(Math.max(1, page), pageCount)
  const firstIndex = (visiblePage - 1) * pageSize
  return {
    items: items.slice(firstIndex, firstIndex + pageSize),
    page: visiblePage,
    pageCount,
    firstIndex,
    total: items.length,
  }
}
