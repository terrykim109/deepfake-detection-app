import { test } from 'node:test'
import assert from 'node:assert/strict'
import { panelState, tailoredSections } from './cues.ts'

const cue = (id, overrides = {}) => ({
  id,
  key: id,
  label: id,
  explanation: 'x',
  tip: 'x',
  applies_because: 'x',
  tone: 'guidance',
  ...overrides,
})

const teaching = (overrides = {}) => ({
  source: 'tailored',
  finding_tips: [],
  general_cues: [cue('g1'), cue('g2'), cue('g3')],
  cue_categories: [
    { id: 'face', title: 'Faces', note: 'n', cue_ids: ['g2', 'g3'] },
    { id: 'file', title: 'File', note: 'n', cue_ids: ['g1'] },
  ],
  ...overrides,
})

test('sections keep the order and grouping the backend chose', () => {
  const sections = tailoredSections(teaching())
  assert.deepEqual(
    sections.map((s) => [s.id, s.tips.map((t) => t.id)]),
    [['face', ['g2', 'g3']], ['file', ['g1']]],
  )
})

test('unknown cue ids and empty categories are dropped', () => {
  const sections = tailoredSections(
    teaching({
      cue_categories: [
        { id: 'face', title: 'Faces', note: 'n', cue_ids: ['g1', 'missing'] },
        { id: 'file', title: 'File', note: 'n', cue_ids: ['missing'] },
      ],
    }),
  )
  assert.deepEqual(sections.map((s) => [s.id, s.tips.length]), [['face', 1]])
})

test('an authentic-looking image starts closed', () => {
  assert.deepEqual(panelState(teaching(), 'real', false), { title: 'What to check anyway', open: false })
})

test('a suspicious fact about the file opens the panel even when the image looks authentic', () => {
  const suspicious = teaching({ general_cues: [cue('g1', { tone: 'suspicion' })] })
  assert.equal(panelState(suspicious, 'real', false).open, true)
})

test('a failed detection is never described as authentic', () => {
  assert.deepEqual(panelState(teaching(), 'real', true), { title: 'What to look for in this image', open: true })
})

test('the heading reflects whether areas were flagged', () => {
  const flagged = teaching({ finding_tips: [{ finding_id: 'f1', label: 'Eyes', key: 'eye', tip: 'x' }] })
  assert.equal(panelState(flagged, 'fake', false).title, 'What to check in this image')
  assert.equal(panelState(teaching(), 'fake', false).title, 'What to look for in this image')
})

test('the tip library gets its own heading', () => {
  const library = teaching({ source: 'static', general_cues: [], cue_categories: [] })
  assert.equal(panelState(library, 'warn', true).title, 'Tips for checking an image yourself')
})
