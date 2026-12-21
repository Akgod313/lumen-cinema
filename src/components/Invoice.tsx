import { useState } from "react";
import { ReceiptText, Printer } from "lucide-react";
import {
  type Ticket,
  type TestPayment,
  date,
  time,
  money,
  filmById,
} from "@/lib/catalog";
import { Modal } from "./UI";
const when = (at: number) =>
  date(at, { day: "numeric", month: "short", year: "numeric" }) +
  " · " +
  time(at) +
  " IST";
export function Invoice({
  ticket: t,
  payment: p,
}: {
  ticket: Ticket;
  payment: TestPayment;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pass-options invoice-line">
      <span>
        {t.cancelledAt ? "Test refund" : "Test payment"} · {p.method} ·{" "}
        {money(p.amount)}
      </span>
      <button className="link" onClick={() => setOpen(true)}>
        <ReceiptText size={16} />
        View invoice
      </button>
      {open && (
        <Modal title="Sample invoice" close={() => setOpen(false)}>
          <section className="invoice-sheet">
            <span className="eyebrow">Lumen · Simulator</span>
            <h2>Sample invoice</h2>
            <p>
              {t.venue?.name} · {t.venue?.city}
            </p>
            <p>
              INV-{t.bookingId} · {when(t.bookedAt)}
            </p>
            <hr />
            <h3>{(t.film ?? filmById(t.movieId)).title}</h3>
            <p>
              {t.hall.name}
              {t.category && " · " + t.category} · {when(t.start)}
            </p>
            {t.terms?.promo && (
              <p>
                Includes {money(t.terms.discount ?? 0)} off with {t.terms.promo}
                . Seat amounts include the discount.
              </p>
            )}
            <dl>
              {t.seats.map((seat) => (
                <div key={seat}>
                  <dt>Seat {seat}</dt>
                  <dd>{money(t.seatPrices[seat])}</dd>
                </div>
              ))}
              <div>
                <dt>Test payment · {p.method}</dt>
                <dd>{money(p.amount)}</dd>
              </div>
              {t.cancelledAt && (
                <div>
                  <dt>Refund · {when(t.cancelledAt)}</dt>
                  <dd>−{money(p.amount)}</dd>
                </div>
              )}
              <div>
                <dt>Net total</dt>
                <dd>{money(t.cancelledAt ? 0 : p.amount)}</dd>
              </div>
            </dl>
            <small>Payment ID · {p.id}</small>
            {t.cancelledAt && <small>Refund ID · R-{p.id}</small>}
            <p>
              For demonstration only. No money was collected. This document has
              no tax value.
            </p>
            <button className="secondary" onClick={() => window.print()}>
              <Printer size={17} />
              Print or save PDF
            </button>
          </section>
        </Modal>
      )}
    </div>
  );
}
