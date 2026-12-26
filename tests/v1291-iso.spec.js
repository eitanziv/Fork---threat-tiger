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

// ── Turned shapes in the isometric views: anchors and the node box ─────────
// Flows are routed in the canvas's own (model) coordinates, where an anchor's id is the side of the node box it leaves
// from (the stub of an orthogonal route heads that way). A footprint turned on the ground must relabel its points.

const FACINGS = ['left', 'right'];
const TWO_ROWS = [{ text: 'A', tone: 'safe' }, { text: 'B', tone: 'sensitive' }];

for (const view of VIEWS) {
  test(`${view}: every anchor id names the side of the footprint it is on, for both facings and every 3D shape`, async ({ page }) => {
    await setup(page);
    const els = [];
    for (const [i, t] of TYPES.entries()) for (const [j, f] of FACINGS.entries()) els.push(await sized(page, t, `${t}-${f}`, { x: 100 + i * 450, y: 100 + j * 450, ...(f === 'right' ? { isoFacing: 'right' } : {}) }));
    await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
    await page.evaluate((m) => app.setViewMode(m), view);
    const res = await page.evaluate((view) => app.state.elements.map((el) => {
      const a = app.getFcAnchorPoints(el.type, el.width, el.height, false, el), by = (id) => a.find((p) => p.id === id);
      if (view === 'flat') return [el.id, by('left').cx < by('right').cx && by('top').cy < by('bottom').cy];
      // Isometric: the four footprint points sit straight left / right / above / below its centre in the node box.
      const cx = a.reduce((s, p) => s + p.cx, 0) / 4, cy = a.reduce((s, p) => s + p.cy, 0) / 4;
      const side = (p) => { const dx = p.cx - cx, dy = p.cy - cy; return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom'); };
      return [el.id, a.every((p) => side(p) === p.id), a.map((p) => `${p.id}→${side(p)}`).join(' ')];
    }), view);
    res.forEach(([id, ok, info]) => expect(ok, `${view} ${id}: ${info || ''}`).toBe(true));
  });
}

for (const view of ['ne-isometric', 'nw-isometric']) {
  test(`${view}: an orthogonal flow from a turned or unturned shape's left anchor to a shape on its left leaves leftwards, not back over the shape`, async ({ page }) => {
    await setup(page);
    const els = [], flows = [];
    for (const [i, t] of TYPES.slice(0, 3).entries()) for (const [j, f] of FACINGS.entries()) {
      const id = `${t}-${f}`;
      els.push(await sized(page, t, id, { x: 600, y: 100 + (i * 2 + j) * 330, ...(f === 'right' ? { isoFacing: 'right' } : {}) }));
      els.push({ id: `T-${id}`, type: 'fc_process', name: 'T', x: 100, y: 100 + (i * 2 + j) * 330 + 40, width: 120, height: 60 });
      flows.push({ id: `F-${id}`, sourceId: id, targetId: `T-${id}`, sourceAnchor: 'left', targetAnchor: 'right', curveStyle: 'orthogonal', name: '' });
    }
    await page.evaluate(([els, flows]) => { app.state.elements = els; app.state.flows = flows; app.refreshAppViewVisualWorkspace(); }, [els, flows]);
    await page.evaluate((m) => app.setViewMode(m), view);
    const res = await page.evaluate(() => app.state.flows.map((f) => {
      const el = app.state.elements.find((e) => e.id === f.sourceId);
      const a = app.getFcAnchorPoints(el.type, el.width, el.height, false, el);
      const xs = a.map((p) => el.x + p.cx), ys = a.map((p) => el.y + p.cy);
      const box = { l: Math.min(...xs) + 1, r: Math.max(...xs) - 1, t: Math.min(...ys) + 1, b: Math.max(...ys) - 1 };
      const r = app.flowRoute(f), pts = [r.startPt, ...r.controlPoints, r.endPt];
      // Sample every leg: no point strictly inside the footprint.
      let inside = 0;
      for (let i = 1; i < pts.length; i++) for (let k = 1; k < 20; k++) {
        const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k / 20, y = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k / 20;
        if (x > box.l && x < box.r && y > box.t && y < box.b) inside++;
      }
      const start = pts[0], first = pts[1];
      return [f.id, inside, first[0] < start[0] - 1 && Math.abs(first[1] - start[1]) < 0.5, start[0] <= box.l + 1.5];
    }));
    res.forEach(([id, inside, leftwards, onLeft]) => {
      expect(inside, `${view} ${id}: route crosses the source`).toBe(0);
      expect(leftwards, `${view} ${id}: first leg heads left`).toBe(true);
      expect(onLeft, `${view} ${id}: leaves from the footprint's left side`).toBe(true);
    });
  });
}

/** The footprint (the lowest box's drawn outline, z = 0) in the node box's own coordinates. */
async function footprintBox(page, id) {
  return page.evaluate((id) => {
    const g = document.querySelector(`#layers-nodes-group > g[data-id="${id}"]`);
    const path = g.querySelector('[data-iso-part="outline"]');   // the first box drawn: the bottom unit / the panel / the screen's foot
    const nums = path.getAttribute('d').replace(/[ML]/g, ' ').trim().split(/[\s,]+/).map(Number);
    const pts = []; for (let i = 2; i < nums.length - 2; i += 2) pts.push([nums[i], nums[i + 1]]);   // base points (the two top ends left out)
    const gm = g.getCTM().inverse().multiply(path.getCTM()), svg = g.ownerSVGElement;
    const q = pts.map(([x, y]) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(gm); });
    return { l: Math.min(...q.map((p) => p.x)), r: Math.max(...q.map((p) => p.x)), t: Math.min(...q.map((p) => p.y)), b: Math.max(...q.map((p) => p.y)) };
  }, id);
}
/** The whole model's ground rectangle (A × B at z = 0, the screen's too) in the node box's coordinates. */
async function groundBox(page, id) {
  return page.evaluate((id) => {
    const el = app.state.elements.find((e) => e.id === id), pr = app.isoProjector(el.type, el.width, el.height, el), { N } = pr;
    const q = [[0, 0], [N.A, 0], [0, N.B], [N.A, N.B]].map(([x, y]) => pr.P(x, y, 0));
    return { l: Math.min(...q.map((p) => p.x)), r: Math.max(...q.map((p) => p.x)), t: Math.min(...q.map((p) => p.y)), b: Math.max(...q.map((p) => p.y)) };
  }, id);
}

for (const view of ['ne-isometric', 'nw-isometric']) {
  test(`${view}: a shape's footprint stays inside its node box for both facings, also with one or many units / rows`, async ({ page }) => {
    await setup(page);
    const els = [];
    const variants = [];
    for (const t of TYPES) {
      variants.push([t, {}]);
      if (t === 'iso_server') variants.push([t, { isoUnits: 1 }], [t, { isoUnits: 8 }]);
      if (t === 'iso_panel') variants.push([t, { isoRows: TWO_ROWS.slice(0, 1) }], [t, { isoRows: Array.from({ length: 12 }, () => TWO_ROWS[0]) }]);
    }
    let n = 0;
    for (const [t, extra] of variants) for (const f of FACINGS) {
      const base = await sized(page, t, `v${n}`, { x: 100 + (n % 6) * 420, y: 100 + Math.floor(n / 6) * 700, ...(f === 'right' ? { isoFacing: 'right' } : {}) });
      const el = { ...base, ...extra };
      if (extra.isoUnits || extra.isoRows) el.height = await page.evaluate(([b, e]) => app.isoHeightFor(b, e), [base, el]);
      els.push(el); n++;
    }
    await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
    await page.evaluate((m) => app.setViewMode(m), view);
    for (const el of els) {
      const fb = await groundBox(page, el.id), drawn = await footprintBox(page, el.id);
      // The drawn bottom outline lies within the ground rectangle (the check measures what is drawn).
      expect(drawn.l >= fb.l - 1 && drawn.r <= fb.r + 1 && drawn.t >= fb.t - 1 && drawn.b <= fb.b + 1, `${el.id} ${JSON.stringify([drawn, fb])}`).toBe(true);
      const info = `${view} ${el.type} ${el.isoFacing || 'left'} ${el.isoUnits || ''}${el.isoRows ? el.isoRows.length + ' rows' : ''} ${el.width}×${el.height}: ${JSON.stringify(fb)}`;
      expect(fb.l, info).toBeGreaterThanOrEqual(-2);
      expect(fb.t, info).toBeGreaterThanOrEqual(-2);
      expect(fb.r, info).toBeLessThanOrEqual(el.width + 2);
      expect(fb.b, info).toBeLessThanOrEqual(el.height + 2);
    }
  });
}

test('a turned screen in the isometric views: a marquee round the lower part of the drawn shape selects it; the footprint stays put as it turns back', async ({ page }) => {
  await setup(page, [{ id: 'T', type: 'iso_screen', name: 'Console', x: 400, y: 200, width: 168, height: 215, isoFacing: 'right' }]);
  await page.evaluate(() => app.setViewMode('ne-isometric'));
  // The lowest strip of the drawn footprint, in canvas coordinates.
  const fb = await groundBox(page, 'T');
  await page.evaluate(([fb]) => { app.state.selectedElementIds = []; app.evaluateBoxSelectionIntersections(400 + fb.l - 5, 200 + fb.b - 12, fb.r - fb.l + 10, 20); }, [fb]);
  expect(await page.evaluate(() => app.state.selectedElementIds)).toEqual(['T']);
  // Units and rows still keep a turned shape's base (the 1.29.1 guarantee).
  await page.evaluate(() => { app.state.elements.push({ id: 'S', type: 'iso_server', name: 'Stack', x: 900, y: 300, width: 140, height: 160, isoUnits: 3, isoFacing: 'right' }); app.refreshAppViewVisualWorkspace(); app.handleElementSelectionEvent('S'); });
  for (const view of ['ne-isometric', 'nw-isometric']) {
    await page.evaluate((m) => app.setViewMode(m), view);
    await page.evaluate(() => app.handleElementSelectionEvent('S'));
    const units = page.locator('#props-iso-units');
    await units.fill('3'); await units.press('Enter');
    const before = await footprint(page, 'S');
    for (const k of ['8', '1', '3']) {
      await units.fill(k); await units.press('Enter');
      await expect(page.locator(`${nodeSel('S')} [data-iso-part="unit"]`)).toHaveCount(Number(k));
      const after = await footprint(page, 'S');
      expect(near(before, after), `${view} turned stack ${k}: ${JSON.stringify([before, after])}`).toBe(true);
    }
  }
});
