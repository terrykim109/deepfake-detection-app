/* Mirrors unique_history_name in backend/analysis_tracking.py. The server
   names every result it keeps; this copy is only for runs the server has no
   record of (detection failed), which live in this browser's history alone. */

export const HISTORY_NAME_MAX_LENGTH = 150

/** `desired`, or `desired (n)` with the smallest n >= 1 not already taken (case-sensitive). */
export function uniqueHistoryName(desired: string, takenNames: Iterable<string>): string {
  const taken = new Set<string>()
  for (const name of takenNames) if (name) taken.add(name.trim())

  const base = desired.trim().slice(0, HISTORY_NAME_MAX_LENGTH).trimEnd()
  if (!taken.has(base)) return base
  for (let n = 1; ; n += 1) {
    const suffix = ` (${n})`
    const candidate = base.slice(0, HISTORY_NAME_MAX_LENGTH - suffix.length).trimEnd() + suffix
    if (!taken.has(candidate)) return candidate
  }
}

/** A user-facing problem with a custom name, or null when it can be saved. */
export function historyNameError(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return 'Please enter a name for this result.'
  if (trimmed.length > HISTORY_NAME_MAX_LENGTH) {
    return `Names can be at most ${HISTORY_NAME_MAX_LENGTH} characters.`
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "Names can't contain line breaks or control characters."
  return null
}
