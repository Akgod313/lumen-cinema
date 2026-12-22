import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as element } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Movies, Meta } from "../src/components/Movies";
import { MotionLayer, MotionControl } from "../src/components/Motion";
import { asFilm } from "../src/lib/events";

test("the first frame renders the local featured art, all previews and booking actions without animation scripts", () => {
  const html = renderToStaticMarkup(
    element(MotionLayer, {
      quiet: false,
      children: element(
        "main",
        null,
        element(MotionControl),
        element(Movies, { book: () => {}, inspect: () => {} }),
      ),
    }),
  );
  assert.match(html, /data-motion="off"/);
  assert.doesNotMatch(html, /<canvas|class="focus-ring"/);
  assert.match(html, /aria-label="Show Interstellar"[^>]*aria-pressed="true"/);
  assert.match(html, /aria-label="Show Dune: Part Two"/);
  assert.match(html, /aria-label="Show The Batman"/);
  assert.equal(html.match(/aria-label="Book tickets for /g)?.length, 5);
  assert.doesNotMatch(html, /src="https?:/);
});
test("custom performances use their own metadata without placeholder film scores or years", () => {
  const film = asFilm("concert", {
    title: "Strings",
    kind: "Concert",
    minutes: 80,
    genre: "Classical",
    language: "English",
    artist: "Quartet",
    theme: "Ocean",
    description: "",
  });
  const html = renderToStaticMarkup(element(Meta, { film }));
  assert.match(html, /Concert · Classical/);
  assert.match(html, /1h 20m/);
  assert.doesNotMatch(html, />0<|\/10|class="cert"/);
});
