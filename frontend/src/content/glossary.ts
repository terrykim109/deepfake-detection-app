// Shared definitions for forensics terms. Used by the AI summary's glossary
// pop-ups (summary/LevelSummary.tsx) and the Learn page's signal tooltips
// (learn/types.ts), so the same term always has the same definition.

export const ELA_DEFINITION =
  "A comparison between the image and a JPEG re-save. Differences can be measured, but they do not prove that an image was edited.";

/** The noise check measures Laplacian variance per block. */
export const NOISE_DEFINITION =
  "A measurement of how much fine edge detail varies within an image area.";

export const C2PA_DEFINITION =
  "A standard for attaching content-origin and editing information to media. Not detecting it does not prove that an image is fake.";
