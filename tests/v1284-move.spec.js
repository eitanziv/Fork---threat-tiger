// 1.28.4: arrow-key moves of clouds/containers, Space evenly with locked shapes, Align with a selected cloud.
const { test } = require('@playwright/test');
const { openApp, expect } = require('./helpers');

const P = (id, x, y, extra = {}) => Object.assign({ id, type: 'process', name: id, x, y, width: 100, height: 60, secProps: {}, pageId: 'p1' }, extra);
const model = (elements) => ({ projectTitle: 'R', activeUser: 'T', threats: [], reviewMode: false, pages: [{ id: 'p1', name: 'One', offset: 0 }], activePageId: 'p1', elements, flows: [] });
const pos = (page) => page.evaluate(() => Object.fromEntries(app.state.elements.map((e) => [e.id, [e.x, e.y]])));
const selectAndFocus = (page, ids) => page.evaluate((sel) => { app.state.selectedFlowId = null; app.state.selectedElementIds = sel; app.refreshAppViewVisualWorkspace(); app.dom.svg.focus(); }, ids);

test('arrow keys: a cloud carries what was inside it when the burst began, not what it slides over', async ({ page }) => {
  await openApp(page, { session: model([
    { id: 'cloud', type: 'mm_boundary', name: 'C', x: 100, y: 100, width: 420, height: 280, pageId: 'p1' },
    P('inside', 200, 200),
    P('far', 700, 200),
  ]) });
  await selectAndFocus(page, ['cloud']);
  const before = await pos(page);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
  const after = await pos(page);
  const moved = after.cloud[0] - before.cloud[0];
  expect(moved).toBeGreaterThan(0);
  expect(after.far).toEqual(before.far);                                  // slid over, not picked up
  expect(after.inside).toEqual([before.inside[0] + moved, before.inside[1]]);   // carried the whole way
});

test('arrow keys: a new burst after the cloud stopped over a shape carries it (as with the mouse)', async ({ page }) => {
  await openApp(page, { session: model([
    { id: 'cloud', type: 'mm_boundary', name: 'C', x: 100, y: 100, width: 420, height: 280, pageId: 'p1' },
    P('far', 700, 200),
  ]) });
  await selectAndFocus(page, ['cloud']);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Shift+ArrowRight');
  const mid = await pos(page);
  expect(mid.far).toEqual([700, 200]);
  // The cloud now covers the process' centre; once the burst has ended, the next press carries it.
  await page.waitForTimeout(900);
  await page.keyboard.press('ArrowDown');
  const after = await pos(page);
  const dy = after.cloud[1] - mid.cloud[1];
  expect(dy).toBeGreaterThan(0);
  expect(after.far).toEqual([700, 200 + dy]);
});

test('arrow keys: changing the selection mid-burst recomputes what is carried', async ({ page }) => {
  await openApp(page, { session: model([
    { id: 'c1', type: 'mm_boundary', name: 'C1', x: 100, y: 100, width: 300, height: 200, pageId: 'p1' },
    P('in1', 150, 150),
    { id: 'c2', type: 'mm_boundary', name: 'C2', x: 100, y: 600, width: 300, height: 200, pageId: 'p1' },
    P('in2', 150, 650),
  ]) });
  await selectAndFocus(page, ['c1']);
  await page.keyboard.press('ArrowRight');
  await selectAndFocus(page, ['c2']);
  await page.keyboard.press('ArrowRight');
  const p = await pos(page);
  expect(p.in2[0] - 150).toBe(p.c2[0] - 100);   // c2's contents came along
  expect(p.in1[0] - 150).toBe(p.c1[0] - 100);   // c1's contents stayed with c1
});

test('Space evenly with a locked shape between the ends spaces each segment and overlaps nothing', async ({ page }) => {
  await openApp(page, { session: model([P('a', 0, 100), P('b', 150, 100), P('l', 400, 100, { locked: true }), P('c', 1000, 100), P('d', 1100, 100), P('e', 1900, 100)]) });
  const p = await page.evaluate(() => {
    app.state.selectedElementIds = ['a', 'b', 'l', 'c', 'd', 'e']; app.alignSelection('hspace');
    return Object.fromEntries(app.state.elements.map((e) => [e.id, e.x]));
  });
  expect(p.l).toBe(400);
  expect(p.a).toBe(0);
  expect(p.e).toBe(1900);
  const xs = Object.values(p).sort((u, v) => u - v);
  for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(100);   // width 100: no overlaps
  // Segment a..l: b in the middle (gaps 100, 100). Segment l..e: c, d evenly (gap (1500 - 300) / 3 = 400).
  expect(p.b).toBe(200);
  expect(p.c).toBe(900);
  expect(p.d).toBe(1400);
});

test('Space evenly: the original example (A, B, locked L, C) leaves L in place without overlaps', async ({ page }) => {
  await openApp(page, { session: model([P('a', 0, 100), P('b', 150, 100), P('l', 400, 100, { locked: true }), P('c', 1000, 100)]) });
  const p = await page.evaluate(() => {
    app.state.selectedElementIds = ['a', 'b', 'l', 'c']; app.alignSelection('hspace');
    return Object.fromEntries(app.state.elements.map((e) => [e.id, e.x]));
  });
  expect(p).toEqual({ a: 0, b: 200, l: 400, c: 1000 });
});

test('Align left with a selected cloud: a selected topic already at the edge is not carried away', async ({ page }) => {
  await openApp(page, { session: model([
    { id: 'cloud', type: 'mm_boundary', name: 'C', x: 100, y: 100, width: 420, height: 280, pageId: 'p1' },
    { id: 't', type: 'mm_main', name: 'T', x: 60, y: 200, width: 100, height: 60, pageId: 'p1' },
  ]) });
  const p = await page.evaluate(() => { app.state.selectedElementIds = ['cloud', 't']; app.alignSelection('left'); return Object.fromEntries(app.state.elements.map((e) => [e.id, e.x])); });
  expect(p).toEqual({ cloud: 60, t: 60 });
});

test('arrow keys after a mouse drag or a Properties edit within the same burst find the cloud\'s contents again', async ({ page }) => {
  await openApp(page, { session: model([
    { id: 'cloud', type: 'mm_boundary', name: 'C', x: 100, y: 100, width: 420, height: 280, pageId: 'p1' },
    P('inside', 200, 200),
    P('other', 900, 200),
  ]) });
  await selectAndFocus(page, ['cloud']);
  await page.keyboard.press('ArrowRight');   // starts a burst: carries 'inside'
  // Within 600 ms the cloud is moved some other way (as a mouse drag or an X/Y edit does) onto 'other'.
  await page.evaluate(() => { const c = app.state.elements.find((e) => e.id === 'cloud'); c.x = 800; app.refreshAppViewVisualWorkspace(); app.dom.svg.focus(); });
  const before = await pos(page);
  await page.keyboard.press('ArrowDown');
  const after = await pos(page);
  const dy = after.cloud[1] - before.cloud[1];
  expect(dy).toBeGreaterThan(0);
  expect(after.other).toEqual([before.other[0], before.other[1] + dy]);   // now inside: carried
  expect(after.inside).toEqual(before.inside);                            // no longer inside: left behind
});
