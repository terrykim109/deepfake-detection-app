import React, { useState } from "react";
import { Modal } from "./Modal";
import { MapScale } from "./MapScale";
import { MAP_COPY, type MapSignal } from "./forensicsCopy";

/* A forensics map on the results page that opens larger in a popup when clicked. */
export const EnlargeableMap: React.FC<{
  signal: MapSignal;
  src: string;
  alt: string;
  /** Class for the small image. */
  className: string;
}> = ({ signal, src, alt, className }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="forensics-map__open"
        onClick={() => setOpen(true)}
        aria-label={`Enlarge the ${MAP_COPY[signal].title} map`}
      >
        <img className={className} src={src} alt={alt} />
        <span className="forensics-map__open-hint" aria-hidden="true">
          Click to enlarge
        </span>
      </button>

      {open && (
        <Modal
          className="forensics-map-modal"
          title={MAP_COPY[signal].title}
          subtitle="Press Escape or click outside the picture to close."
          onClose={() => setOpen(false)}
        >
          <img className="forensics-map-modal__img" src={src} alt={alt} />
          <div className="forensics-map-modal__scale">
            <MapScale signal={signal} />
          </div>
        </Modal>
      )}
    </>
  );
};
