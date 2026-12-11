import type { AdminUsageBucket, AdminUsageResponse, AdminUser } from '../api/client'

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

export type AdminUserSortKey =
  | 'email'
  | 'createdAt'
  | 'lastLogin'
  | 'verification'
  | 'role'
  | 'status'
export type SortDirection = 'asc' | 'desc'

function compareText(left: string | null | undefined, right: string | null | undefined): number {
  return (left || '').localeCompare(right || '', undefined, { sensitivity: 'base' })
}

function compareDate(left: string | null, right: string | null): number {
  const leftTime = left ? Date.parse(left) : Number.NEGATIVE_INFINITY
  const rightTime = right ? Date.parse(right) : Number.NEGATIVE_INFINITY
  return leftTime - rightTime
}

/** Sort admin user rows (the Role and Admin access columns share the
    'role' key: admins sort before regular users ascending, reverse descending). */
export function sortAdminUsers(
  users: readonly AdminUser[],
  sort: { key: AdminUserSortKey; direction: SortDirection },
): AdminUser[] {
  return [...users].sort((left, right) => {
    let comparison = 0
    if (sort.key === 'email') comparison = compareText(left.email, right.email)
    if (sort.key === 'createdAt') comparison = compareDate(left.createdAt, right.createdAt)
    if (sort.key === 'lastLogin') comparison = compareDate(left.lastLogin, right.lastLogin)
    if (sort.key === 'verification') comparison = Number(left.isVerified) - Number(right.isVerified)
    if (sort.key === 'role') comparison = compareText(left.role, right.role)
    if (sort.key === 'status') comparison = compareText(left.status, right.status)
    if (comparison === 0) comparison = compareText(left.userId, right.userId)
    return sort.direction === 'asc' ? comparison : -comparison
  })
}
