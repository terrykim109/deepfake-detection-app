/* Types and display rules for the "what to check" panel on Results.
   Mirrors the `teaching` object built by backend/detection/general_cues.py. */

export interface TeachingTip {
  key: string
  label: string
  explanation: string
  /** What the user can do to check it themselves. */
  tip: string
}

export interface GeneralCue extends TeachingTip {
  id: string
  /** Why this cue fits the analyzed image. */
  applies_because: string
  tone: 'suspicion' | 'guidance'
}

/** A tip for an area the detector flagged, matched from the same catalogue. */
export interface FindingTip {
  finding_id: string
  label: string
  key: string
  tip: string
}

export interface Teaching {
  /** "static": nothing could be picked for this image, so show the tip library. */
  source: 'tailored' | 'static'
  finding_tips: FindingTip[]
  general_cues: GeneralCue[]
  cue_categories: { id: string; title: string; note: string; cue_ids: string[] }[]
}

export interface TipLibrary {
  categories: { id: string; title: string; note: string; tips: TeachingTip[] }[]
}

export interface TipSection {
  id: string
  title: string
  note: string
  tips: (TeachingTip & { applies_because?: string })[]
}

export function tailoredSections(teaching: Teaching): TipSection[] {
  const byId = new Map(teaching.general_cues.map((cue) => [cue.id, cue]))
  return teaching.cue_categories
    .map(({ id, title, note, cue_ids }) => ({
      id,
      title,
      note,
      tips: cue_ids.flatMap((cueId) => byId.get(cueId) ?? []),
    }))
    .filter((section) => section.tips.length > 0)
}

/** Panel heading, and whether it starts open. */
export function panelState(
  teaching: Teaching,
  verdict: 'real' | 'warn' | 'fake',
  detectionFailed: boolean,
): { title: string; open: boolean } {
  if (teaching.source === 'static') return { title: 'Tips for checking an image yourself', open: true }
  // A fact about the file, such as credentials naming an AI tool, outranks the score.
  const suspicious = teaching.general_cues.some((cue) => cue.tone === 'suspicion')
  if (verdict === 'real' && !detectionFailed && !suspicious) {
    return { title: 'What to check anyway', open: false }
  }
  return {
    title: teaching.finding_tips.length > 0 ? 'What to check in this image' : 'What to look for in this image',
    open: true,
  }
}
