import test from "node:test";
import assert from "node:assert/strict";
import {
  programmeMetrics,
  occupancy,
  type OverviewData,
} from "../src/components/admin/metrics";
import { showId, type Show } from "../src/lib/catalog";
import { matchesBooking } from "../src/components/admin/search";

test("full seat labels match exactly even if a reference contains that label", () => {
  const entries = ["D4", "D5", "D14"].map((seat) => ({
    seat,
    name: "Mira Joshi",
    email: "mira@example.test",
    bookingId: "ABCD4EF",
  }));
  const search = (input: string) =>
    entries.filter(matchesBooking(input)).map((row) => row.seat);
  assert.deepEqual(search(" d4 "), ["D4"]);
  assert.deepEqual(search("D1"), []);
  for (const term of ["joshi", "EXAMPLE", "cd4ef", "D", ""])
    assert.deepEqual(search(term), ["D4", "D5", "D14"]);
});

test("analytics count physical seats once and include empty shows but exclude history", () => {
  const small = {
    id: "a",
    companyId: "lumen",
    layout: null,
    pricing: null,
    name: "Studio",
    rows: 5,
    cols: 8,
    format: "2D",
    price: 280,
    rotation: 0,
  } as const;
  const large = { ...small, id: "b", name: "Large", rows: 10 };
  const start = Date.UTC(2026, 11, 20, 18, 0);
  const show = (hall: Show["hall"], movieId: string, time: number) => ({
    id: showId(hall.id, time),
    hall,
    movieId,
    start: time,
  });
  const data: OverviewData = {
    library: [],
    scheduledIds: [],
    manualHalls: [],
    rooms: [small, large],
    upcoming: [
      show(small, "dune", start),
      show(large, "dune", start),
      show(small, "batman", start + 3600000),
    ],
    results: [
      {
        hallId: "a",
        start,
        movieId: "dune",
        count: 2,
        bookings: 1,
        revenue: 560,
      },
      {
        hallId: "b",
        start,
        movieId: "dune",
        count: 4,
        bookings: 3,
        revenue: 1120,
      },
      {
        hallId: "b",
        start: start - 86400000,
        movieId: "batman",
        count: 10,
        bookings: 5,
        revenue: 2800,
      },
    ],
  };
  const metrics = programmeMetrics(data);
  assert.equal(metrics.seats, 120);
  assert.deepEqual(metrics.overall, {
    capacity: 160,
    shows: 3,
    bookings: 4,
    sold: 6,
    revenue: 1680,
  });
  assert.equal(occupancy(metrics.overall), 3.8);
  assert.equal(occupancy(metrics.halls.get("a")!), 2.5);
  assert.deepEqual([...metrics.days.values()], [1680, 0]);
  assert.deepEqual(
    metrics.movies.map(([id, row]) => [
      id,
      row.sold,
      row.capacity,
      occupancy(row),
    ]),
    [
      ["dune", 6, 120, 5],
      ["batman", 0, 40, 0],
    ],
  );
});
test("empty programmes have zero occupancy", () => {
  const metrics = programmeMetrics({ rooms: [], upcoming: [], results: [] });
  assert.equal(occupancy(metrics.overall), 0);
  assert.equal(metrics.movies.length, 0);
});
