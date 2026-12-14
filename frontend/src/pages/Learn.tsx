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
  // 1 grey level: same minimum as backend/forensics/ela.py MIN_OUTLIER_DIFFERENCE
  ela: { ...gridStats(asset.ela_grid), minDifference: 1 },
  noise: gridStats(asset.noise_grid),
  edges: gridStats(asset.edge_grid),
};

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
        title="Sample Forensics"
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
                    <dt>{LEARN_SIGNAL_LABELS.ela}</dt>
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
                    <dt>{LEARN_SIGNAL_LABELS.noise}</dt>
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
                    <dt>{LEARN_SIGNAL_LABELS.edges}</dt>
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
            <h3>How does the {LEARN_SIGNAL_LABELS.ela} check work?</h3>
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
              A block is highlighted only when its ELA value is very different
              from its neighbouring blocks and also differs by at least one
              grey level. That second rule ignores the tiny, random differences
              every JPEG has, so a plain background is not covered in
              highlights. In the image above, the highlighted blocks are not
              scattered: they gather around the headphones and along the back
              of his hair. Highlights that line up along the edge of an object are
              worth a closer look, but sharp boundaries between bright and dark
              areas can also cause them in an unedited photo.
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
            <h3>How does the {LEARN_SIGNAL_LABELS.noise} check work?</h3>
            <br />
            <p>
              Every photo has grain: tiny speckles and fine detail. This check
              looks at how sharply the brightness jumps from one pixel to the
              next. Then, for each 16×16 pixel block, it measures how much those
              jumps vary.
            </p>
            <p>
              Smooth areas, like a clear sky, get a low score. Busy areas, like
              hair or fabric, get a high score. This is the same check that runs
              on your own image on the results page.
            </p>
            <br />
            <h3>What do the red boxes show in this photo?</h3>
            <br />
            <p>
              Most red boxes trace the outline of the man: the back of his hair (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(106, 138, "noise")}
              >
                row 107, column 139
              </button>
              ), his jaw (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(95, 231, "noise")}
              >
                row 96, column 232
              </button>
              ) and the back of his jacket (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(202, 242, "noise")}
              >
                row 203, column 243
              </button>
              ). Very few sit inside his face (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(82, 210, "noise")}
              >
                row 83, column 211
              </button>
              ) or in the background.
            </p>
            <p>
              Why? The man is in sharp focus and the background is blurred.
              Where the two meet, a block goes from blurry to sharp all at once,
              so it looks very different from the blocks next to it.
            </p>
            <br />
            <h3>Does a red box mean the photo was edited?</h3>
            <br />
            <p>
              Not on its own. Think of a red box as a sticky note that says
              “look here”, not as proof.
            </p>
            <p>What to do:</p>
            <ol>
              <li>Look at what’s inside the red box in the photo itself.</li>
              <li>
                Ask: is it on the outline of something, or in a busy spot like
                hair or fabric? Those get red boxes in real, unedited photos too.
              </li>
              <li>
                Look for red boxes in the middle of a smooth area, like a cheek
                or a clear sky, where nothing should stand out. Those are worth
                a closer look.
              </li>
              <li>
                Check the other two maps. If the same spot stands out there too,
                look more carefully, but it’s still not proof.
              </li>
            </ol>
            <p>
              In this photo, the red boxes follow the outline of a sharp person
              against a blurry background. A real photo taken with a blurred
              background looks like this. A person pasted onto a new background
              can look like this too, so this check can’t tell the two apart.
            </p>
          </div>
        )}

        {activeSignal === "edges" && (
          <div className="forensics-section">
            <h3>How does the {LEARN_SIGNAL_LABELS.edges} check work?</h3>
            <br />
            <p>
              Our tool takes the image and converts it to grayscale (removes
              color) and measures how the brightness changes from one pixel to
              the next, both horizontally (left and right of the pixel), and
              vertically (above and below the pixel).
              <br />
              <br />
              When you have a sharp change in brightness...
              <br />
              &nbsp;&nbsp;&nbsp;- horizontally: means the image has a vertical
              edge
              <br />
              &nbsp;&nbsp;&nbsp;- vertically: means the image has a horizontal
              edge
              <br />
              <br />
              Once it combines the horizontal and vertical values together at
              every pixel, it can figure out how strong the edge is at that
              pixel.
              <br />
              &nbsp;&nbsp;&nbsp;- low value: area is smooth and flat (no edge)
              <br />
              &nbsp;&nbsp;&nbsp;- high value: area has a sharp boundary or fine
              detail (edge detected)
              <br />
              <br />
              In the image above, you can hover over the edges of the jacket and
              see that the edge density is higher than the surrounding areas.
            </p>
            <br />
            <h3>
              Why isn't the horizon in the background detected (not flagged) and
              what does it mean?
            </h3>
            <br />
            <p>
              Watch what happens to the edge density as you move down through
              the background, from empty sky, across the horizon, into the open
              water. High up, away from the horizon where the sky and water
              meet, the sky is about as flat as this image gets (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(96, 20, "edges")}
              >
                row 97, column 21
              </button>
              ). Then, right around the horizon line, the value climbs
              noticeably (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(128, 20, "edges")}
              >
                row 129, column 21
              </button>
              ). But notice that the value doesn't drop back down once you're
              past the horizon, and out in the open water, which is well below
              the horizon. The value stays just as high, if not higher (
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(200, 20, "edges")}
              >
                row 201, column 21
              </button>
              ,{" "}
              <button
                type="button"
                className="learn-explain__link"
                onClick={() => jumpToCell(224, 20, "edges")}
              >
                row 225, column 21
              </button>
              ). So, the edge density doesn't just spike at the horizon and then
              drop back down to show that there's a horizontal edge there. It
              shows that the sky is the only truly flat area since the horizon
              and the ripples on the water produce a glare on the water which
              create fine textures that are similar to the horizon itself.
            </p>
            <p>
              The key point here, is that none of the background gets flagged as
              unusual because the rise from sky to horizon to water is gradual
              and spread over dozens of blocks, so each block still looks almost
              identical to its immediate neighbors.
            </p>
            <br />
            <h3>Could these areas indicate editing?</h3>
            <br />
            <p>
              Not necessarily. This can be due to the photographer using a
              shallow depth of field, a setting that they can change on their
              cameras to create this smooth, blurred out effect. An edited
              image, on the other hand, may have a flagged area that has a sharp
              edge or blurred out edge that is not consistent with the
              surrounding blocks.
            </p>
            <p>
              Edge density becomes a more useful clue when it looks{" "}
              <em>wrong</em> for the scene, so a cutout pasted onto a blurred
              background often keeps an unnaturally crisp, clean edge instead of
              picking up the same blur falloff as its surroundings, or a blended
              seam can leave a patch of unnaturally smooth edges where real
              detail should be.
              <br />
              One possibility for this image is that the person could have also
              been pasted into the background and the edges around the person
              could have been smoothed out in order to blend the person into the
              background.
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
};
