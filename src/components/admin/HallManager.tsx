import { PricingEditor } from "./PricingEditor";
import { ImportHall } from "./ImportHall";
import { capacity } from "@/lib/seatPlan";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, FileUp } from "lucide-react";
import { api, message, type Result } from "@/lib/api";
import { money, formats } from "@/lib/catalog";
import type { Hall } from "@/server/schema";
import { Modal, Notice, Select } from "../UI";

export function HallManager({
  data,
  companyId,
}: {
  companyId: string;
  data: Result["admin"]["overview"];
}) {
  const [pricing, setPricing] = useState<Hall | null>(null);
  const [importing, setImporting] = useState(false);
  const [target, setTarget] = useState<Hall | "new" | null>(null);
  const [cols, columns] = useState(12),
    [rows, changeRows] = useState(8);
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: async (form: FormData) => {
      if (target === "new")
        await api.admin.add.mutate({
          companyId,
          rows,
          cols,
          format: form.get("format") as Hall["format"],
          name: String(form.get("name")),
          price: Number(form.get("price")),
        });
      else if (target)
        await api.admin.remove.mutate({ companyId, id: target.id });
    },
    onSuccess: async () => {
      await Promise.all(
        ["overview", "program"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      setTarget(null);
    },
  });
  const open = (target: Hall | "new" | null) => {
    if (action.isPending) return;
    action.reset();
    setTarget(target);
  };
  return (
    <>
      <div className="section-head">
        <h1>
          Cinema halls <span className="mono">{data.rooms.length}</span>
        </h1>
        <div className="hall-actions">
          <button className="secondary" onClick={() => setImporting(true)}>
            <FileUp size={17} /> Import plan
          </button>
          <button className="primary" onClick={() => open("new")}>
            <Plus size={19} />
            Add hall
          </button>
        </div>
      </div>
      {pricing && (
        <PricingEditor
          companyId={companyId}
          hall={pricing}
          shows={data.upcoming.filter((s) => s.hall.id === pricing.id)}
          close={() => setPricing(null)}
        />
      )}
      {importing && (
        <ImportHall companyId={companyId} close={() => setImporting(false)} />
      )}
      {!data.rooms.length && (
        <div className="biz-empty panel">
          <h2>Set up your first hall</h2>
          <p className="muted">
            Import a top-down plan for a custom layout, or add a hall with
            regular rows. Choose Events to schedule shows.
          </p>
        </div>
      )}
      <div className="hall-register panel">
        {data.rooms.map((h) => {
          const count = data.results
            .filter((r) => r.hallId === h.id)
            .reduce((n, r) => n + r.count, 0);
          return (
            <article className="hall-row" key={h.id}>
              <div>
                <h3>{h.name}</h3>
                <p className="muted mono">
                  {h.format} · {money(h.price)} default
                  {h.pricing?.rules.length
                    ? " · " +
                      h.pricing.rules.length +
                      (h.pricing.rules.length === 1 ? " rule" : " rules")
                    : ""}
                </p>
              </div>
              <div>
                <p className="mono">
                  {h.layout
                    ? h.rows + " rows · Imported"
                    : h.rows + " × " + h.cols}{" "}
                  · {capacity(h)} seats
                </p>
                <p className="hint">
                  {count
                    ? count + " tickets on record · Deletion locked"
                    : data.manualHalls.includes(h.id)
                      ? "Shows on record · Deletion locked"
                      : data.rooms.length === 1
                        ? "One hall must remain"
                        : "No tickets on record"}
                </p>
              </div>
              <div className="hall-actions">
                <button className="secondary" onClick={() => setPricing(h)}>
                  Set prices
                </button>
                <button
                  className="danger"
                  disabled={
                    count > 0 ||
                    data.rooms.length === 1 ||
                    data.manualHalls.includes(h.id)
                  }
                  onClick={() => open(h)}
                >
                  <Trash2 size={17} />
                  Delete hall
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {target && (
        <Modal
          title={target === "new" ? "Add hall" : "Delete hall"}
          close={() => open(null)}
        >
          <h2>
            {target === "new" ? "Add cinema hall" : "Delete cinema hall?"}
          </h2>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              action.mutate(new FormData(e.currentTarget));
            }}
          >
            {target === "new" ? (
              <>
                <label>
                  Hall name
                  <input
                    name="name"
                    placeholder="Whitefield · Hall 7"
                    required
                    minLength={2}
                    maxLength={55}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label>
                    Rows (3–14)
                    <input
                      type="number"
                      min="3"
                      max="14"
                      value={rows || ""}
                      onChange={(e) => changeRows(Number(e.target.value))}
                      required
                    />
                  </label>
                  <label>
                    Seats per row (4–20)
                    <input
                      type="number"
                      min="4"
                      max="20"
                      value={cols || ""}
                      onChange={(e) => columns(Number(e.target.value))}
                      required
                    />
                  </label>
                  <label>
                    Screen format
                    <Select name="format">
                      {formats.map((f) => (
                        <option key={f}>{f}</option>
                      ))}
                    </Select>
                  </label>
                  <label>
                    Price per seat (₹)
                    <input
                      name="price"
                      type="number"
                      defaultValue={350}
                      min="50"
                      max="5000"
                      required
                    />
                  </label>
                </div>
                <p className="muted text-sm">
                  {rows * cols} seats. Aisles and screen dimensions adjust
                  automatically. Schedule your programme under Events.
                </p>
              </>
            ) : (
              <p>
                Remove <b>{target.name}</b> and all its upcoming showtimes? This
                empty hall cannot be restored.
              </p>
            )}
            <Notice>{message(action.error)}</Notice>
            <div className="flex gap-3">
              <button
                type="button"
                className="secondary"
                disabled={action.isPending}
                onClick={() => open(null)}
              >
                Cancel
              </button>
              <button
                disabled={action.isPending}
                className={target === "new" ? "primary" : "danger flex-1"}
              >
                {action.isPending
                  ? "Saving…"
                  : target === "new"
                    ? "Create hall"
                    : "Delete hall"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
