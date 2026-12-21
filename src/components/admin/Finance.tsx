import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Wallet,
  ShieldCheck,
} from "lucide-react";
import { api, message } from "@/lib/api";
import { date, time, money } from "@/lib/catalog";
import { showClock } from "@/lib/pricing";
import { csv, summary } from "@/lib/ledger";
import { Select, Spinner, Notice } from "../UI";

const day = 86400000;
export function Finance({ companyId }: { companyId: string }) {
  const [start, setStart] = useState(
      () => showClock(Date.now() - 29 * day).date,
    ),
    [end, setEnd] = useState(() => showClock(Date.now()).date);
  const [match, setMatch] = useState(""),
    [kind, setKind] = useState("");
  const from = Date.parse(start + "T00:00:00+05:30"),
    until = Date.parse(end + "T00:00:00+05:30") + day;
  const valid = from >= 0 && until > from && until - from <= 366 * day;
  const { data, error } = useQuery({
    queryKey: ["finance", companyId, from, until],
    queryFn: () => api.admin.finance.query({ companyId, from, until }),
    enabled: valid,
    retry: false,
    refetchInterval: 15000,
  });
  const query = match.trim().toLowerCase();
  const rows = (data ?? []).filter(
    (r) =>
      (!kind || kind === r.outcome) &&
      [r.title, r.hall, r.id, r.bookingId, r.method].some((s) =>
        s?.toLowerCase().includes(query),
      ),
  );
  const { sales, refunds, net, declines, exceptions } = summary(rows);
  function download() {
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv(rows)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "lumen-test-" + start + "-" + end + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <p className="muted mb-5">
        Test payments only · No money collected. Free demo reservations are
        excluded.
      </p>
      <div className="ledger-filter">
        <label>
          From · IST
          <input
            type="date"
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          Through · IST
          <input
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label>
          Activity
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All activity</option>
            <option value="sale">Sales</option>
            <option value="refund">Refunds</option>
            <option value="decline">Declines</option>
          </Select>
        </label>
        <label>
          Search
          <input
            type="search"
            value={match}
            placeholder="Booking, event or ID"
            onChange={(e) => setMatch(e.target.value)}
          />
        </label>
      </div>
      {!valid ? (
        <Notice>Choose a valid date range of up to 366 days.</Notice>
      ) : error ? (
        <Notice>{message(error)}</Notice>
      ) : !data ? (
        <Spinner />
      ) : (
        <>
          <section className="stats ledger-totals">
            <article className="panel">
              <span>
                <ArrowDownLeft size={18} />
                Test sales
              </span>
              <strong>{money(sales)}</strong>
            </article>
            <article className="panel">
              <span>
                <ArrowUpRight size={18} />
                Refunds
              </span>
              <strong>{money(refunds)}</strong>
            </article>
            <article className="panel">
              <span>
                <Wallet size={18} />
                Net test sales
              </span>
              <strong>
                {net < 0 ? "−" : ""}
                {money(Math.abs(net))}
              </strong>
            </article>
            <article className="panel">
              <span>
                <ShieldCheck size={18} />
                Declines
              </span>
              <strong>{declines}</strong>
            </article>
          </section>
          <section className="panel table-panel">
            <div className="table-heading">
              <div>
                <h2>Transactions</h2>
                <p className="muted">
                  {rows.length} {rows.length === 1 ? "result" : "results"} ·
                  Totals follow filters
                </p>
              </div>
              <button
                className="secondary"
                onClick={download}
                disabled={!rows.length}
              >
                <Download size={16} />
                Export CSV
              </button>
            </div>
            {rows.length ? (
              <>
                <p className="ledger-check">
                  {exceptions
                    ? exceptions +
                      " entries need review. Compare each booking with the seat register."
                    : "All entries match the current seat register."}
                </p>
                <div className="overflow-x-auto">
                  <table className="ledger">
                    <thead>
                      <tr>
                        {[
                          "Activity · IST",
                          "Event",
                          "Reference",
                          "Method",
                          "Amount",
                          "Check",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <b className={"entry-" + r.outcome}>{r.outcome}</b>
                            <small>
                              {date(r.at, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}{" "}
                              · {time(r.at)}
                            </small>
                          </td>
                          <td>
                            {r.title}
                            <small>{r.hall}</small>
                          </td>
                          <td>
                            {r.bookingId ?? "No booking"}
                            <small>
                              <code>{r.id}</code>
                            </small>
                          </td>
                          <td>{r.method}</td>
                          <td>
                            {r.outcome === "refund" ? "−" : ""}
                            {money(r.amount)}
                            {r.outcome === "decline" && (
                              <small>Attempt only</small>
                            )}
                          </td>
                          <td>{r.matched ? "Matched" : "Review"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="empty">
                {data.length
                  ? "No entries match these filters."
                  : "No test payments in this period. Hold seats and choose Test payment at checkout to try it."}
              </p>
            )}
          </section>
        </>
      )}
    </>
  );
}
