import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Armchair, Plus, Trash2 } from "lucide-react";
import { api, message, type Result } from "@/lib/api";
import { money, formats } from "@/lib/catalog";
import type { Hall } from "@/server/schema";
import { Modal, Notice, Select } from "../UI";

export function HallManager({ data }: { data: Result["admin"]["overview"] }) {
  const [target, setTarget] = useState<Hall | "new" | null>(null);
  const [cols, columns] = useState(12),
    [rows, changeRows] = useState(8);
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: async (form: FormData) => {
      if (target === "new")
        await api.admin.add.mutate({
          rows,
          cols,
          format: form.get("format") as Hall["format"],
          name: String(form.get("name")),
          price: Number(form.get("price")),
        });
      else if (target) await api.admin.remove.mutate({ id: target.id });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["overview"] });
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
        <h2>{data.rooms.length} cinema halls</h2>
        <button className="primary" onClick={() => open("new")}>
          <Plus size={19} />
          Add hall
        </button>
      </div>
      <div className="hall-grid">
        {data.rooms.map((h) => {
          const count = data.results
            .filter((r) => r.hallId === h.id)
            .reduce((n, r) => n + r.count, 0);
          return (
            <article className="room-card panel" key={h.id}>
              <div className="flex justify-between items-center mb-5">
                <Armchair className="accent" />
                <span className="muted">
                  {h.format} · {money(h.price)}
                </span>
              </div>
              <h3>{h.name}</h3>
              <p className="muted my-2">
                {h.rows} rows × {h.cols} seats · {h.rows * h.cols} total
              </p>
              <p className="hint">
                {count
                  ? count + " tickets on record · Deletion locked"
                  : data.rooms.length === 1
                    ? "One hall must remain"
                    : "No tickets on record"}
              </p>
              <button
                className="danger mt-6"
                disabled={count > 0 || data.rooms.length === 1}
                onClick={() => open(h)}
              >
                <Trash2 size={17} />
                Delete hall
              </button>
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
                  automatically. All five films are scheduled once daily.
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
