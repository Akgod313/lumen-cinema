import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, message } from "@/lib/api";
import { date, time } from "@/lib/catalog";
import { Modal, Notice } from "./UI";

export function CancelBooking({
  bookingId,
  seats,
  title,
  start,
  companyId,
}: {
  bookingId: string;
  seats: string[];
  title: string;
  start: number;
  companyId?: string;
}) {
  const [open, show] = useState(false);
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () =>
      companyId
        ? api.admin.cancel.mutate({ companyId, bookingId })
        : api.cancel.mutate({ bookingId }),
    onSuccess: async () => {
      await client.invalidateQueries({
        predicate: (q) =>
          [
            "tickets",
            "inbox",
            "finance",
            "breakdown",
            "overview",
            "availability",
            "program",
          ].includes(String(q.queryKey[0])),
      });
      show(false);
    },
  });
  return (
    <>
      <button
        className="link"
        onClick={() => {
          cancel.reset();
          show(true);
        }}
      >
        {companyId ? "Cancel group" : "Cancel booking"}
      </button>
      {open && (
        <Modal
          title="Cancel booking"
          close={() => {
            if (!cancel.isPending) show(false);
          }}
        >
          <h2>Cancel the entire booking?</h2>
          <div className="form">
            <div>
              <strong>{title}</strong>
              <p className="mono">
                {date(start)} · {time(start)} IST
              </p>
              <p>Booking {bookingId}</p>
              <b>Seats {seats.join(", ")}</b>
            </div>
            <p>
              This releases every seat listed above and invalidates the entry
              pass. Any test payment will be refunded in full in the simulator.
              This cannot be undone. No real money moves.
            </p>
            <Notice>{message(cancel.error)}</Notice>
            <button
              className="secondary"
              disabled={cancel.isPending}
              onClick={() => show(false)}
            >
              Keep booking
            </button>
            <button
              className="danger"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              {cancel.isPending ? "Cancelling…" : "Cancel all seats"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
