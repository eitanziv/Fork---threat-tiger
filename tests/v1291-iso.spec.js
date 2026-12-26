// 1.29.1: the 3D data shapes keep their footprint when the stack or the panel grows, turn to face left or right
// (isoFacing), and the screen has a lighter body.
const { test } = require('@playwright/test');
const { expect, openApp, demoSession, importJson, downloadText, trackPageErrors } = require('./helpers');

const TYPES = ['iso_server', 'iso_panel', 'iso_screen', 'iso_platform'];
const VIEWS = ['flat', 'ne-isometric', 'nw-isometric'];
const nodeSel = (id) => `#layers-nodes-group > g[data-id="${id}"]`;

async function setup(page, elements = []) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openApp(page, { session: demoSession((s) => { s.elements = elements; s.flows = []; s.threats = []; s.mitigations = []; }) });
}
async function defaults(page, t) { return page.evaluate((t) => JSON.parse(JSON.stringify(DIAGRAM_SHAPES[t])), t); }
async function sized(page, type, id, extra = {}) { const d = await defaults(page, type); return { id, type, name: `N-${id}`, x: 300, y: 300, width: d.w, height: d.h, ...JSON.parse(JSON.stringify(d.props || {})), ...extra }; }

/** Screen points of the footprint: the base corners of the lowest box's visible outline (its path minus the two top ends). */
async function footprint(page, id) {
  return page.evaluate((id) => {
    const g = document.querySelector(`#layers-nodes-group > g[data-id="${id}"]`);
    const path = g.querySelector('[data-iso-part="outline"]');   // the first box drawn: the bottom unit / the panel
    const nums = path.getAttribute('d').replace(/[ML]/g, ' ').trim().split(/[\s,]+/).map(Number);
    const pts = []; for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    const m = path.getScreenCTM(), svg = path.ownerSVGElement;
    return pts.slice(1, -1).map(([x, y]) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; const q = p.matrixTransform(m); return [q.x, q.y]; });
  }, id);
}
const near = (a, b, tol = 1) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) <= tol && Math.abs(p[1] - b[i][1]) <= tol);

// ── The footprint stays put ─────────────────────────────────────────────────

for (const view of VIEWS) {
  test(`${view}: more units in the stack or rows in the panel grow the shape upwards; the footprint stays put`, async ({ page }) => {
    const errors = trackPageErrors(page);
    await setup(page, [
      { id: 'S', type: 'iso_server', name: 'Stack', x: 200, y: 300, width: 140, height: 160, isoUnits: 3 },
      { id: 'P', type: 'iso_panel', name: 'Data', x: 600, y: 300, width: 144, height: 205, isoRows: [{ text: 'A', tone: 'safe' }, { text: 'B', tone: 'sensitive' }, { text: 'C', tone: 'neutral' }, { text: 'D', tone: 'neutral' }] },
    ]);
    await page.evaluate((m) => app.setViewMode(m), view);
    // Stack: 3 → 8 → 1 units.
    await page.evaluate(() => app.handleElementSelectionEvent('S'));
    const before = await footprint(page, 'S');
    const units = page.locator('#props-iso-units');
    for (const n of ['8', '1', '5']) {
      await units.fill(n); await units.press('Enter');
      await expect(page.locator(`${nodeSel('S')} [data-iso-part="unit"]`)).toHaveCount(Number(n));
      const after = await footprint(page, 'S');
      expect(near(before, after), `${view} stack ${n}: ${JSON.stringify([before, after])}`).toBe(true);
    }
    // Panel: 4 → 12 → 1 rows.
    await page.evaluate(() => app.handleElementSelectionEvent('P'));
    const p0 = await footprint(page, 'P');
    const add = page.locator('#props-iso-row-add');
    for (let i = 0; i < 8; i++) await add.click();
    await expect(page.locator(`${nodeSel('P')} [data-iso-part="row"]`)).toHaveCount(12);
    let p1 = await footprint(page, 'P');
    expect(near(p0, p1), `${view} panel 12: ${JSON.stringify([p0, p1])}`).toBe(true);
    for (let i = 0; i < 11; i++) await page.locator('button[data-iso-row-remove]').first().click();
    await expect(page.locator(`${nodeSel('P')} [data-iso-part="row"]`)).toHaveCount(1);
    p1 = await footprint(page, 'P');
    expect(near(p0, p1), `${view} panel 1: ${JSON.stringify([p0, p1])}`).toBe(true);
    expect(errors).toEqual([]);
  });
}

// ── Facing left or right ────────────────────────────────────────────────────

/** Screen direction (from the shape's centre) of the front face: the panel's rows, the screen's display, the stack's bands. */
async function frontSide(page, id) {
  return page.evaluate((id) => {
    const g = document.querySelector(`#layers-nodes-group > g[data-id="${id}"]`);
    const sides = [...g.querySelectorAll('[data-iso-part="side"]')].map((s) => s.getBoundingClientRect());
    const all = g.querySelector('[data-iso-part="top"]').getBoundingClientRect();
    const r = (sel) => { const e = g.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
    const f = r('[data-iso-part="row"], [data-iso-part="display"], [data-iso-part="band"]');
    if (!f) return null;
    const cx = (rc) => rc.x + rc.width / 2;
    void sides;
    return cx(f) < cx(all) ? 'left' : 'right';
  }, id);
}

test('Facing: left is the default; right turns the stack, panel and screen so their front faces right, in all three views', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  const els = [];
  for (const [i, t] of TYPES.slice(0, 3).entries()) {
    els.push(await sized(page, t, `L${i}`, { x: 150 + i * 330, y: 150 }));
    els.push(await sized(page, t, `R${i}`, { x: 150 + i * 330, y: 520, isoFacing: 'right' }));
  }
  await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
  for (const view of VIEWS) {
    await page.evaluate((m) => app.setViewMode(m), view);
    for (let i = 0; i < 3; i++) {
      expect(await frontSide(page, `L${i}`), `${view} ${TYPES[i]} left`).toBe('left');
      expect(await frontSide(page, `R${i}`), `${view} ${TYPES[i]} right`).toBe('right');
    }
  }
  expect(errors).toEqual([]);
});

test('Facing right: text on the shapes is not mirrored, and anchors still lie on the outline', async ({ page }) => {
  await setup(page);
  const els = [];
  for (const [i, t] of TYPES.entries()) els.push(await sized(page, t, `s${i}`, { x: 100 + i * 340, y: 250, isoFacing: 'right' }));
  await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
  for (const view of VIEWS) {
    await page.evaluate((m) => app.setViewMode(m), view);
    // Every text drawn on a shape reads left to right: its screen matrix keeps a positive determinant.
    const dets = await page.evaluate(() => [...document.querySelectorAll('#layers-nodes-group text')].map((t) => { const m = t.getScreenCTM(); return m.a * m.d - m.b * m.c; }));
    expect(dets.length).toBeGreaterThan(4);
    dets.forEach((d) => expect(d, view).toBeGreaterThan(0));
    if (view !== 'flat') continue;
    for (const [i, t] of TYPES.entries()) {
      const ok = await page.evaluate((id) => {
        const el = app.state.elements.find((e) => e.id === id), g = document.querySelector(`#layers-nodes-group > g[data-id="${id}"]`);
        const shapes = [...g.querySelectorAll('[data-iso-part="top"], [data-iso-part="side"]')];
        const svg = g.ownerSVGElement;
        return app.getFcAnchorPoints(el.type, el.width, el.height, false, el).map((a) => {
          for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
            const p = svg.createSVGPoint(); p.x = a.cx + dx; p.y = a.cy + dy;
            if (shapes.some((s) => s.isPointInFill(p) || s.isPointInStroke(p))) return true;
          }
          return false;
        });
      }, `s${i}`);
      expect(ok, t).toEqual([true, true, true, true]);
    }
  }
  // The left anchor is still on the left of the right one.
  const a = await page.evaluate(() => { const el = app.state.elements[0]; const p = app.getFcAnchorPoints(el.type, el.width, el.height, false, el); return [p.find((q) => q.id === 'left').cx, p.find((q) => q.id === 'right').cx]; });
  expect(a[0]).toBeLessThan(a[1]);
});

test('Properties: a labelled Left / Right toggle sets isoFacing in one undo step; review mode blocks it; it fits 375 px', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page, [
    { id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3 },
    { id: 'T', type: 'iso_screen', name: 'Console', x: 400, y: 100, width: 168, height: 215 },
    { id: 'L', type: 'iso_platform', name: 'Cluster', x: 100, y: 450, width: 420, height: 280 },
    { id: 'P', type: 'iso_panel', name: 'Data', x: 700, y: 100, width: 144, height: 205, isoRows: [{ text: 'A', tone: 'safe' }] },
  ]);
  for (const id of ['S', 'T', 'L', 'P']) {
    await page.evaluate((id) => app.handleElementSelectionEvent(id), id);
    const group = page.locator('#box-props-iso-facing');
    await expect(group, id).toBeVisible();
    await expect(group).toHaveAttribute('role', 'group');
    const left = group.locator('button[data-iso-facing="left"]'), right = group.locator('button[data-iso-facing="right"]');
    await expect(left).toHaveAttribute('aria-pressed', 'true');
    await expect(right).toHaveAttribute('aria-pressed', 'false');
    await right.focus(); await page.keyboard.press('Enter');
    expect(await page.evaluate((id) => app.state.elements.find((e) => e.id === id).isoFacing, id)).toBe('right');
    await expect(right).toHaveAttribute('aria-pressed', 'true');
    await expect(right).toHaveClass(/\bactive\b/);
    await expect(left).not.toHaveClass(/\bactive\b/);
    await page.evaluate(() => app.undo());
    expect(await page.evaluate((id) => app.state.elements.find((e) => e.id === id).isoFacing ?? 'left', id)).toBe('left');
    await page.evaluate(() => app.redo());
    expect(await page.evaluate((id) => app.state.elements.find((e) => e.id === id).isoFacing, id)).toBe('right');
    await left.click();
    expect(await page.evaluate((id) => app.state.elements.find((e) => e.id === id).isoFacing ?? 'left', id)).toBe('left');
  }
  // Review mode: the toggle is off and nothing changes.
  await page.evaluate(() => { app.state.reviewMode = true; app.refreshAppViewVisualWorkspace(); app.handleElementSelectionEvent('S'); });
  await expect(page.locator('#box-props-iso-facing button[data-iso-facing="right"]')).toBeDisabled();
  await page.evaluate(() => { app.state.reviewMode = false; app.refreshAppViewVisualWorkspace(); });
  // 375 px, coarse pointer: fits, 44 px targets.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => app.handleElementSelectionEvent('S'));
  if (await page.locator('#tab-props-trigger').isVisible()) await page.click('#tab-props-trigger');
  const box = page.locator('#box-props-iso');
  const fit = await box.evaluate((n) => [n.scrollWidth, n.clientWidth]);
  expect(fit[0]).toBeLessThanOrEqual(fit[1] + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const coarse = await page.evaluate(() => {
    const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } });
    return css.some((r) => r.media && /pointer:\s*coarse/.test(r.media.mediaText) && /iso-facing/.test(r.cssText) && /44px/.test(r.cssText));
  });
  expect(coarse).toBe(true);
  expect(errors).toEqual([]);
});

test('isoFacing: normalizeSession keeps right on 3D shapes only (left is the default and not stored)', async ({ page }) => {
  await setup(page);
  const raw = {
    elements: [
      { id: 'a', type: 'iso_server', name: 'a', x: 0, y: 0, isoFacing: 'right' },
      { id: 'b', type: 'iso_panel', name: 'b', x: 0, y: 0, isoFacing: 'left' },
      { id: 'c', type: 'iso_screen', name: 'c', x: 0, y: 0, isoFacing: 'up' },
      { id: 'd', type: 'iso_platform', name: 'd', x: 0, y: 0, isoFacing: { toString: 1 } },
      { id: 'e', type: 'process', name: 'e', x: 0, y: 0, isoFacing: 'right' },
      { id: 'f', type: 'iso_screen', name: 'f', x: 0, y: 0, isoFacing: 'RIGHT' },
    ],
    flows: [],
  };
  const out = await page.evaluate((raw) => JSON.parse(JSON.stringify(normalizeSession(raw).session.elements.map((e) => [e.id, e.isoFacing ?? null]))), raw);
  expect(out).toEqual([['a', 'right'], ['b', null], ['c', null], ['d', null], ['e', null], ['f', null]]);
});

test('isoFacing: copy/paste, duplicate, JSON round trip keep it; a Type switch keeps it between 3D shapes only', async ({ page }) => {
  await setup(page, [
    { id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3, isoFacing: 'right' },
    { id: 'L', type: 'iso_platform', name: 'Cluster', x: 50, y: 400, width: 500, height: 300, isoFacing: 'right' },
  ]);
  await page.evaluate(() => { app.state.selectedElementIds = ['S']; app.duplicateSelection(); });
  expect(await page.evaluate(() => app.state.elements[2].isoFacing)).toBe('right');
  await page.evaluate(() => app.undo());
  await page.evaluate(() => { app.state.selectedElementIds = ['S']; app.copySelection(); app.pasteSelection(); });
  expect(await page.evaluate(() => app.state.elements[app.state.elements.length - 1].isoFacing)).toBe('right');
  await page.evaluate(() => app.undo());
  const pick = () => page.evaluate(() => app.state.elements.map((e) => [e.id, e.isoFacing ?? null]));
  const before = await pick();
  expect(before).toEqual([['S', 'right'], ['L', 'right']]);
  const json = JSON.parse(await downloadText(page, '#btn-export'));
  await setup(page);
  await importJson(page, JSON.stringify(json));
  expect(await pick()).toEqual(before);
  // Type switch: another 3D shape keeps it; any other type drops it.
  const kept = await page.evaluate(() => { app.changeNodeType(app.state.elements[0].id, 'iso_screen'); return app.state.elements[0].isoFacing ?? null; });
  expect(kept).toBe('right');
  const dropped = await page.evaluate(() => { app.changeNodeType(app.state.elements[0].id, 'process'); return app.state.elements[0].isoFacing ?? null; });
  expect(dropped).toBe(null);
});

// ── The screen is lighter ───────────────────────────────────────────────────

test('the screen / terminal has a lighter default body; its display stays dark with coloured code lines', async ({ page }) => {
  await setup(page);
  const d = await defaults(page, 'iso_screen');
  const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255); };
  expect(d.fill).not.toBe('#1e3a8a');
  expect(lum(d.fill)).toBeGreaterThan(90);
  await page.evaluate(([el]) => { app.state.elements = [el]; app.refreshAppViewVisualWorkspace(); }, [await sized(page, 'iso_screen', 'T')]);
  const disp = await page.locator(`${nodeSel('T')} [data-iso-part="display"]`).getAttribute('fill');
  expect(lum(disp)).toBeLessThan(70);
  // Screens stored with the old default body get the new one; a colour the user chose stays.
  const fills = await page.evaluate(() => normalizeSession({ elements: [
    { id: 'a', type: 'iso_screen', name: 'a', x: 0, y: 0, fcFillColor: '#1e3a8a' },
    { id: 'b', type: 'iso_screen', name: 'b', x: 0, y: 0, fcFillColor: '#123456' },
    { id: 'c', type: 'fc_process', name: 'c', x: 0, y: 0, fcFillColor: '#1e3a8a' },
  ], flows: [] }).session.elements.map((e) => e.fcFillColor));
  expect(fills).toEqual([d.fill, '#123456', '#1e3a8a']);
});
