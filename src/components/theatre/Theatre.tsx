import type { Prices } from "../../lib/pricing";
import { money } from "@/lib/catalog";
import { planSize, seatSlope, type Plan } from "../../lib/seatPlan";
import { useLayoutEffect, useRef, useEffect, useState, useMemo } from "react";
import {
  Plus,
  Minus,
  RotateCcw,
  Move3d,
  ScanEye,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Maximize,
  Minimize,
  RotateCw,
  View,
} from "lucide-react";
import type { Hall } from "@/server/schema";
import { rowName, label, aisleAfter, featured } from "@/lib/catalog";
import { roomGeometry, sightline } from "./layout";
import { TheatreScene } from "./scene";
type Props = {
  hall: Hall;
  prices?: Prices;
  movieId: string;
  artwork?: string;
  taken: string[];
  selected: string[];
  preview: string | null;
  toggle: (seat: string, openPreview?: boolean) => void;
  focus: (seat: string | null) => void;
};
export function Theatre(props: Props) {
  const { hall, movieId, preview, taken, selected, toggle, focus } = props;
  const [zoomMap, setZoomMap] = useState(false);
  const { prices } = props;
  const [map, setMap] = useState(false);
  const [auto, setAuto] = useState(true);
  const [latest, setLatest] = useState("");
  const [hint, showHint] = useState("");
  const [expanded, setExpanded] = useState(false);
  const viewer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    scene = useRef<TheatreScene | null>(null);
  const room = useMemo(() => roomGeometry(hall), [hall]);
  const seat = room.seats.find((s) => s.id === preview);
  const metrics = seat && sightline(room, seat);
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    drag: boolean;
  } | null>(null);
  const activeMap = map && !preview;
  useEffect(() => {
    if (activeMap) setExpanded(false);
  }, [activeMap]);
  const last = selected.includes(latest) ? latest : selected.at(-1);
  const compare = preview ? selected.indexOf(preview) : -1;
  function choose(id: string) {
    if (taken.includes(id)) return;
    if (!selected.includes(id) && selected.length < 10) setLatest(id);
    toggle(id, auto);
  }
  function leaveSeat() {
    focus(null);
  }
  function overview() {
    setMap(false);
    leaveSeat();
  }
  useEffect(() => {
    const node = canvas.current!;
    const art =
      movieId + (featured.some((f) => f.id === movieId) ? "-wide" : "");
    const stage = new TheatreScene(
      node,
      room,
      props.artwork ?? `/art/${art}.webp`,
    );
    scene.current = stage;
    const observer = new ResizeObserver(() => stage.resize());
    observer.observe(node);
    function zoom(e: WheelEvent) {
      e.preventDefault();
      stage.rig.zoom(e.deltaY > 0 ? 0.92 : 1.08);
      stage.invalidate();
    }
    node.addEventListener("wheel", zoom, { passive: false });
    return () => {
      observer.disconnect();
      node.removeEventListener("wheel", zoom);
      stage.dispose();
      scene.current = null;
    };
  }, [room, movieId, props.artwork]);
  useEffect(() => {
    const s = scene.current!;
    s.booked = new Set(taken);
    s.selected = new Set(selected);
    s.hover = "";
    showHint("");
    s.invalidate();
  }, [room, taken, selected]);
  useEffect(() => {
    showHint("");
    pointer.current = null;
    scene.current?.focus(preview);
    if (preview) {
      const el = viewer.current;
      const bounds = el?.getBoundingClientRect();
      if (
        el &&
        bounds &&
        (bounds.top < 0 || bounds.bottom > window.innerHeight)
      )
        el.scrollIntoView({ block: "center", behavior: "instant" });
      canvas.current?.focus({ preventScroll: true });
    }
  }, [room, preview]);
  useEffect(() => {
    if (!expanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [expanded]);
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const stage = scene.current!;
    const p = pointer.current;
    if (p) {
      if (p.id !== e.pointerId) return;
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      if (p.drag || Math.hypot(dx, dy) > 4) {
        p.drag = true;
        stage.rig.drag(dx, dy, e.currentTarget.clientWidth);
        p.x = e.clientX;
        p.y = e.clientY;
        stage.hover = "";
        showHint("");
        stage.invalidate();
      }
    } else {
      const over = stage.hit(e.nativeEvent.offsetX, e.nativeEvent.offsetY);
      const disabled = !!over && taken.includes(over.id);
      e.currentTarget.style.cursor = disabled
        ? "not-allowed"
        : over
          ? "pointer"
          : "grab";
      if (disabled) {
        if (stage.hover) {
          stage.hover = "";
          showHint("");
          stage.invalidate();
        }
        return;
      }
      if ((over?.id || "") !== stage.hover) {
        stage.hover = over?.id || "";
        showHint(
          over
            ? over.id +
                (prices ? " · " + money(prices[over.id]) : "") +
                (selected.includes(over.id)
                  ? " · Deselect"
                  : auto
                    ? " · See view"
                    : " · Select")
            : "",
        );
        stage.invalidate();
      }
    }
  }
  function control(factor: number) {
    const s = scene.current!;
    if (factor) s.rig.zoom(factor);
    else s.rig.reset();
    s.invalidate();
  }
  function rotate(left: boolean) {
    const s = scene.current!;
    s.hover = "";
    showHint("");
    s.turn((left ? 1 : -1) * (preview ? 1 : -1) * 45);
  }
  function cycle(n: number) {
    focus(selected[(compare + n + selected.length) % selected.length]);
  }
  return (
    <div
      className={"viewer panel" + (expanded ? " expanded" : "")}
      ref={viewer}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          if (expanded) setExpanded(false);
          else if (preview) leaveSeat();
        }
      }}
    >
      <div className="viewer-top">
        {preview ? (
          <div className="eyebrow">
            <ScanEye size={16} />
            Seat preview
          </div>
        ) : (
          <div className="switcher">
            <button aria-pressed={!map} onClick={() => setMap(false)}>
              <Move3d size={17} />
              360° view
            </button>
            <button aria-pressed={map} onClick={() => setMap(true)}>
              <LayoutGrid size={15} />
              Seat map
            </button>
          </div>
        )}
        {metrics ? (
          <div className="view-label" aria-live="polite">
            {metrics.distance.toFixed(1)} m · {metrics.angle.toFixed(0)}° off
            centre
          </div>
        ) : (
          <div className="legend">
            <span>Available</span>
            <span>Selected</span>
            <span>Unavailable</span>
          </div>
        )}
      </div>
      <div className="stage">
        <canvas
          ref={canvas}
          style={{ visibility: activeMap ? "hidden" : "visible" }}
          tabIndex={activeMap ? -1 : 0}
          aria-label={
            preview
              ? `360 degree view from seat ${preview}. Drag or use the arrow keys to look around. Home faces the screen.`
              : "3D auditorium. Drag or use the arrow keys to orbit 360 degrees. Pick seats here or use the keyboard-accessible seat map."
          }
          onKeyDown={(e) => {
            const s = scene.current!;
            switch (e.key) {
              case "ArrowLeft":
              case "ArrowRight":
                rotate(e.key === "ArrowLeft");
                break;
              case "ArrowUp":
              case "ArrowDown":
                s.rig.drag(0, e.key === "ArrowUp" ? 45 : -45);
                s.invalidate();
                break;
              case "+":
              case "=":
                control(1.15);
                break;
              case "-":
                control(0.87);
                break;
              case "Home":
                control(0);
                break;
              default:
                return;
            }
            e.preventDefault();
          }}
          onPointerDown={(e) => {
            if (e.isPrimary && e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId);
              pointer.current = {
                x: e.clientX,
                y: e.clientY,
                id: e.pointerId,
                drag: false,
              };
            }
          }}
          onPointerMove={move}
          onPointerLeave={(e) => {
            showHint("");
            if (scene.current) {
              scene.current.hover = "";
              e.currentTarget.style.cursor = "grab";
              scene.current.invalidate();
            }
          }}
          onPointerCancel={() => {
            pointer.current = null;
          }}
          onLostPointerCapture={(e) => {
            if (pointer.current?.id === e.pointerId) pointer.current = null;
          }}
          onPointerUp={(e) => {
            const p = pointer.current;
            if (!p || p.id !== e.pointerId) return;
            pointer.current = null;
            if (!p.drag && !preview) {
              const id = scene.current?.hit(
                e.nativeEvent.offsetX,
                e.nativeEvent.offsetY,
              )?.id;
              if (id && !taken.includes(id)) choose(id);
              showHint("");
            }
          }}
        />
        {map && (
          <div hidden={!activeMap}>
            <SeatMap
              prices={prices}
              zoom={zoomMap}
              hall={hall}
              taken={taken}
              selected={selected}
              toggle={choose}
            />
          </div>
        )}
        {!activeMap && (
          <>
            <div className="rotation-tools">
              <button
                aria-label="Turn left 45 degrees"
                title="Turn left 45°"
                onClick={() => rotate(true)}
              >
                <RotateCcw size={17} />
              </button>
              <button
                className="centre-view"
                onClick={() => control(0)}
                title="Reset camera"
              >
                <View size={16} />
                {preview ? "Face screen" : "Reset view"}
              </button>
              <button
                aria-label="Turn right 45 degrees"
                title="Turn right 45°"
                onClick={() => rotate(false)}
              >
                <RotateCw size={17} />
              </button>
            </div>
            <div className="zoom">
              <button
                aria-label={expanded ? "Exit expanded view" : "Expand view"}
                title={expanded ? "Exit expanded view" : "Expand view"}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
              </button>
              <button aria-label="Zoom in" onClick={() => control(1.15)}>
                <Plus size={18} />
              </button>
              <button aria-label="Zoom out" onClick={() => control(0.87)}>
                <Minus size={18} />
              </button>
            </div>
            {!!hint && <div className="seat-hint">{hint}</div>}
            {preview && (
              <div className="seat-hud">
                <strong className="mono" aria-live="polite">
                  Row {preview[0]} · Seat {preview.slice(1)}
                  {prices && " · " + money(prices[preview])}
                </strong>
                <button className="secondary" onClick={overview}>
                  Return to overview
                </button>
                <button className="primary" onClick={leaveSeat}>
                  <Check size={17} />
                  Confirm seat
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="viewer-foot">
        {preview ? (
          <>
            {selected.length > 1 ? (
              <div className="compare">
                <button
                  onClick={() => cycle(-1)}
                  aria-label="Preview previous selected seat"
                >
                  <ChevronLeft size={19} />
                </button>
                <span>
                  {preview} · {compare + 1} of {selected.length}
                </span>
                <button
                  onClick={() => cycle(1)}
                  aria-label="Preview next selected seat"
                >
                  <ChevronRight size={19} />
                </button>
              </div>
            ) : (
              <span className="drag-tip">
                <ScanEye size={17} />
                Drag to look around 360°
              </span>
            )}
            <div className="preview-options">
              <button className="secondary" onClick={() => toggle(preview)}>
                <X size={15} />
                Remove {preview}
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              role="switch"
              className="auto-preview"
              aria-checked={auto}
              onClick={() => setAuto(!auto)}
            >
              <span aria-hidden="true" />
              Preview on select
            </button>
            {activeMap && hall.layout ? (
              <button
                className="secondary map-zoom"
                aria-pressed={zoomMap}
                onClick={() => setZoomMap(!zoomMap)}
              >
                {zoomMap ? <Minimize size={15} /> : <Maximize size={15} />}
                {zoomMap ? "Fit map" : "Enlarge map"}
              </button>
            ) : last ? (
              <button className="direct-preview" onClick={() => focus(last)}>
                <ScanEye size={18} />
                View from {last}
              </button>
            ) : (
              <span>
                {activeMap
                  ? "Select a seat on the map"
                  : auto
                    ? "Drag to orbit · Pick a seat to see its view"
                    : "Drag to orbit · Pick seats to compare"}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
function SeatMap({
  prices,
  zoom,
  hall,
  taken,
  selected,
  toggle,
}: Pick<Props, "hall" | "taken" | "selected" | "toggle" | "prices"> & {
  zoom: boolean;
}) {
  if (hall.layout)
    return (
      <PlanMap
        prices={prices}
        zoom={zoom}
        layout={hall.layout}
        selected={selected}
        taken={taken}
        toggle={toggle}
      />
    );
  const gaps = aisleAfter(hall.cols);
  return (
    <div className="drawing-map">
      <div className="map-tools">
        <span className="mono">Screen</span>
      </div>
      <div className="seatmap">
        <div className="map-content">
          {Array.from({ length: hall.rows }, (_, r) => (
            <div className="map-row" key={r}>
              <span>{rowName(r)}</span>
              {Array.from({ length: hall.cols }, (_, c) => {
                const id = label(r, c);
                return (
                  <button
                    key={id}
                    style={{ marginLeft: gaps.includes(c) ? 18 : 0 }}
                    disabled={taken.includes(id)}
                    aria-label={"Seat " + id}
                    title={prices ? id + " · " + money(prices[id]) : id}
                    aria-description={prices ? money(prices[id]) : undefined}
                    aria-pressed={selected.includes(id)}
                    onClick={() => toggle(id)}
                  >
                    {c + 1}
                  </button>
                );
              })}
              <span>{rowName(r)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PlanMap({
  prices,
  zoom,
  layout,
  taken,
  selected,
  toggle,
}: Pick<Props, "taken" | "selected" | "toggle" | "prices"> & {
  layout: Plan;
  zoom: boolean;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = viewport.current!;
    const center = () => {
      if (node.clientWidth)
        node.scrollLeft = (node.scrollWidth - node.clientWidth) / 2;
    };
    center();
    node.scrollTop = 0;
    const observer = new ResizeObserver(center);
    observer.observe(node);
    return () => observer.disconnect();
  }, [zoom]);
  const { width, height } = planSize(layout);
  const w = width + 1.3,
    h = height + 1.3;
  return (
    <div className="drawing-map">
      <div className={"map-tools" + (zoom ? " enlarged" : "")}>
        <span className="mono">Screen</span>
      </div>
      <div className="map-window" ref={viewport}>
        <div
          className="map-sheet"
          style={{
            aspectRatio: w + "/" + h,
            width: zoom
              ? "max(160%, " + w * 40 + "px)"
              : "min(100%, " + (w / h) * 95 + "cqh)",
          }}
        >
          {layout.map((row, r) =>
            row.map(([x, y], c) => {
              const id = label(r, c);
              return (
                <button
                  key={id}
                  aria-label={"Seat " + id}
                  title={prices ? id + " · " + money(prices[id]) : id}
                  aria-description={prices ? money(prices[id]) : undefined}
                  disabled={taken.includes(id)}
                  aria-pressed={selected.includes(id)}
                  onClick={() => toggle(id)}
                  style={{
                    left: (x + 65) / w + "%",
                    top: (y + 65) / h + "%",
                    width: 83 / w + "%",
                    height: 76 / h + "%",
                    transform:
                      "translate(-50%,-50%) rotate(" +
                      seatSlope(row, c) +
                      "rad)",
                    fontSize: Math.min(14, Math.floor(350 / w)) + "px",
                  }}
                >
                  <span>{id}</span>
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}
