import React from "react";
import { Alert, Card } from "./ui";
import type { ForensicsResult } from "../api/client";
import {
  C2PA_TRUST_NOTE,
  describeC2pa,
  EXIF_STRIPPED_NOTE,
  MAP_COPY,
  MAPS_INTRO,
} from "./forensicsCopy";

function formatOutliers(count?: number, total?: number): string {
  if (count === undefined) return "—";
  if (!total) return String(count);
  return `${count} / ${total} (${((100 * count) / total).toFixed(1)}%)`;
}

function formatMetric(value?: number): string {
  return value === undefined ? "—" : value.toFixed(2);
}

/* Renders the Digital Image Forensics result on the Results page.

   Ordered by how much each finding can tell the user:
   1. Where the file came from: content credentials and camera details, which
      are facts about the file, not statistics.
   2. Maps to guide a closer look. These cannot locate edits reliably on
      their own, so they are presented as aids rather than findings.
   3. Technical details: the raw measurements, collapsed. */
export const ForensicsPanel: React.FC<{ forensics: ForensicsResult }> = ({
  forensics,
}) => {
  const { metadata, ela, noise, edges, c2pa } = forensics;
  const credentials = describeC2pa({
    available: c2pa.available ?? true,
    found: c2pa.found,
    status: c2pa.status ?? null,
    aiContent: c2pa.ai_content ?? null,
    claimGenerator: c2pa.claim_generator ?? null,
    signer: c2pa.signer,
  });
  const camera = [metadata.camera_make, metadata.camera_model]
    .filter(Boolean)
    .join(" ");
  const elaApplies = ela.applicable !== false;

  return (
    <section className="forensics-results" aria-label="Forensics result">
      <p className="forensics-intro">
        These checks look at the file itself. They can’t tell you on their own
        whether an image is real, but they can show where it came from and
        help you decide where to look more closely.
      </p>

      <Card padding="lg" className="forensics-section">
        <h3>Where this file came from</h3>
        <Alert tone={credentials.tone} title={credentials.title}>
          <p>{credentials.body}</p>
        </Alert>

        {metadata.available ? (
          <>
            <dl className="forensics-kv forensics-origin">
              <dt>Camera</dt>
              <dd>{camera || "No camera information"}</dd>
              <dt>Editing software</dt>
              <dd>{metadata.software ?? "None recorded"}</dd>
              <dt>Date taken</dt>
              <dd>{metadata.date_taken ?? "Not recorded"}</dd>
              <dt>Location data</dt>
              <dd>{metadata.has_gps ? "Included in the file" : "None"}</dd>
              <dt>File</dt>
              <dd>
                {[
                  metadata.file_info?.format,
                  metadata.file_info &&
                    `${metadata.file_info.width} × ${metadata.file_info.height}`,
                ]
                  .filter(Boolean)
                  .join(", ") || "—"}
              </dd>
            </dl>
            {!camera && <p className="forensics-hint">{EXIF_STRIPPED_NOTE}</p>}
          </>
        ) : (
          <Alert tone="warning">
            The file’s details couldn’t be read:{" "}
            {metadata.error ?? "unknown error"}
          </Alert>
        )}
      </Card>

      <Card padding="lg" className="forensics-section">
        <h3>Maps to help you look closer</h3>
        <p className="forensics-hint">{MAPS_INTRO}</p>

        <div className="forensics-maps">
          <MapFigure
            title={MAP_COPY.ela.title}
            body={MAP_COPY.ela.body}
            src={elaApplies ? ela.image_base64 : undefined}
            alt="Error level analysis map"
            unavailable={
              !ela.available
                ? `This check failed: ${ela.error ?? "unknown error"}`
                : !elaApplies
                  ? (ela.note ?? "This check only works on JPEG files.")
                  : undefined
            }
          />
          <MapFigure
            title={MAP_COPY.noise.title}
            body={MAP_COPY.noise.body}
            src={noise.image_base64}
            alt="Noise map"
            unavailable={
              noise.available
                ? undefined
                : `This check failed: ${noise.error ?? "unknown error"}`
            }
          />
          <MapFigure
            title={MAP_COPY.edges.title}
            body={MAP_COPY.edges.body}
            src={edges.image_base64}
            alt="Edge detail map"
            unavailable={
              edges.available
                ? undefined
                : `This check failed: ${edges.error ?? "unknown error"}`
            }
          />
        </div>
      </Card>

      <details className="forensics-technical">
        <summary>Technical details</summary>

        <div className="forensics-technical__body">
          <h4>Content credentials (C2PA)</h4>
          <dl className="forensics-kv">
            <dt>Status</dt>
            <dd>{c2pa.status ?? (c2pa.found ? "found" : "none")}</dd>
            <dt>Generator</dt>
            <dd>{c2pa.claim_generator ?? "—"}</dd>
            <dt>Signer</dt>
            <dd>{c2pa.signer ?? "—"}</dd>
          </dl>
          <p className="forensics-hint">{C2PA_TRUST_NOTE}</p>

          <h4>Error level analysis</h4>
          {ela.available ? (
            <>
              {!elaApplies && <p className="forensics-hint">{ela.note}</p>}
              <dl className="forensics-kv">
                <dt>Mean error</dt>
                <dd>{formatMetric(ela.mean_error)}</dd>
                <dt>Max error</dt>
                <dd>{formatMetric(ela.max_error)}</dd>
                <dt>JPEG quality used</dt>
                <dd>{ela.jpeg_quality ?? "—"}</dd>
                <dt>Outlier blocks</dt>
                <dd>
                  {formatOutliers(ela.outlier_block_count, ela.total_block_count)}
                </dd>
              </dl>
              {!elaApplies && ela.image_base64 && (
                <img
                  className="forensics-result-image"
                  src={ela.image_base64}
                  alt="Error level analysis map (not meaningful for this file type)"
                />
              )}
            </>
          ) : (
            <p className="forensics-hint">Not available.</p>
          )}

          <h4>Noise (Laplacian variance per block)</h4>
          {noise.available ? (
            <dl className="forensics-kv">
              <dt>Mean block variance</dt>
              <dd>{formatMetric(noise.mean_block_variance)}</dd>
              <dt>Std block variance</dt>
              <dd>{formatMetric(noise.std_block_variance)}</dd>
              <dt>Outlier blocks</dt>
              <dd>
                {formatOutliers(noise.outlier_block_count, noise.total_block_count)}
              </dd>
            </dl>
          ) : (
            <p className="forensics-hint">Not available.</p>
          )}

          <h4>Edges (Sobel gradient per block)</h4>
          {edges.available ? (
            <dl className="forensics-kv">
              <dt>Mean edge density</dt>
              <dd>{formatMetric(edges.mean_edge_density)}</dd>
              <dt>Std edge density</dt>
              <dd>{formatMetric(edges.std_edge_density)}</dd>
              <dt>Max edge density</dt>
              <dd>{formatMetric(edges.max_edge_density)}</dd>
              <dt>Outlier blocks</dt>
              <dd>
                {formatOutliers(edges.outlier_block_count, edges.total_block_count)}
              </dd>
            </dl>
          ) : (
            <p className="forensics-hint">Not available.</p>
          )}
          {/* Mirrors BLOCK_SIZE, LOCAL_NEIGHBOR_RADIUS and
              LOCAL_DEVIATION_THRESHOLD in backend/forensics; update together. */}
          <p className="forensics-hint">
            Outlier blocks are 16 × 16 pixel blocks whose value is at least 4
            median absolute deviations from the median of the surrounding 5 × 5
            blocks.
          </p>

          {metadata.exif && Object.keys(metadata.exif).length > 0 && (
            <details className="forensics-raw">
              <summary>
                All EXIF tags ({Object.keys(metadata.exif).length})
              </summary>
              <pre>{JSON.stringify(metadata.exif, null, 2)}</pre>
            </details>
          )}
        </div>
      </details>
    </section>
  );
};

const MapFigure: React.FC<{
  title: string;
  body: string;
  src?: string;
  alt: string;
  /** Shown in place of the map when it is missing or not meaningful. */
  unavailable?: string;
}> = ({ title, body, src, alt, unavailable }) => (
  <figure className="forensics-map">
    {unavailable || !src ? (
      <div className="forensics-map__empty">
        <p>{unavailable ?? "Not available."}</p>
      </div>
    ) : (
      <img className="forensics-map__img" src={src} alt={alt} />
    )}
    <figcaption>
      <strong>{title}</strong>
      <span>{body}</span>
    </figcaption>
  </figure>
);
