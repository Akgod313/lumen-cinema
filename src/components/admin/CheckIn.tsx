import { useState, useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, ScanLine, CheckCircle2 } from "lucide-react";
import { api, message } from "@/lib/api";
import { date, time, filmById } from "@/lib/catalog";
import { Notice } from "../UI";

async function readQR(
  source: HTMLVideoElement | ImageBitmap,
  width: number,
  height: number,
) {
  const { default: decode } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1000 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decode(data.data, canvas.width, canvas.height, {
    inversionAttempts: "dontInvert",
  })?.data;
}
export function CheckIn({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, start] = useState(false),
    [typed, set] = useState(""),
    [problem, warn] = useState(""),
    [reading, busy] = useState(false);
  const inspect = useMutation({
    mutationFn: (code: string) =>
      api.admin.inspectPass.mutate({ companyId, code }),
  });
  const admit = useMutation({
    mutationFn: (code: string) => api.admin.admit.mutate({ companyId, code }),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: ["breakdown", companyId] }),
  });
  function reset() {
    admit.reset();
    inspect.reset();
    warn("");
    set("");
    start(false);
  }
  function check(raw: string) {
    reset();
    const code = raw
      .trim()
      .replace(/^LUMEN:/i, "")
      .toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(code)) {
      warn(
        "Use a Lumen QR pass or the 32-character manual entry code, not the booking ID.",
      );
      return;
    }
    inspect.mutate(code);
  }
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | undefined,
      stopped = false,
      timer: number | undefined;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    function fail() {
      if (!stopped) {
        start(false);
        warn(
          "Camera unavailable. Allow camera access, choose an image or enter the code.",
        );
      }
    }
    async function scan() {
      const v = video.current;
      if (stopped || !v) return;
      try {
        if (v.readyState >= 2 && v.videoWidth) {
          const value = await readQR(v, v.videoWidth, v.videoHeight);
          if (stopped) return;
          if (value) {
            stop();
            check(value);
            return;
          }
        }
        timer = window.setTimeout(scan, 200);
      } catch {
        fail();
      }
    }
    async function launch() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        await scan();
      } catch {
        fail();
      }
    }
    void launch();
    const hide = () => {
      if (document.hidden) start(false);
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      stopped = true;
      stop();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [camera]);
  async function photo(file: File) {
    reset();
    busy(true);
    try {
      if (file.size > 10000000) throw Error();
      const source = await createImageBitmap(file);
      try {
        const qr = await readQR(source, source.width, source.height);
        if (qr) check(qr);
        else warn("No QR detected. Use a clear image of the whole pass.");
      } finally {
        source.close();
      }
    } catch {
      warn("Choose a readable QR image under 10 MB.");
    } finally {
      busy(false);
    }
  }
  const review = inspect.data,
    t = review?.ticket,
    locked = reading || inspect.isPending || admit.isPending;
  return (
    <div className="gate-grid">
      <section className="panel gate-panel">
        <h2>
          <ScanLine size={22} />
          Validate a pass
        </h2>
        <p className="muted">
          Scan the QR from My tickets. The camera stays on this device. Review
          the booking before admitting the group.
        </p>
        {camera && (
          <video ref={video} playsInline muted aria-label="Ticket camera" />
        )}
        <div className="biz-actions">
          <button
            className="primary"
            disabled={locked}
            onClick={() => {
              reset();
              start(!camera);
            }}
          >
            <Camera size={18} />
            {camera ? "Stop camera" : "Start camera"}
          </button>
          <label className="secondary gate-file">
            <ImagePlus size={17} />
            Scan image
            <input
              type="file"
              accept="image/*"
              disabled={locked}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void photo(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            check(typed);
          }}
        >
          <label>
            Manual entry code
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              placeholder="From the guest’s entry pass"
              value={typed}
              disabled={locked || camera}
              onChange={(e) => {
                reset();
                set(e.target.value);
              }}
              maxLength={48}
              required
            />
          </label>
          <button
            className="secondary"
            disabled={locked || camera || !typed.trim()}
          >
            Check pass
          </button>
        </form>
        <Notice>{problem || message(inspect.error)}</Notice>
      </section>
      <section className="panel gate-panel" aria-live="polite">
        {admit.data ? (
          <>
            <h2 className="accent">
              <CheckCircle2 />
              Checked in
            </h2>
            <p>
              Booking {admit.data.bookingId} · {time(admit.data.checkedAt!)} IST
            </p>
            <b>Admitted {t?.seats.join(", ")}</b>
          </>
        ) : t && review ? (
          <>
            <h2>{t.film?.title ?? filmById(t.movieId).title}</h2>
            <p>
              {t.hall.name} · {date(t.start)} · {time(t.start)} IST
            </p>
            <p className="mono">{t.bookingId}</p>
            <b>
              {t.seats.join(", ")} · {t.category ?? "Standard"}
            </b>
            {review.status === "ready" ? (
              <>
                <p>
                  Check category eligibility and confirm the whole group is
                  present. This pass works once.
                </p>
                <button
                  className="primary"
                  disabled={admit.isPending || !!admit.error}
                  onClick={() => admit.mutate(inspect.variables!)}
                >
                  {admit.isPending
                    ? "Checking in…"
                    : "Admit group (" + t.seats.length + ")"}
                </button>
              </>
            ) : (
              <Notice>
                {review.status === "used"
                  ? "Already checked in at " +
                    time(t.checkedAt!) +
                    " IST. Do not admit again."
                  : review.status === "early"
                    ? "Entry opens " +
                      date(review.opens) +
                      " at " +
                      time(review.opens) +
                      " IST."
                    : "This show has ended."}
              </Notice>
            )}
            <Notice>{message(admit.error)}</Notice>
          </>
        ) : (
          <>
            <h2>{locked ? "Reading pass…" : "Ready to scan"}</h2>
            <p className="muted">
              Entry opens one hour before showtime and closes when the show
              ends. Only passes for this workspace are accepted.
            </p>
          </>
        )}
        {(review || inspect.error) && (
          <button className="secondary" disabled={locked} onClick={reset}>
            Next pass
          </button>
        )}
      </section>
    </div>
  );
}
