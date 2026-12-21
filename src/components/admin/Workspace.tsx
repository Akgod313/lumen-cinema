import { venuePath } from "@/lib/brand";
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Building2,
  Copy,
  Globe,
  KeyRound,
  LockKeyhole,
  Plus,
  UserPlus,
} from "lucide-react";
import { api, message, type Result } from "@/lib/api";
import { Modal, Notice, Select, Spinner } from "../UI";

export type Workspace = Result["business"]["list"][number];
type AccessForm = "Create company" | "Join a team";

export function WorkspaceHome({
  children,
}: {
  children: (w: Workspace) => ReactNode;
}) {
  const [form, open] = useState<AccessForm | null>(null);
  const [selected, select] = useState(() =>
    typeof window === "undefined"
      ? null
      : new URLSearchParams(window.location.search).get("workspace"),
  );
  const list = useQuery({
    queryKey: ["workspaces"],
    queryFn: () => api.business.list.query(),
    refetchInterval: 15000,
    retry: false,
  });
  const w = selected
    ? list.data?.find((c) => c.id === selected)
    : (list.data?.find((c) => c.id === "lumen") ?? list.data?.[0]);
  function switchTo(id: string) {
    select(id);
    window.history.replaceState(
      null,
      "",
      "/business?workspace=" + encodeURIComponent(id),
    );
    window.scrollTo(0, 0);
  }
  const join = useMutation({
    mutationFn: async (data: FormData) =>
      form === "Join a team"
        ? api.business.join.mutate({ code: String(data.get("code")).trim() })
        : api.business.create.mutate({
            name: String(data.get("name")).trim(),
            city: String(data.get("city")).trim(),
          }),
    onSuccess: async ({ id }) => {
      await list.refetch();
      switchTo(id);
      open(null);
    },
  });
  function launch(value: AccessForm | null) {
    if (join.isPending) return;
    join.reset();
    open(value);
  }
  if (list.error)
    return (
      <main className="wrap page">
        <Notice>{message(list.error)}</Notice>
        <button className="secondary" onClick={() => void list.refetch()}>
          Try again
        </button>
      </main>
    );
  if (!list.data) return <Spinner />;
  const actions = (
    <div className="biz-actions">
      <button
        className={w ? "secondary" : "primary"}
        onClick={() => launch("Create company")}
      >
        <Plus size={16} />
        Create company
      </button>
      <button className="secondary" onClick={() => launch("Join a team")}>
        <KeyRound size={16} />
        Join a team
      </button>
    </div>
  );
  return (
    <main className={w ? "wrap page dashboard" : "wrap page"}>
      {w ? (
        <>
          <div className="biz-bar">
            <label className="biz-picker">
              <span className="hint">Workspace</span>
              <Select
                aria-label="Workspace"
                value={w.id}
                onChange={(e) => switchTo(e.target.value)}
              >
                {list.data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.city} · {c.role}
                  </option>
                ))}
              </Select>
            </label>
            {actions}
          </div>
          {children(w)}
        </>
      ) : (
        <section className="biz-welcome">
          <span className="eyebrow">
            <Building2 size={17} /> Lumen Business
          </span>
          <h1>
            {selected ? "Workspace unavailable" : "Welcome to Lumen Business"}
          </h1>
          <p className="muted">
            {selected
              ? "Check the selected workspace or ask the owner for a new invitation."
              : "Give your cinema a private dashboard. Add halls, set prices and share your own booking page when you’re ready."}
          </p>
          {list.data.map((c) => (
            <button
              key={c.id}
              className="secondary"
              onClick={() => switchTo(c.id)}
            >
              {c.name} · {c.city}
            </button>
          ))}
          {actions}
          <p className="hint">Your personal tickets stay in My tickets.</p>
        </section>
      )}
      {form && (
        <Modal title={form} close={() => launch(null)}>
          <h2>{form}</h2>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              join.mutate(new FormData(e.currentTarget));
            }}
          >
            {form === "Create company" ? (
              <>
                <label>
                  Company name
                  <input
                    required
                    name="name"
                    placeholder="Your cinema or venue"
                    minLength={2}
                    maxLength={60}
                  />
                </label>
                <label>
                  City
                  <input
                    required
                    name="city"
                    placeholder="Bengaluru"
                    minLength={2}
                    maxLength={55}
                  />
                </label>
                <p className="hint">
                  You’ll be the owner. Your booking page starts private.
                  Showtimes use IST and prices use Indian rupees.
                </p>
              </>
            ) : (
              <>
                <label>
                  Invitation code
                  <input
                    required
                    name="code"
                    autoComplete="off"
                    placeholder="Paste your one-time code"
                  />
                </label>
                <p className="hint">
                  Use the code your workspace owner shared with you. It expires
                  after 48 hours.
                </p>
              </>
            )}
            <Notice>{message(join.error)}</Notice>
            <button className="primary" disabled={join.isPending}>
              {join.isPending ? "Please wait…" : form}
            </button>
          </form>
        </Modal>
      )}
    </main>
  );
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [status, set] = useState("");
  return (
    <div className="biz-actions">
      <input
        className="biz-copy"
        aria-label={label}
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button
        className="secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            set("Copied");
          } catch {
            set("Select and copy the text");
          }
        }}
      >
        <Copy size={15} />
        {status || "Copy"}
      </button>
    </div>
  );
}
export function BookingPage({
  workspace: w,
  hasHalls,
}: {
  workspace: Workspace;
  hasHalls: boolean;
}) {
  const [confirm, open] = useState(false);
  const client = useQueryClient();
  const publish = useMutation({
    mutationFn: () =>
      api.business.publish.mutate({ companyId: w.id, published: !w.published }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["workspaces"] });
      open(false);
    },
  });
  const url = window.location.origin + venuePath(w.id, w.slug);
  const label = w.published ? "Pause bookings" : "Open bookings";
  return (
    <section className="booking-access panel">
      <div className="biz-status">
        {w.published ? <Globe size={18} /> : <LockKeyhole size={18} />}
        <b>{w.published ? "Booking page open" : "Private workspace"}</b>
      </div>
      {w.published && (
        <>
          <a className="link" href={url} target="_blank" rel="noreferrer">
            View page <ArrowUpRight size={15} />
          </a>
          {(w.id !== "lumen" || w.slug) && (
            <CopyValue value={url} label="Booking link" />
          )}
        </>
      )}
      {w.role === "owner" && w.id !== "lumen" && (
        <button
          className="secondary"
          disabled={(!hasHalls && !w.published) || publish.isPending}
          onClick={() => open(true)}
        >
          {label}
        </button>
      )}
      {confirm && (
        <Modal
          title={label}
          close={() => {
            if (!publish.isPending) open(false);
          }}
        >
          <h2>{label}?</h2>
          <div className="form">
            <p>
              {w.published
                ? "Customers will no longer be able to make new bookings. Existing tickets will stay valid."
                : "Anyone with your booking link can see the halls, prices and scheduled shows for " +
                  w.name +
                  " and reserve seats. No payments are collected."}
            </p>
            <Notice>{message(publish.error)}</Notice>
            <button
              className="primary"
              disabled={publish.isPending}
              onClick={() => publish.mutate()}
            >
              {publish.isPending ? "Saving…" : label}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

export function Team({ workspace: w }: { workspace: Workspace }) {
  const companyId = w.id;
  const [remove, setRemove] = useState<
    Result["business"]["team"][number] | null
  >(null);
  const [role, setRole] = useState<"manager" | "analyst">("manager");
  const list = useQuery({
    queryKey: ["team", companyId],
    queryFn: () => api.business.team.query({ companyId }),
    refetchInterval: 15000,
    retry: false,
  });
  const invite = useMutation({
    mutationFn: (label: string) =>
      api.business.invite.mutate({ companyId, label, role }),
    onSuccess: () => void list.refetch(),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api.business.revoke.mutate({ companyId, id }),
    onSuccess: async () => {
      await list.refetch();
      setRemove(null);
      invite.reset();
    },
  });
  if (list.error) return <Notice>{message(list.error)}</Notice>;
  return (
    <div className="team-list">
      <section className="panel biz-team">
        <h2>
          <UserPlus size={20} />
          Invite a teammate
        </h2>
        <p className="muted">
          Only owners can manage the team or open bookings.
        </p>
        {invite.data ? (
          <>
            <p>
              Share this code privately. The first signed-in account to redeem
              it gets access. It works once and expires in 48 hours.
            </p>
            <CopyValue value={invite.data.code} label="Invitation code" />
            <button className="link" onClick={() => invite.reset()}>
              Hide code and create another
            </button>
          </>
        ) : (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              invite.mutate(String(new FormData(e.currentTarget).get("label")));
            }}
          >
            <label>
              Invitation label
              <input
                name="label"
                minLength={2}
                maxLength={55}
                required
                placeholder="Name or shift"
              />
            </label>
            <label>
              Role
              <Select
                value={role}
                onChange={(e) => setRole(e.target.value as typeof role)}
              >
                <option value="manager">Manager</option>
                <option value="analyst">Analyst</option>
              </Select>
            </label>
            <p className="hint">
              {role === "manager"
                ? "Managers can schedule events, view seat bookings, manage halls and change prices."
                : "Analysts can view summary reports only. They cannot see customer details or change halls."}
            </p>
            <Notice>{message(invite.error)}</Notice>
            <button className="primary" disabled={invite.isPending}>
              {invite.isPending ? "Creating…" : "Create invitation code"}
            </button>
          </form>
        )}
      </section>
      <section className="panel biz-team">
        <h2>Team access</h2>
        <div className="member-row">
          <b>You</b>
          <span className="accent">Owner</span>
        </div>
        {list.data?.map((m) => (
          <div className="member-row" key={m.id}>
            <div>
              <b>{m.name || m.label}</b>
              <p className="hint">
                {m.role} ·{" "}
                {m.name
                  ? "Active"
                  : m.expires < Date.now()
                    ? "Expired"
                    : "Pending"}
              </p>
            </div>
            <button
              className="secondary"
              onClick={() => {
                revoke.reset();
                setRemove(m);
              }}
            >
              {m.name ? "Remove" : "Revoke"}
            </button>
          </div>
        ))}
        {!list.data ? (
          <Spinner />
        ) : (
          !list.data.length && (
            <p className="hint">
              Members and pending invitations will appear here.
            </p>
          )
        )}
      </section>
      {remove && (
        <Modal
          title="Revoke access"
          close={() => {
            if (!revoke.isPending) setRemove(null);
          }}
        >
          <h2>{remove.name ? "Remove team member?" : "Revoke invitation?"}</h2>
          <div className="form">
            <p>
              {remove.name || remove.label} will lose access to {w.name}.
              Personal bookings will be unaffected.
            </p>
            <Notice>{message(revoke.error)}</Notice>
            <button
              className="danger"
              disabled={revoke.isPending}
              onClick={() => revoke.mutate(remove.id)}
            >
              Revoke access
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
