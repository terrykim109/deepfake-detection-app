import React from "react";
import { MAP_KEY, type MapSignal } from "./forensicsCopy";

/** Colour scale bar under a map, also shown in the enlarged popup.
    Compression goes dark to bright; grain and detail use the blue-to-red scale. */
export const MapScale: React.FC<{ signal: MapSignal }> = ({ signal }) => {
  const { low, high } = MAP_KEY[signal];
  const bar = signal === "ela" ? "ela" : "jet";
  return (
    <div className="forensics-scale" aria-label={`Colour scale: ${low} to ${high}`}>
      <span
        className={`forensics-scale__bar forensics-scale__bar--${bar}`}
        aria-hidden="true"
      />
      <span className="forensics-scale__labels" aria-hidden="true">
        <span>{low}</span>
        <span>{high}</span>
      </span>
    </div>
  );
};
