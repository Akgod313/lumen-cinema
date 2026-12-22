import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { LaunchGuide, Operations } from "../src/components/admin/Operations";
import { Conversation } from "../src/components/Support";

const workspace = {
  id: "venue",
  name: "Example",
  city: "Pune",
  published: false,
  role: "owner" as const,
};
test("the opening checklist offers the right setup controls by role", () => {
  const data = {
    rooms: [],
    results: [],
    library: [],
    scheduledIds: [],
    manualHalls: [],
    upcoming: [],
  };
  const render = (role: "manager" | "owner") =>
    renderToStaticMarkup(
      createElement(LaunchGuide, {
        workspace: { ...workspace, role },
        data,
        go: () => {},
      }),
    );
  assert.match(render("owner"), /branding and cancellation policy/);
  assert.match(render("manager"), /Only the owner/);
  assert.match(render("owner"), /value="0" max="4"/);
});
test("support dashboard highlights delayed requests without exposing the log to managers", () => {
  const client = new QueryClient();
  client.setQueryData(["desk", "venue"], {
    cases: [
      {
        id: 1,
        kind: "request",
        bookingId: "DEMO",
        topic: "Seats",
        at: Date.now() - 90000000,
        start: Date.now(),
      },
    ],
    counts: {},
  });
  const render = (role: "manager" | "owner") =>
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Operations, { workspace: { ...workspace, role } }),
      ),
    );
  assert.match(render("owner"), /Activity log/);
  assert.doesNotMatch(render("manager"), /Activity log/);
  assert.match(render("manager"), /at least 24 hours/);
  assert.match(render("manager"), /Seats · DEMO/);
  client.clear();
});
test("a pending conversation provides a response form only to the venue and displays message content as text", () => {
  const client = new QueryClient();
  const render = (companyId?: string) => {
    client.setQueryData(["conversation", companyId ?? "mine", "DEMO"], {
      start: Date.now(),
      entries: [
        {
          id: 1,
          kind: "request",
          topic: "Seats",
          body: "<b>Question</b>",
          at: Date.now(),
        },
      ],
    });
    return renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(Conversation, {
          bookingId: "DEMO",
          companyId,
          close: () => {},
        }),
      ),
    );
  };
  assert.match(render(), /Request received/);
  assert.doesNotMatch(render(), /<textarea/);
  assert.match(render("venue"), /Reply to the customer/);
  assert.match(render("venue"), /&lt;b&gt;Question/);
  client.clear();
});
