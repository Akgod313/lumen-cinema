import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { api, message } from "@/lib/api";
import {
  allSeats,
  date,
  filmById,
  money,
  time as showTime,
  type Show,
} from "@/lib/catalog";
import {
  priceList,
  priceRange,
  rateKey,
  slots,
  showClock,
  weekdays,
  ruleError,
  type Rate,
} from "@/lib/pricing";
import type { Hall } from "@/server/schema";
import { Modal, Notice, Select } from "../UI";

function describe({ target, day, time }: Rate) {
  return [
    target === "*"
      ? "All seats"
      : target.length === 1
        ? "Row " + target
        : target,
    day === "*" ? "Every day" : day,
    time === "*" ? "All times" : time,
  ].join(" · ");
}
function validPrice(value: number) {
  return Number.isInteger(value) && value >= 50 && value <= 5000;
}
const blank: Rate = { target: "*", day: "*", time: "*", price: 0 };

export function PricingEditor({
  companyId,
  hall,
  shows,
  close,
}: {
  companyId: string;
  hall: Hall;
  shows: Show[];
  close: () => void;
}) {
  const client = useQueryClient();
  const version = hall.pricing?.version ?? 0;
  const [base, setBase] = useState(hall.price);
  const [rules, setRules] = useState<Rate[]>(hall.pricing?.rules ?? []);
  const [draft, setDraft] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [start, setStart] = useState(shows[0]?.start);
  const seats = allSeats(hall);
  const [sample, setSample] = useState(seats[0]);
  const prices =
    start && validPrice(base)
      ? priceList({ ...hall, price: base, pricing: { version, rules } }, start)
      : null;
  const row = draft.target[0];
  const specific = draft.day !== "*" && !weekdays.some((d) => d === draft.day);
  const duplicate = rules.some(
    (r) => rateKey(r) === rateKey(draft) && rateKey(r) !== editing,
  );
  const issue = duplicate
    ? "This rule already exists. Edit it below."
    : ruleError(
        hall,
        [draft],
        shows.map((s) => showClock(s.start).time),
      );
  const dirty =
    base !== hall.price ||
    JSON.stringify(rules) !== JSON.stringify(hall.pricing?.rules ?? []);
  const pending =
    editing !== null || draft.price !== 0 || rateKey(draft) !== rateKey(blank);
  const save = useMutation({
    mutationFn: () =>
      api.admin.setPricing.mutate({
        companyId,
        id: hall.id,
        price: base,
        version,
        rules,
      }),
    onSettled: async (_, error) => {
      await Promise.all(
        ["overview", "program", "availability"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      if (!error) close();
    },
  });
  function reset() {
    setDraft(blank);
    setEditing(null);
  }
  function apply() {
    if (issue || !validPrice(draft.price)) return;
    setRules(
      editing
        ? rules.map((r) => (rateKey(r) === editing ? draft : r))
        : [...rules, draft],
    );
    reset();
  }
  return (
    <Modal
      wide
      title="Seat pricing"
      close={() => {
        if (!save.isPending) close();
      }}
    >
      <h2>Seat pricing</h2>
      <p className="muted">
        {hall.name} · Times in IST · Flat ticket categories override seat rates
      </p>
      <fieldset className="form pricing-editor" disabled={save.isPending}>
        <div className="price-fields">
          <label>
            Default price (₹)
            <input
              type="number"
              min="50"
              max="5000"
              value={base || ""}
              onChange={(e) => setBase(Number(e.target.value))}
            />
          </label>
          <p className="hint">
            Use whole rupees from ₹50 to ₹5,000. Changes apply to new bookings
            only.
          </p>
        </div>
        <section className="price-rules">
          <h3>{editing ? "Edit price rule" : "Add a price rule"}</h3>
          <p className="hint">
            A seat rule overrides its row. A row rule overrides the hall. For
            the same seats, a date takes priority over a weekday, then every
            day. A specific time wins within each day.
          </p>
          <div className="price-fields">
            <label>
              Row
              <Select
                value={row}
                onChange={(e) => setDraft({ ...draft, target: e.target.value })}
              >
                <option value="*">All rows</option>
                {Array.from(new Set(seats.map((s) => s[0]))).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </Select>
            </label>
            <label>
              Seat
              <Select
                disabled={row === "*"}
                value={draft.target}
                onChange={(e) => setDraft({ ...draft, target: e.target.value })}
              >
                <option value={row}>All seats</option>
                {seats
                  .filter((s) => s[0] === row)
                  .map((s) => (
                    <option key={s}>{s}</option>
                  ))}
              </Select>
            </label>
            <label>
              Day
              <Select
                value={specific ? "date" : draft.day}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    day: e.target.value === "date" ? "" : e.target.value,
                  })
                }
              >
                <option value="*">Every day</option>
                <option value="date">Specific date</option>
                {weekdays.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
            </label>
            <label>
              Showtime
              <Select
                value={draft.time}
                onChange={(e) => setDraft({ ...draft, time: e.target.value })}
              >
                <option value="*">All times</option>
                {[
                  ...new Set([
                    ...slots,
                    ...shows.map((s) => showClock(s.start).time),
                    ...rules.map((r) => r.time).filter((t) => t !== "*"),
                  ]),
                ]
                  .sort()
                  .map((t) => (
                    <option key={t}>{t}</option>
                  ))}
              </Select>
            </label>
            {specific && (
              <label className="price-date">
                Date
                <input
                  type="date"
                  value={draft.day}
                  onChange={(e) => setDraft({ ...draft, day: e.target.value })}
                />
              </label>
            )}
            <label>
              Rule price (₹)
              <input
                type="number"
                min="50"
                max="5000"
                placeholder="Amount"
                value={draft.price || ""}
                onChange={(e) =>
                  setDraft({ ...draft, price: Number(e.target.value) })
                }
              />
            </label>
            <button
              className="secondary"
              disabled={
                !!issue ||
                !validPrice(draft.price) ||
                (!editing && rules.length >= 600)
              }
              onClick={apply}
            >
              {editing ? "Update rule" : "Add rule"}
            </button>
            {pending && (
              <button className="secondary" onClick={reset}>
                Discard rule
              </button>
            )}
          </div>
          {(pending || duplicate) && issue && <p className="hint">{issue}</p>}
          {!editing && rules.length >= 600 && (
            <p className="hint">
              Remove a rule to add another. This hall has 600 rules.
            </p>
          )}
          {rules.length > 0 && (
            <ul>
              {rules.map((r) => (
                <li key={rateKey(r)}>
                  <span>{describe(r)}</span>
                  <b className="mono">{money(r.price)}</b>
                  <button
                    className="icon-btn"
                    disabled={pending}
                    aria-label={"Edit " + describe(r)}
                    onClick={() => {
                      setEditing(rateKey(r));
                      setDraft(r);
                    }}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon-btn"
                    disabled={pending}
                    aria-label={"Remove " + describe(r)}
                    onClick={() => setRules(rules.filter((v) => v !== r))}
                  >
                    <Trash2 size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        {prices && (
          <section className="price-preview">
            <label>
              Preview show
              <Select
                value={start}
                onChange={(e) => setStart(Number(e.target.value))}
              >
                {shows.map((s) => (
                  <option key={s.id} value={s.start}>
                    {date(s.start)} · {showTime(s.start)} ·{" "}
                    {(s.film ?? filmById(s.movieId)).title}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Check seat
              <Select
                value={sample}
                onChange={(e) => setSample(e.target.value)}
              >
                {seats.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </label>
            <p className="mono">
              Hall {priceRange(prices)} · {sample}{" "}
              <b>{money(prices[sample])}</b>
            </p>
          </section>
        )}
        {pending && (
          <p className="hint">
            Add, update or discard the open rule before saving.
          </p>
        )}
        <Notice>{message(save.error)}</Notice>
        <div className="flex gap-3">
          <button className="secondary" onClick={close}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!dirty || pending || !validPrice(base)}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving…" : "Save prices"}
          </button>
        </div>
      </fieldset>
    </Modal>
  );
}
