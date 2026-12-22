export const subjects = [
  "Seats",
  "Entry",
  "Cancellation",
  "Booking",
  "Accessibility",
  "Other",
] as const;
export const actions: Record<string, string> = {
  confirmed: "Booking confirmed",
  cancelled: "Booking cancelled",
  admitted: "Group checked in",
  request: "Help requested",
  answer: "Venue replied",
  resolved: "Request resolved",
  invited: "Invitation created",
  joined: "New team member",
  revoked: "Access revoked",
  opened: "Bookings opened",
  paused: "Bookings paused",
  branding: "Branding or offers updated",
  issued: "Voucher created",
  voided: "Voucher revoked",
  priced: "Seat prices updated",
  hallAdded: "Hall added",
  hallRemoved: "Hall removed",
  scheduled: "Show scheduled",
  unscheduled: "Show removed",
};
export const caseLabel = (kind: string) =>
  kind === "request"
    ? "Needs reply"
    : kind === "answer"
      ? "Answered"
      : "Resolved";
