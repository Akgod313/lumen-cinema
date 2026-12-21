import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileUp, Undo2, Scan, ZoomIn, ZoomOut } from "lucide-react";
import { api, message } from "@/lib/api";
import { formats, films } from "@/lib/catalog";
import { detect, makePlan, type Edge, type Mark } from "@/lib/planReader";
import { planSize, planError } from "@/lib/seatPlan";
import type { Hall } from "@/server/schema";
import { Modal, Notice, Select } from "../UI";
import { Theatre } from "../theatre/Theatre";

type Source = {
  gray: Uint8Array;
  width: number;
  height: number;
  image: string;
};
async function readPlan(file: File): Promise<Source> {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    file.size > 10 * 1024 * 1024
  )
    throw Error("Choose a PNG, JPEG or WebP up to 10 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width < 48 || bitmap.height < 48)
      throw Error("The diagram is too small. Use a higher resolution image.");
    const scale = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas"),
      width = (canvas.width = Math.round(bitmap.width * scale)),
      height = (canvas.height = Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++)
      gray[i] = Math.round(
        data[4 * i] * 0.299 + data[4 * i + 1] * 0.587 + data[4 * i + 2] * 0.114,
      );
    return { gray, width, height, image: canvas.toDataURL() };
  } finally {
    bitmap.close();
  }
}

export function ImportHall({
  close,
  companyId,
}: {
  companyId: string;
  close: () => void;
}) {
  const [source, setSource] = useState<Source>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [marks, setMarks] = useState<Mark[]>([]),
    [pitch, setPitch] = useState(16),
    [edge, setEdge] = useState<Edge>("Bottom"),
    [threshold, setThreshold] = useState(226);
  const [zoom, setZoom] = useState(false),
    [mode, setMode] = useState<"review" | "preview">("review");
  const [history, setHistory] = useState<Mark[][]>([]);
  const [format, setFormat] = useState<Hall["format"]>("2D"),
    [name, setName] = useState(""),
    [price, setPrice] = useState("350");
  const fileInput = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<string[]>([]),
    [seat, focus] = useState<string | null>(null);
  const layout = useMemo(
    () => makePlan(marks, pitch, edge),
    [marks, pitch, edge],
  );
  const hall = useMemo<Hall>(() => {
    const { rows, cols } = planSize(layout);
    return {
      name: "Preview",
      id: "preview",
      rotation: 0,
      price: 350,
      format,
      rows,
      cols,
      layout,
    };
  }, [layout, format]);
  const problem =
    pitch < 3
      ? "Choose a seat spacing of at least 3 px."
      : marks.length
        ? planError(hall)
        : "No seats detected. Adjust the contrast or tap the plan to mark seats.";
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      api.admin.add.mutate({
        companyId,
        name,
        format,
        price: Number(price),
        rows: hall.rows,
        cols: hall.cols,
        layout,
      }),
    onSuccess: async () => {
      await Promise.all(
        ["overview", "program"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      close();
    },
  });
  function scan(src: Source, t: number, side: Edge) {
    const { gray, width, height } = src;
    const sideways = side === "Left" || side === "Right";
    const input = sideways
      ? gray.map((_, i) => gray[(i % height) * width + Math.floor(i / height)])
      : gray;
    const result = detect(
      input,
      sideways ? height : width,
      sideways ? width : height,
      t,
    );
    setMarks(
      sideways
        ? result.marks.map(({ x, y }) => ({ x: y, y: x }))
        : result.marks,
    );
    setPitch(result.pitch || Math.max(5, width / 32));
    setHistory([]);
    setThreshold(t);
    setError("");
  }
  async function upload(file?: File) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const src = await readPlan(file);
      scan(src, 226, edge);
      setSource(src);
      setZoom(false);
    } catch (err) {
      setError(
        err instanceof Error && err.name === "Error"
          ? err.message
          : "Could not read this image. Try a different PNG or JPEG.",
      );
    } finally {
      setBusy(false);
    }
  }
  function changeMark(point: Mark) {
    const remove = marks.findIndex(
      (p) => Math.hypot(p.x - point.x, p.y - point.y) < pitch * 0.52,
    );
    if (remove < 0 && marks.length >= 560) {
      setError("A hall can contain up to 560 seats.");
      return;
    }
    setError("");
    setHistory((prev) => [...prev.slice(-49), marks]);
    setMarks(
      remove < 0 ? [...marks, point] : marks.filter((_, i) => i !== remove),
    );
  }
  return (
    <Modal
      wide
      title="Import seating plan"
      close={() => {
        if (!create.isPending) close();
      }}
    >
      <div className="import-hall">
        <div className="eyebrow">
          Cinema halls ·{" "}
          {!source ? "01 / 03" : mode === "review" ? "02 / 03" : "03 / 03"}
        </div>
        <h2>
          {!source
            ? "Import seating plan"
            : mode === "review"
              ? "Review detected seats"
              : "Preview your hall"}
        </h2>
        <input
          type="file"
          hidden
          ref={fileInput}
          accept="image/png,image/jpeg,image/webp"
          aria-label="Seating plan image"
          disabled={busy}
          onChange={(e) => {
            void upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {!source ? (
          <>
            <p className="muted">
              Use a top-down drawing with one clear symbol per seat. Include the
              gaps between blocks. You can correct the result before creating a
              hall.
            </p>
            <button
              className="upload-zone"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void upload(e.dataTransfer.files[0]);
              }}
            >
              <FileUp size={32} />
              <strong>
                {busy ? "Reading plan…" : "Choose or drop a floor plan"}
              </strong>
              <span>PNG, JPEG or WebP · Up to 10 MB</span>
            </button>
            <p className="hint">
              The image stays in your browser. Only the reviewed seat
              coordinates and hall details are saved.
            </p>
          </>
        ) : mode === "review" ? (
          <>
            <div className="plan-tools">
              <label>
                Screen edge{" "}
                <Select
                  value={edge}
                  onChange={(e) => {
                    const next = e.target.value as Edge;
                    if (
                      ["Left", "Right"].includes(edge) !==
                        ["Left", "Right"].includes(next) &&
                      !history.length
                    )
                      scan(source, threshold, next);
                    setEdge(next);
                  }}
                >
                  {["Top", "Bottom", "Left", "Right"].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </Select>
              </label>
              <button className="secondary" onClick={() => setZoom(!zoom)}>
                {zoom ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
                {zoom ? "Fit" : "Enlarge"}
              </button>
              <button
                className="secondary"
                disabled={!history.length}
                onClick={() => {
                  setMarks(history.at(-1)!);
                  setHistory(history.slice(0, -1));
                }}
              >
                <Undo2 size={16} /> Undo
              </button>
              <button
                className="link"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
              >
                Replace image
              </button>
            </div>
            <p className="muted">
              Tap a dot to remove it or an empty spot to add a seat. Check the
              two ends of each row.
            </p>
            <div className="plan-scroll">
              <svg
                className="plan-image"
                style={{
                  minWidth: zoom
                    ? Math.max(980, source.width * 1.8)
                    : undefined,
                }}
                viewBox={"0 0 " + source.width + " " + source.height}
                aria-label="Original plan with detected seats"
                onClick={(e) => {
                  const box = e.currentTarget.getBoundingClientRect();
                  changeMark({
                    x: ((e.clientX - box.left) * source.width) / box.width,
                    y: ((e.clientY - box.top) * source.height) / box.height,
                  });
                }}
              >
                <image
                  href={source.image}
                  width={source.width}
                  height={source.height}
                />
                {marks.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r={pitch * 0.32}
                    strokeWidth={pitch * 0.085}
                  />
                ))}
              </svg>
            </div>
            <details>
              <summary>Detection settings</summary>
              <div className="plan-tools">
                <label>
                  Contrast{" "}
                  <Select
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                  >
                    <option value={165}>Strong lines</option>
                    <option value={210}>Medium</option>
                    <option value={226}>Fine lines</option>
                    <option value={240}>Faint lines</option>
                  </Select>
                </label>
                <button
                  className="secondary"
                  onClick={() => scan(source, threshold, edge)}
                >
                  <Scan size={16} /> Rescan
                </button>
                <label>
                  Seat spacing (px)
                  <input
                    type="number"
                    min={3}
                    max={400}
                    step="any"
                    value={Number(pitch.toFixed(2)) || ""}
                    onChange={(e) =>
                      setPitch(
                        Math.max(0, Math.min(400, Number(e.target.value))),
                      )
                    }
                  />
                </label>
              </div>
              <p className="hint">
                Rescanning replaces manual edits. Set spacing to the
                centre-to-centre distance between adjacent seats.
              </p>
            </details>
            <Notice>{problem}</Notice>
            <div className="plan-next">
              <strong className="mono" aria-live="polite">
                {marks.length} seats · {layout.length} rows
              </strong>
              <button
                className="primary"
                disabled={!!problem || busy}
                onClick={() => {
                  setSelected([]);
                  focus(null);
                  setMode("preview");
                }}
              >
                Preview 2D & 3D
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              {marks.length} seats · {layout.length} rows · Screen at the top.
              Test any seat below. Preview selections are never booked.
            </p>
            <Theatre
              hall={hall}
              movieId={films[2].id}
              selected={selected}
              taken={[]}
              preview={seat}
              focus={focus}
              toggle={(id, auto) => {
                if (selected.includes(id)) {
                  setSelected(selected.filter((s) => s !== id));
                  focus(null);
                } else if (selected.length < 10) {
                  setSelected([...selected, id]);
                  if (auto) focus(id);
                }
              }}
            />
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!create.isPending && !problem) create.mutate();
              }}
            >
              <div className="plan-fields">
                <label>
                  Hall name
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    minLength={2}
                    maxLength={55}
                    placeholder="Whitefield · Hall 7"
                  />
                </label>
                <label>
                  Screen format
                  <Select
                    value={format}
                    onChange={(e) =>
                      setFormat(e.target.value as Hall["format"])
                    }
                  >
                    {formats.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </Select>
                </label>
                <label>
                  Price per seat (₹)
                  <input
                    type="number"
                    required
                    value={price}
                    min={50}
                    max={5000}
                    onChange={(e) => setPrice(e.target.value)}
                  />
                </label>
              </div>
              <p className="hint">
                Creating this hall opens daily showtimes for all five films.
                Seat numbers start at the left as you face the screen. Heights
                and screen size are estimated.
              </p>
              <Notice>{message(create.error)}</Notice>
              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={create.isPending}
                  className="secondary"
                  onClick={() => setMode("review")}
                >
                  Edit plan
                </button>
                <button
                  className="primary"
                  disabled={create.isPending || !!problem}
                >
                  {create.isPending ? "Creating…" : "Create hall"}
                </button>
              </div>
            </form>
          </>
        )}
        <Notice>{error}</Notice>
      </div>
    </Modal>
  );
}
