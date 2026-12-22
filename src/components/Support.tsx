import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessagesSquare, CheckCheck } from "lucide-react";
import { api, message } from "@/lib/api";
import { subjects, actions } from "@/lib/operations";
import { date, time } from "@/lib/catalog";
import { Modal, Notice, Select, Spinner } from "./UI";

export function TicketHelp({
  bookingId,
  unread,
}: {
  bookingId: string;
  unread: boolean;
}) {
  const [open, set] = useState(false);
  return (
    <div className="pass-options">
      <button className="link ops-link" onClick={() => set(true)}>
        <MessagesSquare size={17} />
        Updates & help {unread && <span className="ops-new">New</span>}
      </button>
      {open && <Conversation bookingId={bookingId} close={() => set(false)} />}
    </div>
  );
}

export function Conversation({
  bookingId,
  companyId,
  close,
}: {
  bookingId: string;
  companyId?: string;
  close: () => void;
}) {
  const client = useQueryClient(),
    queryKey = ["conversation", companyId ?? "mine", bookingId];
  const { data, error } = useQuery({
    queryKey,
    queryFn: () =>
      companyId
        ? api.admin.conversation.query({ companyId, bookingId })
        : api.ticketUpdates.query({ bookingId }),
    retry: false,
    refetchInterval: 15000,
  });
  const [topic, set] = useState<(typeof subjects)[number]>("Booking"),
    [text, write] = useState(""),
    [resolve, finish] = useState(false);
  const entries = data?.entries ?? [],
    latest = entries.filter((e) => e.body).at(-1),
    through = entries.at(-1)?.id;
  const waiting = latest?.kind === "request";
  const read = useMutation({
    mutationFn: (id: number) =>
      api.readUpdates.mutate({ bookingId, through: id }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["inbox"] }),
  });
  const seen = useRef(0),
    list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    if (companyId || !through || seen.current >= through) return;
    seen.current = through;
    read.mutate(through);
  }, [companyId, through, read.mutate]);
  const post = useMutation({
    mutationFn: () => {
      const payload = {
        bookingId,
        body: text,
        topic: companyId ? (latest?.topic as typeof topic) : topic,
        last: latest?.id ?? 0,
      };
      return companyId
        ? api.admin.respond.mutate({ ...payload, companyId, resolve })
        : api.askVenue.mutate(payload);
    },
    onSuccess: () => {
      write("");
      finish(false);
    },
    onSettled: async () => {
      await Promise.all(
        [queryKey, ["desk"], ["audit"]].map((key) =>
          client.invalidateQueries({ queryKey: key }),
        ),
      );
    },
  });
  const heading = companyId ? "Booking support" : "Updates & help";
  return (
    <Modal title={heading} close={close}>
      <div className="form ops-thread">
        <h2>{heading}</h2>
        <p className="muted">
          Booking {bookingId}
          {data && " · " + date(data.start) + " · " + time(data.start) + " IST"}
        </p>
        <Notice>{message(error || post.error || read.error)}</Notice>
        {!error &&
          (!data ? (
            <Spinner />
          ) : (
            <>
              {entries.length > 0 && (
                <ol className="ops-history" aria-live="polite" ref={list}>
                  {entries.map((e) => (
                    <li key={e.id} className={e.body ? "ops-note" : ""}>
                      <b>
                        {e.kind === "request"
                          ? companyId
                            ? "Customer"
                            : "You"
                          : actions[e.kind]}
                        {e.topic && " · " + e.topic}
                      </b>
                      <small>
                        {date(e.at)} · {time(e.at)} IST
                      </small>
                      {e.body && <p>{e.body}</p>}
                      {e.kind === "confirmed" && (
                        <p>
                          Show the entry pass in My tickets when your group
                          arrives.
                        </p>
                      )}
                      {e.kind === "cancelled" && (
                        <p>This pass is no longer valid for entry.</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {read.isError && through && (
                <button className="link" onClick={() => read.mutate(through)}>
                  Mark as read
                </button>
              )}
              {Boolean(companyId) === waiting ? (
                <form
                  className="form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!post.isPending && text.trim()) post.mutate();
                  }}
                >
                  {!companyId && (
                    <label>
                      What can we help with?
                      <Select
                        value={topic}
                        onChange={(e) => set(e.target.value as typeof topic)}
                      >
                        {subjects.map((t) => (
                          <option key={t}>{t}</option>
                        ))}
                      </Select>
                    </label>
                  )}
                  <label>
                    {companyId
                      ? "Reply to the customer"
                      : "Message to the venue"}
                    <textarea
                      required
                      maxLength={600}
                      rows={3}
                      value={text}
                      onChange={(e) => write(e.target.value)}
                    />
                  </label>
                  <small className="muted">
                    Keep contact details, entry codes and payment details
                    private. {text.length}/600
                  </small>
                  {companyId && (
                    <label className="ops-check">
                      <input
                        type="checkbox"
                        checked={resolve}
                        onChange={(e) => finish(e.target.checked)}
                      />
                      Resolve with this reply
                    </label>
                  )}
                  <button
                    type="submit"
                    className="primary"
                    disabled={post.isPending || !text.trim()}
                  >
                    {post.isPending
                      ? "Sending…"
                      : companyId
                        ? resolve
                          ? "Reply & resolve"
                          : "Send reply"
                        : latest
                          ? "Follow up"
                          : "Ask the venue"}
                  </button>
                  {!companyId && (
                    <p className="hint">
                      Your venue can reply here. A message does not change or
                      cancel your booking.
                    </p>
                  )}
                </form>
              ) : (
                <p className="ops-link">
                  <CheckCheck size={18} />
                  {companyId
                    ? "Reply sent. The customer can follow up here."
                    : "Request received. Look for the venue’s reply in My tickets."}
                </p>
              )}
            </>
          ))}
      </div>
    </Modal>
  );
}
