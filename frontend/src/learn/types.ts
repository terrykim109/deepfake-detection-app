import type {
  ForensicsC2paResult,
  ForensicsMetadataResult,
} from "../api/client";
import { MAP_COPY } from "../components/forensicsCopy";
import { ELA_DEFINITION, NOISE_DEFINITION } from "../content/glossary";

export interface LearnAsset {
  image_width: number;
  image_height: number;
  block_size: number;
  rows: number;
  cols: number;
  ela_grid: number[][];
  noise_grid: number[][];
  edge_grid: number[][];
  metadata: ForensicsMetadataResult;
  c2pa: ForensicsC2paResult;
}

export type LearnSignal = "ela" | "noise" | "edges";

export interface LearnCell {
  row: number;
  col: number;
  ela: number;
  noise: number;
  edges: number;
}

export interface GridStats {
  min: number;
  max: number;
  mean: number;
  median: number;
  p90: number;
  /** A flagged block must also differ from its neighbours' median by at
      least this much (same units as the grid). Mirrors the backend's
      min_difference; set for ELA only. */
  minDifference?: number;
}

export type LearnMeaningTone = "normal" | "flagged";

export interface LearnMeaning {
  label: string;
  tone: LearnMeaningTone;
}

export interface LearnMeaningDetail extends LearnMeaning {
  value: number;
  localMedian: number;
  localMad: number;
  noiseFloor: number;
  denominator: number;
  deviation: number;
  threshold: number;
  neighborCount: number;
  /** |value − localMedian|, in the grid's own units. */
  difference: number;
  /** The signal's minimum difference rule (ELA only), or null if it has none. */
  minDifference: number | null;
  /** Rule 1: deviation reached the threshold (4× the typical variation). */
  passesDeviation: boolean;
  /** Rule 2: difference reached minDifference. Always true when there's no minimum. */
  passesMinDifference: boolean;
}

export const LOCAL_NEIGHBOR_RADIUS = 2;
export const LOCAL_DEVIATION_THRESHOLD = 4;

function median(sortedValues: number[]): number {
  return sortedValues[Math.floor(sortedValues.length / 2)];
}

/**
 * Flags a block "Flagged" only when it stands out from the blocks
 * immediately around it (a splice/edit boundary cue), not just when it's
 * high relative to the whole image — the top 10% of *any* photo's own
 * values would otherwise always get flagged, authentic or not. Returns
 * the full breakdown so callers can explain *why*, not just show a label.
 */
export function describeMeaningDetail(
  grid: number[][],
  row: number,
  col: number,
  stats: GridStats,
): LearnMeaningDetail {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const value = grid[row][col];
  const noiseFloor = (stats.max - stats.min) * 0.01;
  const minDifference = stats.minDifference ?? null;

  const neighbors: number[] = [];
  for (let dr = -LOCAL_NEIGHBOR_RADIUS; dr <= LOCAL_NEIGHBOR_RADIUS; dr++) {
    for (let dc = -LOCAL_NEIGHBOR_RADIUS; dc <= LOCAL_NEIGHBOR_RADIUS; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = row + dr;
      const c = col + dc;
      if (r >= 0 && r < rows && c >= 0 && c < cols) {
        neighbors.push(grid[r][c]);
      }
    }
  }

  if (neighbors.length === 0) {
    return {
      label: "Normal",
      tone: "normal",
      value,
      localMedian: value,
      localMad: 0,
      noiseFloor,
      denominator: Math.max(noiseFloor, 1e-9),
      deviation: 0,
      threshold: LOCAL_DEVIATION_THRESHOLD,
      neighborCount: 0,
      difference: 0,
      minDifference,
      passesDeviation: false,
      passesMinDifference: minDifference === null,
    };
  }

  const sortedNeighbors = [...neighbors].sort((a, b) => a - b);
  const localMedian = median(sortedNeighbors);
  const absoluteDeviations = sortedNeighbors
    .map((v) => Math.abs(v - localMedian))
    .sort((a, b) => a - b);
  const localMad = median(absoluteDeviations);

  // A noise floor (1% of this image's own value range) keeps near-flat
  // neighborhoods — where MAD is ~0 — from flagging on trivial jitter.
  const denominator = Math.max(localMad, noiseFloor, 1e-9);
  const difference = Math.abs(value - localMedian);
  const deviation = difference / denominator;
  const passesDeviation = deviation >= LOCAL_DEVIATION_THRESHOLD;
  const passesMinDifference = difference >= (minDifference ?? 0);
  const isFlagged = passesDeviation && passesMinDifference;

  return {
    label: isFlagged ? "Flagged" : "Normal",
    tone: isFlagged ? "flagged" : "normal",
    value,
    localMedian,
    localMad,
    noiseFloor,
    denominator,
    deviation,
    threshold: LOCAL_DEVIATION_THRESHOLD,
    neighborCount: neighbors.length,
    difference,
    minDifference,
    passesDeviation,
    passesMinDifference,
  };
}

export function describeMeaning(
  grid: number[][],
  row: number,
  col: number,
  stats: GridStats,
): LearnMeaning {
  const { label, tone } = describeMeaningDetail(grid, row, col, stats);
  return { label, tone };
}

export function gridForSignal(
  asset: LearnAsset,
  signal: LearnSignal,
): number[][] {
  if (signal === "ela") return asset.ela_grid;
  if (signal === "noise") return asset.noise_grid;
  return asset.edge_grid;
}

/** Same names as the Results and History pages (MAP_COPY), so users
    recognise each check when they see it on their own image. */
export const LEARN_SIGNAL_LABELS: Record<LearnSignal, string> = {
  ela: MAP_COPY.ela.title,
  noise: MAP_COPY.noise.title,
  edges: MAP_COPY.edges.title,
};

// export const LEARN_SIGNAL_EXPLANATIONS: Record<LearnSignal, string> = {
//   ela: "Highlights regions resaved at a different compression level than the rest of the image — often a sign of local editing.",
//   noise:
//     "Highlights regions whose sensor-noise pattern is inconsistent with their surroundings — a classic splicing cue.",
//   edges:
//     "Highlights how sharp or busy an area is. Unnaturally soft or mismatched edges can suggest blending or AI generation.",
// };

// ELA and noise share their wording with the AI summary's glossary
// (content/glossary.ts). The summary has no edge-density term, so edges keeps
// its own definition here.
export const LEARN_SIGNAL_EXPLANATIONS: Record<LearnSignal, string> = {
  ela: ELA_DEFINITION,

  noise: NOISE_DEFINITION,

  edges: "Looks at how sharp or smooth the boundaries and details are.",
};
