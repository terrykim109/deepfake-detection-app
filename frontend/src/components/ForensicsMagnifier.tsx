import React, {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useEffect,
} from "react";
import { Button } from "./ui";
import {
  describeMeaningDetail,
  gridForSignal,
  LEARN_SIGNAL_LABELS,
  type GridStats,
  type LearnAsset,
  type LearnCell,
  type LearnSignal,
} from "../learn/types";

type OutlierDirection = "higher" | "lower";

const LENS_SIZE = 180;
/** How wide a block should look inside the lens. The lens enlarges by whatever
 *  it takes to reach this, so it magnifies less as the photo is zoomed in. */
const LENS_BLOCK_PX = 12;
/** Once blocks are this wide on screen they are easy to click, so the lens is
 *  hidden and only the block under the cursor is outlined. */
const LENS_HIDE_BLOCK_PX = 8;

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const SCALE_STEP = 0.5;
/** A press that moves further than this is a pan, not a click on a block. */
const DRAG_THRESHOLD_PX = 4;

type ContentBox = { left: number; top: number; width: number; height: number };
type Point = { x: number; y: number };

interface ForensicsMagnifierProps {
  asset: LearnAsset;
  imageSrc: string;
  /** Called whenever the hovered block changes, including with null on pointer-leave. */
  onCellChange?: (cell: LearnCell | null) => void;
  /** Called whenever a block is clicked, to be pinned by the caller. */
  onCellClick?: (cell: LearnCell) => void;
  /** The currently pinned block, if any — drawn as a green outline on the image. */
  pinnedCell?: LearnCell | null;
  /** Which signal's grid to outline/read out — the toggle buttons live in the caller now.
   *  null means a whole-file view (C2PA / metadata): no blocks are outlined. */
  activeSignal: LearnSignal | null;
  stats: { ela: GridStats; noise: GridStats; edges: GridStats };
}

/** Keep the zoomed photo covering the area it fills at 100%, so panning never
 *  drags empty space into view. */
function clampPan(pan: Point, fit: ContentBox, scale: number): Point {
  const maxX = (fit.width * (scale - 1)) / 2;
  const maxY = (fit.height * (scale - 1)) / 2;
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}

export const ForensicsMagnifier: React.FC<ForensicsMagnifierProps> = ({
  asset,
  imageSrc,
  onCellChange,
  onCellClick,
  pinnedCell,
  activeSignal,
  stats,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  /** Where the photo sits at 100%, fitted inside the viewport. */
  const [contentBox, setContentBox] = useState<ContentBox | null>(null);
  const [lensPos, setLensPos] = useState<Point | null>(null);
  const [cell, setCell] = useState<LearnCell | null>(null);
  const [scale, setScale] = useState(MIN_SCALE);
  const [rawPan, setRawPan] = useState<Point>({ x: 0, y: 0 });
  const press = useRef<{ start: Point; last: Point; dragged: boolean } | null>(
    null,
  );
  const [panning, setPanning] = useState(false);

  const activeGrid = activeSignal ? gridForSignal(asset, activeSignal) : null;
  const activeStats = activeSignal ? stats[activeSignal] : null;

  const outlierBlocks = useMemo(() => {
    const blocks: { row: number; col: number; direction: OutlierDirection }[] =
      [];
    if (!activeGrid || !activeStats) return blocks;
    for (let r = 0; r < asset.rows; r++) {
      for (let c = 0; c < asset.cols; c++) {
        const detail = describeMeaningDetail(activeGrid, r, c, activeStats);
        if (detail.tone === "flagged") {
          blocks.push({
            row: r,
            col: c,
            direction: detail.value >= detail.localMedian ? "higher" : "lower",
          });
        }
      }
    }
    return blocks;
  }, [activeGrid, activeStats, asset.rows, asset.cols]);

  const measureContent = useCallback(() => {
    const viewport = viewportRef.current;
    const img = imgRef.current;
    if (!viewport || !img || !img.naturalWidth || !img.naturalHeight) {
      setContentBox(null);
      return;
    }
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const fit = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
    const width = img.naturalWidth * fit;
    const height = img.naturalHeight * fit;
    setContentBox({
      left: (vw - width) / 2,
      top: (vh - height) / 2,
      width,
      height,
    });
  }, []);

  useLayoutEffect(() => {
    measureContent();
  }, [imageSrc, measureContent]);

  useEffect(() => {
    onCellChange?.(cell);
  }, [cell, onCellChange]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const ro = new ResizeObserver(() => measureContent());
    ro.observe(viewport);
    return () => ro.disconnect();
  }, [measureContent]);

  const pan = contentBox ? clampPan(rawPan, contentBox, scale) : rawPan;

  /** Where the photo is drawn right now: the fitted box, zoomed about its
   *  centre and then panned. Everything on top of the photo is placed in it. */
  const view: ContentBox | null = contentBox && {
    left: contentBox.left - (contentBox.width * (scale - 1)) / 2 + pan.x,
    top: contentBox.top - (contentBox.height * (scale - 1)) / 2 + pan.y,
    width: contentBox.width * scale,
    height: contentBox.height * scale,
  };
  const blockW = view ? view.width / asset.cols : 0;
  const blockH = view ? view.height / asset.rows : 0;
  const showLens = blockW > 0 && blockW < LENS_HIDE_BLOCK_PX;
  const lensZoom = blockW > 0 ? Math.max(1, LENS_BLOCK_PX / blockW) : 1;

  const zoomTo = (next: number) => {
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, next));
    // Keep the point at the centre of the view where it is.
    setRawPan({
      x: (pan.x * clamped) / scale,
      y: (pan.y * clamped) / scale,
    });
    setScale(clamped);
  };

  // When a block is pinned off-screen while zoomed in (for example from the
  // table's "row, col" link), bring it into the middle of the view.
  useEffect(() => {
    if (!pinnedCell || !contentBox || scale === MIN_SCALE) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const w = (contentBox.width * scale) / asset.cols;
    const h = (contentBox.height * scale) / asset.rows;
    setRawPan((current) => {
      const p = clampPan(current, contentBox, scale);
      const left = contentBox.left - (contentBox.width * (scale - 1)) / 2 + p.x;
      const top = contentBox.top - (contentBox.height * (scale - 1)) / 2 + p.y;
      const cx = left + (pinnedCell.col + 0.5) * w;
      const cy = top + (pinnedCell.row + 0.5) * h;
      const visible =
        cx >= 0 &&
        cx <= viewport.clientWidth &&
        cy >= 0 &&
        cy <= viewport.clientHeight;
      if (visible) return current;
      return {
        x: p.x + viewport.clientWidth / 2 - cx,
        y: p.y + viewport.clientHeight / 2 - cy,
      };
    });
    // Only when a different block is pinned, not on every zoom or pan.
  }, [pinnedCell]);

  /** The block under a viewport point, or null when the point is off the photo. */
  const cellAt = (px: number, py: number): LearnCell | null => {
    if (!view) return null;
    const nx = (px - view.left) / view.width;
    const ny = (py - view.top) / view.height;
    if (nx < 0 || nx >= 1 || ny < 0 || ny >= 1) return null;
    const col = Math.min(
      asset.cols - 1,
      Math.max(0, Math.floor(nx * asset.cols)),
    );
    const row = Math.min(
      asset.rows - 1,
      Math.max(0, Math.floor(ny * asset.rows)),
    );
    return {
      row,
      col,
      ela: asset.ela_grid[row][col],
      noise: asset.noise_grid[row][col],
      edges: asset.edge_grid[row][col],
    };
  };

  const viewportPoint = (e: React.PointerEvent | React.MouseEvent): Point => {
    const rect = viewportRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (scale === MIN_SCALE) return;
    const point = { x: e.clientX, y: e.clientY };
    press.current = { start: point, last: point, dragged: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!viewportRef.current || !view) return;

    const current = press.current;
    if (current) {
      const moved = Math.hypot(
        e.clientX - current.start.x,
        e.clientY - current.start.y,
      );
      if (!current.dragged && moved > DRAG_THRESHOLD_PX) {
        current.dragged = true;
        setPanning(true);
        viewportRef.current.setPointerCapture?.(e.pointerId);
      }
      if (current.dragged) {
        const dx = e.clientX - current.last.x;
        const dy = e.clientY - current.last.y;
        current.last = { x: e.clientX, y: e.clientY };
        setRawPan(
          clampPan({ x: pan.x + dx, y: pan.y + dy }, contentBox!, scale),
        );
        setLensPos(null);
        setCell(null);
        return;
      }
    }

    const { x: px, y: py } = viewportPoint(e);
    const hovered = cellAt(px, py);
    setCell(hovered);
    // Lens follows the raw cursor position, clamped so it never sits outside the photo.
    setLensPos(
      hovered
        ? {
            x: Math.min(view.left + view.width, Math.max(view.left, px)),
            y: Math.min(view.top + view.height, Math.max(view.top, py)),
          }
        : null,
    );
  };

  const endPress = () => {
    setPanning(false);
    // Leave the press in place until the click that follows it has been seen.
    setTimeout(() => {
      press.current = null;
    }, 0);
  };

  const onPointerLeave = () => {
    if (press.current?.dragged) return;
    setLensPos(null);
    setCell(null);
  };

  const onViewportClick = (e: React.MouseEvent) => {
    if (press.current?.dragged) return;
    if (!viewportRef.current) return;
    const { x, y } = viewportPoint(e);
    const clicked = cellAt(x, y);
    if (clicked) onCellClick?.(clicked);
  };

  const blockBox = (row: number, col: number): React.CSSProperties =>
    view
      ? {
          left: view.left + col * blockW,
          top: view.top + row * blockH,
          width: blockW,
          height: blockH,
        }
      : {};

  const zoomed = scale > MIN_SCALE;

  return (
    <div className="forensics-magnifier">
      <div
        ref={viewportRef}
        className={`forensics-magnifier__viewport${
          zoomed ? " forensics-magnifier__viewport--zoomed" : ""
        }${panning ? " forensics-magnifier__viewport--panning" : ""}`}
        style={{ aspectRatio: `${asset.image_width} / ${asset.image_height}` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onPointerLeave={onPointerLeave}
        onClick={onViewportClick}
      >
        <img
          ref={imgRef}
          className="forensics-magnifier__img"
          src={imageSrc}
          alt="Teaching sample for forensic inspection"
          draggable={false}
          onLoad={measureContent}
          style={
            view
              ? {
                  left: view.left,
                  top: view.top,
                  width: view.width,
                  height: view.height,
                }
              : undefined
          }
        />
        {view &&
          outlierBlocks.map(({ row, col, direction }) => (
            <div
              key={`${row}-${col}`}
              className={`forensics-magnifier__outlier forensics-magnifier__outlier--${direction}`}
              style={blockBox(row, col)}
              aria-hidden="true"
            />
          ))}
        {view && pinnedCell && (
          <div
            className="forensics-magnifier__pin"
            style={blockBox(pinnedCell.row, pinnedCell.col)}
            aria-hidden="true"
          />
        )}
        {view && cell && !showLens && !panning && (
          <div
            className="forensics-magnifier__lens-target"
            style={blockBox(cell.row, cell.col)}
            aria-hidden="true"
          />
        )}
        {view && lensPos && showLens && (
          <MagnifierLens
            lensPos={lensPos}
            contentBox={view}
            imageSrc={imageSrc}
            rows={asset.rows}
            cols={asset.cols}
            outlierBlocks={outlierBlocks}
            pinnedCell={pinnedCell ?? null}
            hoverCell={cell}
            zoom={lensZoom}
          />
        )}
      </div>

      <div
        className="forensics-magnifier__controls"
        role="group"
        aria-label="Zoom controls"
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => zoomTo(scale - SCALE_STEP)}
          disabled={scale <= MIN_SCALE}
          aria-label="Zoom out"
        >
          −
        </Button>
        <span className="forensics-magnifier__zoom-level" aria-live="polite">
          {Math.round(scale * 100)}%
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => zoomTo(scale + SCALE_STEP)}
          disabled={scale >= MAX_SCALE}
          aria-label="Zoom in"
        >
          +
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => zoomTo(MIN_SCALE)}
          disabled={scale <= MIN_SCALE}
        >
          Reset
        </Button>
      </div>

      {activeSignal === null ? (
        <p className="forensics-magnifier__outlier-hint">
          Content credentials (C2PA) and metadata describe the whole file, not
          individual areas, so no blocks are outlined in this view.
        </p>
      ) : (
        <p className="forensics-magnifier__outlier-hint">
          Outlined blocks are flagged for{" "}
          <strong>{LEARN_SIGNAL_LABELS[activeSignal]}</strong> (
          {outlierBlocks.length} of {asset.rows * asset.cols} blocks) —{" "}
          <span className="forensics-magnifier__outlier-legend forensics-magnifier__outlier-legend--higher">
            red
          </span>{" "}
          where the area is higher than its neighbors,{" "}
          <span className="forensics-magnifier__outlier-legend forensics-magnifier__outlier-legend--lower">
            blue
          </span>{" "}
          where it's lower. Click any block to see why.
          {zoomed && " Drag the photo to move around."}
        </p>
      )}
    </div>
  );
};

interface MagnifierLensProps {
  lensPos: { x: number; y: number };
  contentBox: ContentBox;
  imageSrc: string;
  rows: number;
  cols: number;
  outlierBlocks: { row: number; col: number; direction: OutlierDirection }[];
  pinnedCell: LearnCell | null;
  hoverCell: LearnCell | null;
  zoom: number;
}

/** A circle that shows the photo enlarged around the cursor, with the same block
 *  outlines as the main view, and the block a click would select outlined. */
const MagnifierLens: React.FC<MagnifierLensProps> = ({
  lensPos,
  contentBox,
  imageSrc,
  rows,
  cols,
  outlierBlocks,
  pinnedCell,
  hoverCell,
  zoom,
}) => {
  // Block size inside the lens, in lens pixels.
  const blockW = (contentBox.width / cols) * zoom;
  const blockH = (contentBox.height / rows) * zoom;
  // Where the photo's top-left corner sits inside the lens, so the point under
  // the cursor lands in the lens centre.
  const originX = LENS_SIZE / 2 - (lensPos.x - contentBox.left) * zoom;
  const originY = LENS_SIZE / 2 - (lensPos.y - contentBox.top) * zoom;

  // Only draw the blocks that fall inside the lens.
  const colMin = Math.floor(-originX / blockW) - 1;
  const colMax = Math.ceil((LENS_SIZE - originX) / blockW) + 1;
  const rowMin = Math.floor(-originY / blockH) - 1;
  const rowMax = Math.ceil((LENS_SIZE - originY) / blockH) + 1;
  const inLens = (row: number, col: number) =>
    col >= colMin && col <= colMax && row >= rowMin && row <= rowMax;

  const boxStyle = (row: number, col: number): React.CSSProperties => ({
    left: originX + col * blockW,
    top: originY + row * blockH,
    width: blockW,
    height: blockH,
  });

  return (
    <div
      className="forensics-magnifier__lens"
      style={{
        left: lensPos.x - LENS_SIZE / 2,
        top: lensPos.y - LENS_SIZE / 2,
        width: LENS_SIZE,
        height: LENS_SIZE,
      }}
      aria-hidden="true"
    >
      <img
        className="forensics-magnifier__lens-img"
        src={imageSrc}
        alt=""
        draggable={false}
        style={{
          left: originX,
          top: originY,
          width: contentBox.width * zoom,
          height: contentBox.height * zoom,
        }}
      />
      {outlierBlocks
        .filter(({ row, col }) => inLens(row, col))
        .map(({ row, col, direction }) => (
          <div
            key={`${row}-${col}`}
            className={`forensics-magnifier__outlier forensics-magnifier__outlier--${direction}`}
            style={boxStyle(row, col)}
          />
        ))}
      {pinnedCell && inLens(pinnedCell.row, pinnedCell.col) && (
        <div
          className="forensics-magnifier__pin"
          style={boxStyle(pinnedCell.row, pinnedCell.col)}
        />
      )}
      {hoverCell && (
        <div
          className="forensics-magnifier__lens-target"
          style={boxStyle(hoverCell.row, hoverCell.col)}
        />
      )}
    </div>
  );
};
