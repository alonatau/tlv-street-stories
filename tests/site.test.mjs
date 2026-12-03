// Unit tests for the page object that the assistant's actions wrap.
// Run: node --test "tests/*.test.mjs"
import test from "node:test";
import assert from "node:assert/strict";
import { App } from "../js/app.js";

const page = App.page;

test("103 stories and 8 lines load", () => {
  assert.equal(page.stories.length, 103);
  assert.equal(page.lines.length, 8);
});

test("search finds a person by a Hebrew name and refuses an unknown line", () => {
  const r = page.search("בן-יהודה");
  assert.ok(r.ok && r.results.some((s) => s.id === "s004"));
  assert.equal(page.search("", "Nope").ok, false);
});

test("search within a line lists its stops", () => {
  const r = page.search("", "Green", 50);
  assert.equal(r.total, page.lines.find((l) => l.name === "Green").stops.length);
});

test("nearby is sorted by distance and needs a story or a point", () => {
  const r = page.nearby({ id: "s004", radiusKm: 2 });
  assert.ok(r.ok);
  const d = r.results.map((x) => x.distanceKm);
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
  assert.equal(page.nearby({}).ok, false);
});

test("walk: add, refuse unknown ids and overflow, remove, use a line, clear", () => {
  page.clearWalk();
  const v0 = page.version;
  assert.equal(page.addToWalk(["nope"]).ok, false);
  assert.equal(page.version, v0, "a refusal changes nothing");
  const added = page.addToWalk(["s004", "s048", "s093"]);
  assert.ok(added.ok);
  assert.equal(added.walk.stops.length, 3);
  assert.ok(added.walk.directionsUrl.startsWith("https://www.google.com/maps/dir/"));
  const eleven = page.stories.slice(0, 11).map((s) => s.id);
  assert.equal(page.addToWalk(eleven).ok, false);
  assert.equal(page.walk.length, 3);
  assert.ok(page.removeFromWalk(["s048"]).ok);
  assert.equal(page.walk.length, 2);
  const line = page.useLine(2);
  assert.ok(line.ok && line.walk.stops.length === 10);
  page.clearWalk();
  assert.equal(page.walk.length, 0);
});

test("state is plain JSON", () => {
  const s = page.getState();
  assert.equal(JSON.parse(JSON.stringify(s)).storyCount, 103);
});
