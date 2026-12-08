import type { AdminUsageBucket, AdminUsageResponse } from '../api/client'

export function getUsageBucketForPeriod(
  usage: AdminUsageResponse | null,
  period: string | null,
): AdminUsageBucket | null {
  if (!usage) return null
  if (period) return usage.buckets.find((bucket) => bucket.period === period) ?? null
  return usage.buckets[usage.buckets.length - 1] ?? null
}
