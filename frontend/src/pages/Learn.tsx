import React, { useState } from "react";
import { AppShell } from "../components/AppShell";
import { ForensicsMagnifier } from "../components/ForensicsMagnifier";
import { Button, PageHeader } from "../components/ui";
import {
  compareMagnitude,
  describeMeaning,
  describeMeaningDetail,
  gridForSignal,
  LEARN_SIGNAL_EXPLANATIONS,
  LEARN_SIGNAL_LABELS,
  type GridStats,
  type LearnAsset,
  type LearnCell,
  type LearnMeaningDetail,
  type LearnSignal,
} from "../learn/types";
import deepfakeData from "../data/learn/fake-image.json";
import "../styles/forensicsTest.css";
import "../styles/learn.css";

const asset = deepfakeData as LearnAsset;
const IMAGE_SRC = "/assets/learn/fake-image.jpg";
const SIGNALS: LearnSignal[] = ["ela", "noise", "edges"];

function gridStats(grid: number[][]): GridStats {
  const flat = grid.flat();
  const sorted = [...flat].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = flat.reduce((sum, v) => sum + v, 0) / n;
  return {
    min: sorted[0],
    max: sorted[n - 1],
    mean,
    median: sorted[Math.floor(n / 2)],
    p90: sorted[Math.floor(n * 0.9)],
  };
}

const stats = {
  ela: gridStats(asset.ela_grid),
  noise: gridStats(asset.noise_grid),
  edges: gridStats(asset.edge_grid),
};

// Formats a stat for inline use in the explanation copy below, e.g. {fmt(stats.ela.median)}
function fmt(value: number): string {
  return value.toFixed(2);
}

interface SignalSummary {
  flaggedCount: number;
  totalCount: number;
  extreme: LearnMeaningDetail & { row: number; col: number };
}

/** Scans every block in a grid and summarizes how many are flagged, plus the single most extreme one. */
function summarizeSignal(
  grid: number[][],
  signalStats: GridStats,
): SignalSummary {
  let flaggedCount = 0;
  let extreme: (LearnMeaningDetail & { row: number; col: number }) | null =
    null;

  for (let row = 0; row < grid.length; row++) {
    for (let col = 0; col < grid[row].length; col++) {
      const detail = describeMeaningDetail(grid, row, col, signalStats);
      if (detail.tone === "flagged") {
        flaggedCount++;
        if (!extreme || detail.deviation > extreme.deviation) {
          extreme = { ...detail, row, col };
        }
      }
    }
  }

  return {
    flaggedCount,
    totalCount: grid.length * (grid[0]?.length ?? 0),
    extreme: extreme ?? {
      ...describeMeaningDetail(grid, 0, 0, signalStats),
      row: 0,
      col: 0,
    },
  };
}

const signalSummaries: Record<LearnSignal, SignalSummary> = {
  ela: summarizeSignal(asset.ela_grid, stats.ela),
  noise: summarizeSignal(asset.noise_grid, stats.noise),
  edges: summarizeSignal(asset.edge_grid, stats.edges),
};

export const Learn: React.FC = () => {
  const [pinnedCell, setPinnedCell] = useState<LearnCell | null>(null);
  const [hoverCell, setHoverCell] = useState<LearnCell | null>(null);
  const [activeSignal, setActiveSignal] = useState<LearnSignal>("ela");

  // Pins a specific block (0-indexed) and switches to the signal it's discussed
  // under, so explanation text can link directly to the block it's describing.
  const jumpToCell = (row: number, col: number, signal: LearnSignal) => {
    setActiveSignal(signal);
    setPinnedCell({
      row,
      col,
      ela: asset.ela_grid[row][col],
      noise: asset.noise_grid[row][col],
      edges: asset.edge_grid[row][col],
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <AppShell>
      <PageHeader
        title="Interactive Forensics"
        subtitle="Learn how to understand the flagged areas in the forensics section."
      />

      <div className="learn-layout">
        <div className="learn-layout__image">
          <ForensicsMagnifier
            asset={asset}
            imageSrc={IMAGE_SRC}
            onCellChange={setHoverCell}
            onCellClick={setPinnedCell}
            pinnedCell={pinnedCell}
            activeSignal={activeSignal}
            stats={stats}
          />
        </div>

        <div className="learn-layout__teach">
          <div className="learn-teach">
            <h3>Selected block</h3>

            <div
              className="learn-teach__signal-controls"
              role="group"
              aria-label="Signal to emphasize"
            >
              {SIGNALS.map((signal) => (
                <div className="learn-tooltip-wrap" key={signal}>
                  <Button
                    type="button"
                    variant={activeSignal === signal ? "primary" : "ghost"}
                    size="sm"
                    aria-pressed={activeSignal === signal}
                    onClick={() => setActiveSignal(signal)}
                  >
                    {LEARN_SIGNAL_LABELS[signal]}
                  </Button>
                  <span className="learn-tooltip" role="tooltip">
                    {LEARN_SIGNAL_EXPLANATIONS[signal]}
                  </span>
                </div>
              ))}
            </div>

            {pinnedCell ? (
              (() => {
                const detail = describeMeaningDetail(
                  gridForSignal(asset, activeSignal),
                  pinnedCell.row,
                  pinnedCell.col,
                  stats[activeSignal],
                );
                const flagged = detail.tone === "flagged";
                const vsNeighbors = compareMagnitude(
                  detail.value,
                  detail.localMedian,
                );

                return (
                  <>
                    <div className="learn-teach__why-stats">
                      <div className="learn-teach__why-stat">
                        <div className="learn-teach__why-label">
                          Selected area: {detail.value.toFixed(2)}
                        </div>
                      </div>
                      <div className="learn-teach__why-stat">
                        <div className="learn-teach__why-label">
                          Typical nearby area: {detail.localMedian.toFixed(2)}
                        </div>
                      </div>
                      <br />
                    </div>
                    <p className="learn-teach__why-summary">
                      {vsNeighbors && (
                        <>
                          That's {vsNeighbors.phrase}{" "}
                          {vsNeighbors.higher ? "higher" : "lower"} than its
                          neighbours.
                        </>
                      )}
                    </p>

                    <h4
                      className={`learn-teach__flag-status learn-teach__flag-status--${
                        flagged ? "flagged" : "not-flagged"
                      }`}
                    >
                      {flagged ? "Flagged" : "Not flagged"}
                    </h4>
                    <p>
                      Nearby areas naturally have small differences, with a
                      typical variation of about {detail.denominator.toFixed(2)}
                      .
                    </p>
                    {flagged ? (
                      <>
                        <p>
                          However, this area's value is{" "}
                          {detail.deviation.toFixed(1)} times greater than what
                          we would normally expect.
                        </p>
                        <p>
                          Our system flags areas when this number reaches{" "}
                          {detail.threshold} times or more.
                        </p>
                        <p>
                          <strong>IMPORTANT NOTE: </strong>This makes the area
                          worth a closer look, but it does not necessarily mean
                          the image has been edited.
                        </p>
                      </>
                    ) : (
                      <>
                        <p>
                          This area's value is close to what we would normally
                          expect from its neighbours since the difference is
                          only {detail.deviation.toFixed(1)} times the typical
                          variation.
                        </p>
                        <p>
                          Our system only flags areas when this number reaches{" "}
                          {detail.threshold} times or more.
                        </p>
                        <p>
                          This area does not stand out enough to need a closer
                          look.
                        </p>
                      </>
                    )}
                  </>
                );
              })()
            ) : (
              <p className="learn-teach__live learn-teach__live--hint">
                Click a block in the image (highlighted or not) to examine
                values for each forensics section.
              </p>
            )}
          </div>

          <div className="learn-teach__readout" aria-live="polite">
            {(() => {
              const displayCell = hoverCell ?? pinnedCell;
              if (!displayCell) {
                return (
                  <p className="learn-teach__hint">
                    Move your cursor over the image to inspect a region.
                  </p>
                );
              }

              const elaMeaning = describeMeaning(
                asset.ela_grid,
                displayCell.row,
                displayCell.col,
                stats.ela,
              );
              const noiseMeaning = describeMeaning(
                asset.noise_grid,
                displayCell.row,
                displayCell.col,
                stats.noise,
              );
              const edgesMeaning = describeMeaning(
                asset.edge_grid,
                displayCell.row,
                displayCell.col,
                stats.edges,
              );
              return (
                <>
                  <dl className="learn-kv">
                    <dt>Region</dt>
                    <dd>
                      row {displayCell.row + 1} / col {displayCell.col + 1}
                    </dd>
                    <dt>ELA (block mean diff)</dt>
                    <dd>
                      <span className="learn-kv__value">
                        {displayCell.ela.toFixed(2)}
                      </span>
                      <span
                        className={`learn-kv__meaning learn-kv__meaning--${elaMeaning.tone}`}
                      >
                        {elaMeaning.label}
                      </span>
                    </dd>
                    <dt>Noise (block variance)</dt>
                    <dd>
                      <span className="learn-kv__value">
                        {displayCell.noise.toFixed(2)}
                      </span>
                      <span
                        className={`learn-kv__meaning learn-kv__meaning--${noiseMeaning.tone}`}
                      >
                        {noiseMeaning.label}
                      </span>
                    </dd>
                    <dt>Edge density (gradient magnitude)</dt>
                    <dd>
                      <span className="learn-kv__value">
                        {displayCell.edges.toFixed(2)}
                      </span>
                      <span
                        className={`learn-kv__meaning learn-kv__meaning--${edgesMeaning.tone}`}
                      >
                        {edgesMeaning.label}
                      </span>
                    </dd>
                  </dl>
                  <p className="learn-teach__explain">
                    <strong>{LEARN_SIGNAL_LABELS[activeSignal]}:</strong>{" "}
                    {LEARN_SIGNAL_EXPLANATIONS[activeSignal]}
                  </p>
                </>
              );
            })()}
          </div>
        </div>
      </div>

      <div className="learn-summary">
        <table className="learn-summary__table">
          <thead>
            <tr>
              <th>Signal</th>
              <th>Flagged blocks</th>
              <th>Where's the most extreme example?</th>
              <th>What did we measure there?</th>
              <th>What's normal nearby?</th>
              <th>Typical variation between neighbors</th>
            </tr>
          </thead>
          <tbody>
            {SIGNALS.map((signal) => {
              const { flaggedCount, totalCount, extreme } =
                signalSummaries[signal];
              return (
                <tr key={signal}>
                  <td>{LEARN_SIGNAL_LABELS[signal]}</td>
                  <td>
                    {flaggedCount} / {totalCount}
                  </td>
                  <td>
                    row {extreme.row + 1}, col {extreme.col + 1}
                  </td>
                  <td>{extreme.value.toFixed(2)}</td>
                  <td>{extreme.localMedian.toFixed(2)}</td>
                  <td>{extreme.denominator.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="learn-explain">
        {activeSignal === "ela" && (
          <div className="forensics-section">
            <h3>How are Error Level Analysis (ELA) Values Calculated</h3>
            <br />
            <p>
              To calculate Error Level Analysis (ELA), the image is re-saved as
              a JPEG file at quality 90, a process called re-compression. Each
              pixel is then compared with the corresponding pixel in the
              original image to measure how much its colour values changed
              across the three colour channels (RGB). Next, the image is divided
              into 16×16 pixel blocks, and the average pixel difference is
              calculated for each block. This lets us see areas that changed
              when the image was re-compressed.
            </p>
            <br />
            <h3>What do the highlighted areas mean?</h3>
            <br />
            <p>
              In the image above, we can see many areas with unusually high or
              low ELA values compared with their neighboring blocks. These
              outliers are scattered throughout the image of being concentrated
              in one specific area. This suggests that ELA cannot identify an
              obvious area in the image that has been edited/modifed based on
              this pattern alone. Scattered outliers can occur naturally because
              of differences in image texture, detail, and JPEG compression. For
              example, the waves, sky, and other parts of the background may
              respond differently when the image is recompressed.
            </p>
            <br />
            <h3>Why are there high outliers near the headphones?</h3>
            <br />
            <p>
              We can also see several high ELA outliers around the headphones (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(76, 182, "ela")}
              >
                rows 77–98, columns 177–199
              </button>
              ). One possible explanation is the sharp contrast between the
              bright orange headphones and the surrounding dark hair and skin.
              JPEG compression can introduce larger pixel differences near these
              sharp boundaries. Unusual ELA values can sometimes appear around
              digitally inserted or modified objects, but they can also occur
              naturally. Therefore, these outliers may be worth examining
              further, but they are not enough to conclude that the headphones
              were edited into the image.
            </p>
          </div>
        )}

        {activeSignal === "noise" && (
          <div className="forensics-section">
            <h4>What is Noise Residual Analysis?</h4>
            <p>
              Digital photographs contain tiny variations in pixel values, often
              called "noise". Noise can come from the camera, lighting
              conditions, or from image processing (a.k.a., edits).
            </p>
            <p>
              To analyze these variations, our tool converts the image to
              grayscale (removes color) and creates a smoother version using a
              denoising filter. It then subtracts this smoother version from the
              original image. The differences left behind are called a "noise
              residual". Then, the image is divided into 16×16 pixel blocks, and
              the tool calculates how much these residual values vary within
              each block.
            </p>
            <br />
            <h4>What do the highlighted/flagged areas mean?</h4>
            <p>
              In the image above, the red squares highlight blocks with
              unusually high noise-residual variance compared with nearby
              blocks. Notice that many flagged areas appear around the person's
              hair, face, headphones, and jacket. These areas contain fine
              details and sharp boundaries, which can naturally create unusual
              results when the denoising filter processes the image.
            </p>
            <br />
            <h4>Could these areas indicate editing?</h4>
            <br />
            <p>
              It could be an good indicator. Manual edits can change the small
              details and noise patterns within an image.
            </p>
            <p>
              For example, pasting a person into another background may create
              different noise patterns between the person and the surrounding
              scene. There's a good chance that the person in the image was
              added on top of the background as there is some unusual noise
              happening around the edges. Additionally, you can see that there
              are areas that should be more uniform, such as the face area, that
              have been flagged. Normally, areas that have the same texture, do
              not have small, fine details, etc. would not have this many
              outliers. This could potentially indicate that some smoothing or
              retouching was done to the man's face.
            </p>
            <br />
            <h4>Could these areas indicate editing?</h4>
          </div>
        )}

        {activeSignal === "edges" && (
          <div className="forensics-section">
            <h4>Edge density (gradient magnitude)</h4>
            <p>
              ranges from {fmt(stats.edges.min)} to {fmt(stats.edges.max)},
              averaging {fmt(stats.edges.mean)}.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
};
