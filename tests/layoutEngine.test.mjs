import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decideLayout,
  gameplayLayout,
  layoutCaptionY,
  LayoutPlanner,
} from "../.test-build/layoutEngine.mjs";

const base = { t: 0, faces: 0, speaking: 0 };

test("single speaker fills the frame", () => {
  const d = decideLayout({ ...base, faces: 1, speaking: 1 });
  assert.equal(d.layout, "fill");
  assert.ok(d.confidence >= 0.7);
});

test("two faces split, three and four use grids", () => {
  assert.equal(decideLayout({ ...base, faces: 2, speaking: 2 }).layout, "split");
  assert.equal(decideLayout({ ...base, faces: 3, speaking: 1 }).layout, "three");
  assert.equal(decideLayout({ ...base, faces: 4, speaking: 2 }).layout, "four");
});

test("speaking count never exceeds detected faces", () => {
  const d = decideLayout({ ...base, faces: 1, speaking: 5 });
  assert.equal(d.layout, "fill");
  // One face can never force a two-speaker split.
  assert.notEqual(d.layout, "split");
});

test("facecam picks gameplay for landscape and a PIP bubble for vertical", () => {
  assert.equal(
    decideLayout({ ...base, faces: 1, facecam: true, landscape: true }).layout,
    "gameplay"
  );
  assert.equal(
    decideLayout({ ...base, faces: 1, facecam: true, landscape: false }).layout,
    "bubble"
  );
});

test("screen content becomes screenshare unless a group is talking", () => {
  assert.equal(
    decideLayout({ ...base, faces: 1, screen: 0.8, landscape: true }).layout,
    "screenshare"
  );
  assert.equal(
    decideLayout({ ...base, faces: 3, speaking: 2, screen: 0.8, landscape: true })
      .layout,
    "three"
  );
});

test("no faces falls back to fit for wide sources and fill otherwise", () => {
  assert.equal(decideLayout({ ...base, landscape: true }).layout, "fit");
  assert.equal(decideLayout({ ...base, landscape: false }).layout, "fill");
});

test("planner ignores a brief second face", () => {
  const p = new LayoutPlanner({ minHold: 2.4, pendingHold: 1.4 });
  for (let t = 0; t < 6; t += 0.2) {
    p.update({ ...base, t, faces: 1, speaking: 1 });
  }
  // Blink of a second face for 0.8s.
  for (let t = 6; t < 6.8; t += 0.2) {
    p.update({ ...base, t, faces: 2, speaking: 2 });
  }
  for (let t = 6.8; t < 10; t += 0.2) {
    p.update({ ...base, t, faces: 1, speaking: 1 });
  }
  assert.equal(p.layout, "fill");
});

test("planner switches after a sustained change and records a contiguous plan", () => {
  const p = new LayoutPlanner({ minHold: 2.4, pendingHold: 1.4 });
  for (let t = 0; t < 4; t += 0.2) {
    p.update({ ...base, t, faces: 1, speaking: 1 });
  }
  for (let t = 4; t < 9; t += 0.2) {
    p.update({ ...base, t, faces: 2, speaking: 2 });
  }
  assert.equal(p.layout, "split");
  const plan = p.finalize(9);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].layout, "fill");
  assert.equal(plan[1].layout, "split");
  assert.ok(Math.abs(plan[0].end - plan[1].start) < 1e-9);
});

test("scene cut allows a faster switch, but only with strong evidence", () => {
  const p = new LayoutPlanner({ minHold: 2.4, pendingHold: 1.4 });
  for (let t = 0; t < 2; t += 0.2) {
    p.update({ ...base, t, faces: 1, speaking: 1 });
  }
  // 1.2s into the clip a scene cut shows four faces.
  for (let t = 2; t < 3.4; t += 0.2) {
    p.update({ ...base, t, faces: 4, speaking: 3, sceneCut: t === 2 });
  }
  assert.equal(p.layout, "four");
});

test("fixed layout pins the planner", () => {
  const p = new LayoutPlanner({ fixed: "fit" });
  for (let t = 0; t < 5; t += 0.2) {
    p.update({ ...base, t, faces: 4, speaking: 4 });
  }
  assert.equal(p.layout, "fit");
});

test("transition eases from the previous layout", () => {
  const p = new LayoutPlanner({ minHold: 1, pendingHold: 0.4, blend: 0.5 });
  for (let t = 0; t < 3; t += 0.1) p.update({ ...base, t, faces: 1, speaking: 1 });
  for (let t = 3; t < 5; t += 0.1) p.update({ ...base, t, faces: 2, speaking: 2 });
  assert.equal(p.layout, "split");
  const early = p.transitionAt(3.45);
  assert.equal(early.layout, "split");
  assert.equal(early.from, "fill");
  assert.ok(early.weight > 0 && early.weight < 0.4);
  const settled = p.transitionAt(5.5);
  assert.equal(settled.from, null);
  assert.equal(settled.weight, 1);
});

test("caption sits on the seam for multi-panel layouts", () => {
  assert.equal(layoutCaptionY("split", 0.82, 720, 1280), 0.5);
  assert.equal(layoutCaptionY("four", 0.8, 720, 1280), 0.5);
  assert.equal(
    layoutCaptionY("gameplay", 0.82, 720, 1280),
    gameplayLayout(720, 1280).seamY
  );
  assert.equal(layoutCaptionY("fill", 0.82, 720, 1280), 0.82);
});

test("landscape split keeps the caption off the speakers' faces", () => {
  // Side-by-side panels are full height, so 0.5 would cross both faces.
  assert.equal(layoutCaptionY("split", 0.82, 1280, 720), 0.82);
  assert.equal(layoutCaptionY("gameplay", 0.82, 1280, 720), 0.82);
});

test("gameplay seam sits between the panels for vertical output", () => {
  const seam = gameplayLayout(720, 1280).seamY;
  assert.ok(seam > 0.5 && seam < 0.65, `seam ${seam} outside 0.5..0.65`);
  assert.equal(layoutCaptionY("gameplay", 0.82, 720, 1280), seam);
});

test("planner settles a neutral opening layout quickly once a face appears", () => {
  const p = new LayoutPlanner({ minHold: 2.4, pendingHold: 1.4 });
  // First sample has no face yet: landscape fallback is fit.
  p.update({ ...base, t: 0, landscape: true });
  assert.equal(p.layout, "fit");
  // A face is detected right after: it should not letterbox for 2.4s.
  for (let t = 0.2; t <= 1.2; t += 0.2) {
    p.update({ ...base, t, faces: 1, speaking: 1, landscape: true });
  }
  assert.equal(p.layout, "fill");
});

test("finalize is idempotent and reset clears the plan and layout", () => {
  const p = new LayoutPlanner({ minHold: 1, pendingHold: 0.4 });
  for (let t = 0; t < 3; t += 0.1) p.update({ ...base, t, faces: 1, speaking: 1 });
  for (let t = 3; t < 6; t += 0.1) p.update({ ...base, t, faces: 2, speaking: 2 });
  const first = p.finalize(6);
  const second = p.finalize(6);
  assert.deepEqual(second, first);
  assert.equal(first.length, 2);
  p.reset();
  assert.deepEqual(p.plan, []);
  assert.equal(p.layout, "fill");
});
