# Teachable cues

After an analysis, the Results page shows a "What to check" panel: tips that help people look for signs of
AI generation or editing themselves. It fills a gap: the vision model often flags no areas, or only one.

## How it works

```
POST /api/analysis/run            backend/routers/analysis.py
  detection + online search + forensics        (unchanged)
  build_teaching()                backend/detection/teaching.py
    detect_face()                 backend/detection/face_landmarks.py   (YuNet, CPU, a few ms)
    select_general_cues()         backend/detection/general_cues.py     (catalogue and rules)
  → response gains "teaching"; nothing else in it changes

Results page → TeachingPanel      frontend/src/teaching/
```

- `build_teaching()` never raises. If it fails, the analysis still succeeds and the panel shows the general tips.
- Nothing is stored: cues are shown once, like the flagged areas, and are not saved to History.
- `GET /api/teaching/tips` returns every tip. It needs no login because the text is the same for everyone.

## The `teaching` object

| Field | Meaning |
|---|---|
| `source` | `"tailored"`: use the fields below. `"static"`: they are empty, so load `static_tips_url` |
| `finding_tips[]` | What to check in an area the model flagged: `finding_id`, `label`, `key`, `tip`. Areas that match no cue are left out |
| `general_cues[]` | 2–4 cues that fit the image, best first: `id`, `key`, `category`, `label`, `explanation`, `tip`, `applies_because`, `tone`, `forensics_section`, `graphic` |
| `cue_categories[]` | The same cues grouped for display: `id`, `title`, `note`, `cue_ids`, `graphic` |

`graphic` names an illustration. None exist yet, so the panel doesn't use it.

## How cues are picked

1. Cues whose condition doesn't fit the image, or whose topic a flagged area already covers, are dropped.
2. The rest are ordered: **strong** facts about the file, then forensic measurements, then things to look at.
3. At most one **weak** cue is added, always last and always neutral.

| Strength | Examples | Why |
|---|---|---|
| strong | Credentials that say "made with AI"; an AI tool named in the file | True whatever the score says. Opens the panel even when the image looks authentic |
| weak | No camera details; saved by an editor; a common AI image size | Normal in real photos, so it must never read as suspicious |

## Keeping it consistent

- **Wording follows `frontend/src/components/forensicsCopy.ts`.** If a map or section is renamed there, update the
  tips that mention it. Cues are hints, never proof. Say "AI-generated" or "manipulated", not "deepfake".
- **Thresholds depend on `backend/forensics/`.** `PATCHY_NOISE_FRACTION` and `UNEVEN_COMPRESSION_FRACTION` use the
  share of blocks those checks mark, so re-check them if the counting in `local_outliers.py` changes. They were set
  using seven sample photos; more real camera photos would make them more reliable.
- **To add a cue,** add a `Cue` to `CUES`. The tests check text lengths, categories and unique keys.

## Tests

```bash
cd backend  && python -m pytest detection/tests routers/tests tests -q
cd frontend && npm test && npm run build
```
