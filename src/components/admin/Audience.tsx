import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Gift, Repeat2, Star, UsersRound } from "lucide-react";
import { api, message } from "@/lib/api";
import { topics } from "@/lib/engagement";
import { date } from "@/lib/catalog";
import { Notice, Spinner, Modal } from "../UI";
import { CopyValue, type Workspace } from "./Workspace";

export function Audience({ workspace: w }: { workspace: Workspace }) {
  const companyId = w.id;
  const { data, error } = useQuery({
    queryKey: ["audience", companyId],
    queryFn: () => api.admin.audience.query({ companyId }),
    refetchInterval: 30000,
  });
  if (error) return <Notice>{message(error)}</Notice>;
  if (!data) return <Spinner />;
  const metrics = [
    { icon: UsersRound, label: "Attending accounts", value: data.customers },
    { icon: Repeat2, label: "Returning accounts", value: data.repeat },
    {
      icon: Star,
      label: "Average rating",
      value:
        data.average === null ? "—" : Number(data.average).toFixed(1) + " / 5",
    },
    { icon: Bell, label: "Waitlist entries", value: data.waiting },
  ];
  return (
    <>
      <p className="muted mb-5">
        All completed shows · {data.visits} checked-in{" "}
        {data.visits === 1 ? "booking" : "bookings"}. Waitlists cover upcoming
        shows.
      </p>
      <section className="stats">
        {metrics.map((m) => (
          <article key={m.label} className="panel">
            <span>
              <m.icon size={18} />
              {m.label}
            </span>
            <strong>{m.value}</strong>
          </article>
        ))}
      </section>
      <div className="audience-grid">
        <section className="panel identity-section">
          <h2>What shaped each rating</h2>
          <p className="muted">
            {data.reviews
              ? data.reviews +
                (data.reviews === 1
                  ? " verified rating"
                  : " verified ratings") +
                " · One topic per response"
              : "Feedback appears here after a checked-in customer rates a completed show."}
          </p>
          {topics.map((topic) => {
            const value =
              data[
                topic.toLowerCase() as
                  "seats" | "sound" | "cleanliness" | "service" | "show"
              ];
            return (
              <div key={topic} className="topic-bar">
                <span>{topic}</span>
                <progress value={value} max={Math.max(1, data.reviews)} />
                <b>{value}</b>
              </div>
            );
          })}
          <p className="hint">
            A returning account attended at least two different showtimes. A
            group booking counts as one account.
          </p>
        </section>
        {w.role === "owner" && <Gifts companyId={companyId} />}
      </div>
    </>
  );
}
function Gifts({ companyId }: { companyId: string }) {
  const [percent, set] = useState(20),
    [cancel, choose] = useState("");
  const client = useQueryClient(),
    queryKey = ["gifts", companyId];
  const { data, error } = useQuery({
    queryKey,
    queryFn: () => api.business.gifts.query({ companyId }),
    refetchInterval: 30000,
  });
  const issue = useMutation({
    mutationFn: () => api.business.issueGift.mutate({ companyId, percent }),
    onSuccess: () => client.invalidateQueries({ queryKey }),
  });
  const revoke = useMutation({
    mutationFn: () => api.business.voidGift.mutate({ companyId, code: cancel }),
    onSuccess: async () => {
      choose("");
      issue.reset();
      await client.invalidateQueries({ queryKey });
    },
  });
  return (
    <section className="panel identity-section">
      <h2>Gift vouchers</h2>
      <p className="muted">
        Each code discounts one booking here. Share it privately. Anyone with
        the code can redeem it. Cancellation restores it. No cash value.
      </p>
      <form
        className="gift-form"
        onSubmit={(e) => {
          e.preventDefault();
          issue.mutate();
        }}
      >
        <label>
          Discount (%)
          <input
            required
            min="1"
            max="90"
            type="number"
            value={percent || ""}
            onChange={(e) => set(Number(e.target.value))}
          />
        </label>
        <button className="primary" disabled={issue.isPending}>
          <Gift size={16} />
          {issue.isPending ? "Creating…" : "Create voucher"}
        </button>
      </form>
      <Notice>{message(issue.error || error)}</Notice>
      {issue.isSuccess && (
        <span role="status">Voucher created. Copy it below.</span>
      )}
      {data?.map((g) => (
        <div key={g.code} className="gift-row">
          <div className="biz-actions">
            <b>{g.percent}% off</b>
            <small>
              {date(g.issued)} ·{" "}
              {g.voided ? "Revoked" : g.used ? "Redeemed" : "Available"}
            </small>
            {!g.used && !g.voided && (
              <button
                className="link"
                onClick={() => {
                  revoke.reset();
                  choose(g.code);
                }}
              >
                Revoke
              </button>
            )}
          </div>
          {g.used || g.voided ? (
            <small>Ending in {g.code.slice(-6)}</small>
          ) : (
            <CopyValue
              value={g.code}
              label={"Voucher ending in " + g.code.slice(-6)}
            />
          )}
        </div>
      ))}
      {cancel && (
        <Modal title="Revoke voucher" close={() => choose("")}>
          <div className="form">
            <h2>Revoke voucher?</h2>
            <p>
              This will permanently disable the voucher ending in{" "}
              {cancel.slice(-6)}.
            </p>
            <Notice>{message(revoke.error)}</Notice>
            <button
              className="danger"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate()}
            >
              Revoke voucher
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
