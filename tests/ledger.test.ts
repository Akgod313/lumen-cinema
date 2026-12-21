import test from "node:test";
import assert from "node:assert/strict";
import { summary, csv, type Ledger } from "../src/lib/ledger";
const sample: Ledger[number] = {
  id: "sample",
  bookingId: "ABC",
  title: "=SUM(2,3)",
  hall: 'Venue "A", Hall 2',
  method: "UPI",
  amount: 275,
  at: Date.parse("2026-12-31T20:30:00Z"),
  matched: true,
  outcome: "sale",
};
test("filtered reports sign refunds, count declined attempts separately and flag unmatched sales", () => {
  const rows: Ledger = [
    sample,
    { ...sample, outcome: "refund" },
    { ...sample, outcome: "decline", bookingId: null },
    { ...sample, amount: 300, matched: false },
  ];
  assert.deepEqual(summary(rows), {
    sales: 575,
    refunds: 275,
    net: 300,
    declines: 1,
    exceptions: 1,
  });
  assert.equal(summary([rows[1]]).net, -275);
  const data = csv(rows).split("\r\n");
  assert.equal(data.length, 5);
  assert.ok(data[2].endsWith(",275,-275,Matched"));
  assert.ok(data[3].endsWith(",275,0,Matched"));
  assert.ok(data[4].endsWith(",300,300,Review"));
});
test("ledger CSV uses IST and quotes formula-like and multiline venue text", () => {
  const content = csv([sample, { ...sample, title: "\t+Test\nNext" }]);
  assert.ok(content.includes('"2027-01-01","02:00"'));
  assert.ok(content.includes(`"'=SUM(2,3)"`));
  assert.ok(content.includes('"Venue ""A"", Hall 2"'));
  assert.ok(content.includes(`"' +Test Next"`));
  assert.equal(content.split("\n").length, 3);
});
