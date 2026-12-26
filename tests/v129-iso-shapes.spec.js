// 1.29: isometric data shapes in Data Nodes & Icons: server stack, data panel, screen / terminal and platform slab.
// Model components (threats, suggestions, live status), always drawn in 3D; the platform is a backdrop that carries
// the shapes standing on it (like the mind map boundary cloud) but is not a trust boundary.
const { test } = require('@playwright/test');
const { expect, openApp, demoSession, importJson, downloadText, trackPageErrors, openSettingsTab } = require('./helpers');

const TYPES = ['iso_server', 'iso_panel', 'iso_screen', 'iso_platform'];
const palId = (t) => `#pal-dg-${t.replace(/_/g, '-')}`;
const nodeSel = (id) => `#layers-nodes-group > g[data-id="${id}"]`;

async function setup(page, elements = [], flows = [], mutate = null) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openApp(page, { session: demoSession((s) => { s.elements = elements; s.flows = flows; s.threats = []; s.mitigations = []; if (mutate) mutate(s); }) });
}
const iso = (type, id, extra = {}) => ({ id, type, name: `N-${id}`, x: 100, y: 100, ...extra });
async function defaults(page, t) { return page.evaluate((t) => JSON.parse(JSON.stringify(DIAGRAM_SHAPES[t])), t); }
async function sized(page, type, id, extra = {}) { const d = await defaults(page, type); return iso(type, id, { width: d.w, height: d.h, ...extra }); }
const openSection = async (page) => {
  const btn = page.locator('#headingDataNodes button');
  if ((await btn.getAttribute('aria-expanded')) !== 'true') await btn.click();
  await expect(page.locator('#collapseDataNodes')).toHaveClass(/show/);
};
const parts = (page, id, part) => page.locator(`${nodeSel(id)} [data-iso-part="${part}"]`);

// ── Palette ──────────────────────────────────────────────────────────────────

test('the four shapes are in Data Nodes & Icons (no new palette group), searchable, with a preview and description', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  await openSection(page);
  const groups = await page.evaluate(() => PALETTE_GROUPS.map((g) => g[0]));
  expect(groups).not.toContain('iso');
  for (const t of TYPES) {
    const item = page.locator(`#collapseDataNodes > .accordion-body > .palette-item-container > ${palId(t)}`);
    await expect(item, t).toHaveCount(1);
    await expect(item).toHaveAttribute('data-type', t);
    await expect(item).toHaveAttribute('role', 'button');
    await expect(item).toHaveAttribute('tabindex', '0');
    await expect(item).toHaveAttribute('draggable', 'true');
    await expect(item.locator(`svg [data-dg-shape="${t}"]`)).toHaveCount(1);
    const d = await defaults(page, t);
    expect(d.desc.length).toBeGreaterThan(20);
    await expect(page.locator(`${palId(t)} + .palette-popover-panel`)).toContainText(d.desc);
  }
  // The section's one search box finds them.
  await page.fill('#data-nodes-search', 'server stack');
  await expect(page.locator(`${palId('iso_server')}`).locator('xpath=..')).not.toHaveClass(/dn-search-miss/);
  await expect(page.locator(`${palId('iso_panel')}`).locator('xpath=..')).toHaveClass(/dn-search-miss/);
  await page.fill('#data-nodes-search', '');
  expect(errors).toEqual([]);
});

test('click, Enter and drag add each shape with its defaults; hiding Data Nodes in a profile hides them', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  await openSection(page);
  for (const t of TYPES) {
    const item = page.locator(palId(t));
    await item.scrollIntoViewIfNeeded();
    await item.click();
    const d = await defaults(page, t);
    const n = await page.evaluate((t) => JSON.parse(JSON.stringify(app.state.elements.filter((x) => x.type === t).pop())), t);
    expect(n, t).toMatchObject({ type: t, name: d.name, width: d.w, height: d.h });
    await expect(page.locator(`${nodeSel(n.id)} [data-dg-shape="${t}"]`)).toHaveCount(1);
  }
  const els = await page.evaluate(() => JSON.parse(JSON.stringify(app.state.elements)));
  expect(els.find((e) => e.type === 'iso_server').isoUnits).toBe(3);
  const rows = els.find((e) => e.type === 'iso_panel').isoRows;
  expect(rows).toHaveLength(4);
  expect(rows.map((r) => r.tone)).toEqual(expect.arrayContaining(['sensitive', 'safe']));
  // Two panels never share their rows array.
  await page.locator(palId('iso_panel')).click();
  const shared = await page.evaluate(() => { const p = app.state.elements.filter((e) => e.type === 'iso_panel'); return p[0].isoRows === p[1].isoRows; });
  expect(shared).toBe(false);
  // Keyboard.
  await page.locator(palId('iso_screen')).focus();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => app.state.elements.filter((e) => e.type === 'iso_screen').length)).toBe(2);
  // Drag and drop.
  const dt = await page.evaluateHandle(() => new DataTransfer());
  await page.locator(palId('iso_platform')).dispatchEvent('dragstart', { dataTransfer: dt });
  const box = await page.locator('#canvas-svg').boundingBox();
  await page.locator('#canvas-svg').dispatchEvent('drop', { dataTransfer: dt, clientX: box.x + 500, clientY: box.y + 400 });
  expect(await page.evaluate(() => app.state.elements.filter((e) => e.type === 'iso_platform').length)).toBe(2);
  // View profiles: the items follow the Data Nodes & Icons group.
  await openSettingsTab(page, 'profiles');
  const sw = page.locator('#settings-palette-groups input[data-palette-group="data-nodes"]');
  await sw.uncheck();
  expect(await page.locator(palId('iso_server')).evaluate((n) => !!n.closest('.d-none'))).toBe(true);
  await sw.check();
  expect(await page.locator(palId('iso_server')).evaluate((n) => !!n.closest('.d-none'))).toBe(false);
  expect(errors).toEqual([]);
});

// ── Component semantics ─────────────────────────────────────────────────────

test('they are model components with the right threat library and subtypes; the platform is not a trust boundary', async ({ page }) => {
  await setup(page);
  const info = await page.evaluate((types) => types.map((t) => [t, MODEL_COMPONENT_TYPES.has(t), isDiagramNotation(t), app.libraryKeyFor({ type: t }), [...app.subtypesOf({ id: 'x', type: t, name: '' })]]), TYPES);
  expect(info).toEqual([
    ['iso_server', true, false, 'infrastructure', ['host']],
    ['iso_panel', true, false, 'datastore', []],
    ['iso_screen', true, false, 'infrastructure', ['workstation']],
    ['iso_platform', true, false, 'infrastructure', []],
  ]);
  // A server on a platform, a flow from it to a screen off the platform: no zone, no crossing.
  const els = [await sized(page, 'iso_platform', 'P', { x: 0, y: 0, width: 600, height: 400 }), await sized(page, 'iso_server', 'S', { x: 200, y: 100 }), await sized(page, 'iso_screen', 'T', { x: 900, y: 100 })];
  await page.evaluate(([els]) => { app.state.elements = els; app.state.flows = [{ id: 'F', name: 'f', sourceId: 'S', targetId: 'T', points: [], secProps: {} }]; app.refreshAppViewVisualWorkspace(); }, [els]);
  const a = await page.evaluate(() => { const t = app.computeTrustAnalysis(); return [t.zones.length, (t.nodeZones.get('S') || []).length, t.crossings.get('F').crosses]; });
  expect(a).toEqual([0, 0, false]);
  expect(await page.evaluate(() => app.modelComponents().map((e) => e.id).sort())).toEqual(['P', 'S', 'T']);
  // Suggestions are offered (not the empty state) for a panel.
  await page.click('#tab-suggest-trigger');
  await page.evaluate(() => { app.state.elements.push({ id: 'D', type: 'iso_panel', name: 'Customer data', x: 900, y: 500, width: 150, height: 200, isoRows: [] }); app.handleElementSelectionEvent('D'); });
  await expect(page.locator('#suggest-view-empty')).toBeHidden();
});

// ── Drawing ─────────────────────────────────────────────────────────────────

test('the server stack draws one unit per isoUnits with two lights and a slot each; 1 and 8 units', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  const s1 = await sized(page, 'iso_server', 'A', { isoUnits: 1 }), s8 = await sized(page, 'iso_server', 'B', { x: 400, isoUnits: 8, height: 300 });
  await page.evaluate(([a, b]) => { app.state.elements = [a, b]; app.refreshAppViewVisualWorkspace(); }, [s1, s8]);
  await expect(parts(page, 'A', 'unit')).toHaveCount(1);
  await expect(parts(page, 'B', 'unit')).toHaveCount(8);
  await expect(parts(page, 'B', 'light')).toHaveCount(16);
  await expect(parts(page, 'B', 'slot')).toHaveCount(8);
  // Small DOM: a stack of 8 stays well under 120 nodes.
  expect(await page.locator(`${nodeSel('B')} *`).count()).toBeLessThan(120);
  // The name is drawn under the stack.
  await expect(page.locator(`${nodeSel('B')} text`, { hasText: 'N-B' })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the data panel draws its rows as text with a tone each (1 and 12 rows); hostile text stays text', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  const rows12 = Array.from({ length: 12 }, (_, i) => ({ text: `Row ${i}`, tone: ['sensitive', 'safe', 'neutral'][i % 3] }));
  const p1 = await sized(page, 'iso_panel', 'P1', { isoRows: [{ text: '<img src=x onerror="window.__xss=1">', tone: 'sensitive' }] });
  const p12 = await sized(page, 'iso_panel', 'P12', { x: 400, isoRows: rows12, height: 420 });
  await page.evaluate(([a, b]) => { app.state.elements = [a, b]; app.refreshAppViewVisualWorkspace(); }, [p1, p12]);
  await expect(parts(page, 'P1', 'row')).toHaveCount(1);
  await expect(parts(page, 'P12', 'row')).toHaveCount(12);
  const tones = await parts(page, 'P12', 'row').evaluateAll((n) => n.map((x) => x.dataset.tone));
  expect(tones.slice(0, 3)).toEqual(['sensitive', 'safe', 'neutral']);
  const texts = await page.locator(`${nodeSel('P12')} text[data-iso-part="row-text"]`).allTextContents();
  expect(texts[0]).toContain('Row 0');
  expect(texts[11]).toContain('Row 11');
  await expect(page.locator(`${nodeSel('P1')} img`)).toHaveCount(0);
  await expect(page.locator(`${nodeSel('P1')} text[data-iso-part="row-text"]`)).toContainText('<img');
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  // Small DOM: 12 rows stay well under 120 nodes. The caption is the element's name.
  expect(await page.locator(`${nodeSel('P12')} *`).count()).toBeLessThan(120);
  await expect(page.locator(`${nodeSel('P12')} text`, { hasText: 'N-P12' })).toHaveCount(1);
  // Sensitive and safe rows keep different, readable colours on the dark canvas too.
  await page.evaluate(() => { if (app.canvasTheme !== 'dark') app.toggleCanvasTheme(); app.refreshAppViewVisualWorkspace(); });
  const fills = await page.locator(`${nodeSel('P12')} text[data-iso-part="row-text"]`).evaluateAll((n) => n.slice(0, 3).map((x) => getComputedStyle(x).fill));
  expect(new Set(fills).size).toBe(3);
  expect(errors).toEqual([]);
});

test('every shape draws in the flat view and both isometric views, on light and dark canvas, without errors', async ({ page }) => {
  const errors = trackPageErrors(page);
  await setup(page);
  const els = [];
  for (const [i, t] of TYPES.entries()) els.push(await sized(page, t, `s${i}`, { x: 100 + i * 300, y: 200 }));
  await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
  for (const mode of ['flat', 'ne-isometric', 'nw-isometric']) {
    await page.evaluate((m) => app.setViewMode(m), mode);
    for (const [i, t] of TYPES.entries()) {
      await expect(page.locator(`${nodeSel(`s${i}`)} [data-dg-shape="${t}"]`), `${mode} ${t}`).toHaveCount(1);
      expect(await page.locator(`${nodeSel(`s${i}`)} [data-iso-part="top"]`).count(), `${mode} ${t}`).toBeGreaterThan(0);
    }
  }
  expect(errors).toEqual([]);
});

test('connector anchors lie on the visible 3D outline in the flat view', async ({ page }) => {
  await setup(page);
  const els = [];
  for (const [i, t] of TYPES.entries()) els.push(await sized(page, t, `s${i}`, { x: 100 + i * 320, y: 200 }));
  await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [els]);
  for (const [i, t] of TYPES.entries()) {
    const ok = await page.evaluate((id) => {
      const el = app.state.elements.find((e) => e.id === id), g = document.querySelector(`#layers-nodes-group > g[data-id="${id}"]`);
      const shapes = [...g.querySelectorAll('[data-iso-part="top"], [data-iso-part="side"]')];
      const anchors = app.getFcAnchorPoints(el.type, el.width, el.height, false, el);
      const svg = g.ownerSVGElement;
      return anchors.map((a) => {
        // On the outline: the point itself, or one within 3 px of it, is inside a drawn face.
        for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
          const p = svg.createSVGPoint(); p.x = a.cx + dx; p.y = a.cy + dy;
          if (shapes.some((s) => s.isPointInFill(p) || s.isPointInStroke(p))) return [a.id, true];
        }
        return [a.id, false, a.cx, a.cy];
      });
    }, `s${i}`);
    expect(ok.map((r) => r[1]), `${t} ${JSON.stringify(ok)}`).toEqual([true, true, true, true]);
  }
});

test('the platform draws behind other shapes and carries the shapes standing on it (mouse and arrow keys)', async ({ page }) => {
  await setup(page);
  const s = await sized(page, 'iso_server', 'S', { x: 200, y: 150 });
  const p = await sized(page, 'iso_platform', 'P', { x: 100, y: 100, width: 500, height: 360 });
  const o = await sized(page, 'iso_screen', 'O', { x: 1000, y: 600 });
  await page.evaluate(([els]) => { app.state.elements = els; app.refreshAppViewVisualWorkspace(); }, [[s, p, o]]);
  const order = () => page.locator('#layers-nodes-group > g[data-id]').evaluateAll((n) => n.map((x) => x.dataset.id));
  expect((await order())[0]).toBe('P');
  const pos = () => page.evaluate(() => Object.fromEntries(app.state.elements.map((e) => [e.id, [e.x, e.y]])));
  // Arrow keys: the server moves with it, the screen elsewhere stays.
  await page.evaluate(() => app.handleElementSelectionEvent('P'));
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  const before = await pos();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const after = await pos();
  const dx = after.P[0] - before.P[0];
  expect(dx).toBeGreaterThan(0);
  expect(after.S).toEqual([before.S[0] + dx, before.S[1]]);
  expect(after.O).toEqual(before.O);
  // Mouse drag on the platform's slab.
  const top = await page.locator(`${nodeSel('P')} [data-iso-part="top"]`).first().boundingBox();
  await page.mouse.move(top.x + top.width * 0.5, top.y + top.height * 0.85);
  await page.mouse.down();
  await page.mouse.move(top.x + top.width * 0.5 + 80, top.y + top.height * 0.85 + 40, { steps: 8 });
  await page.mouse.up();
  const dragged = await pos();
  const ddx = dragged.P[0] - after.P[0];
  expect(ddx).toBeGreaterThan(20);
  expect(dragged.S[0] - after.S[0]).toBe(ddx);
  expect(dragged.O).toEqual(before.O);
});

// ── Properties ──────────────────────────────────────────────────────────────

test('Properties: the stack count (1–8) changes the units in one undo step and keeps the units\' proportions', async ({ page }) => {
  await setup(page, [{ id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3 }]);
  await page.evaluate(() => app.handleElementSelectionEvent('S'));
  const input = page.locator('#props-iso-units');
  await expect(input).toBeVisible();
  await expect(page.locator('label[for="props-iso-units"]')).toContainText(/units/i);
  await expect(page.locator('#box-props-iso-rows')).toBeHidden();
  await input.fill('6'); await input.press('Enter');
  await expect(parts(page, 'S', 'unit')).toHaveCount(6);
  const h6 = await page.evaluate(() => app.state.elements[0].height);
  expect(h6).toBeGreaterThan(160);
  await input.fill('99'); await input.press('Enter');
  expect(await page.evaluate(() => app.state.elements[0].isoUnits)).toBe(8);
  await expect(input).toHaveValue('8');
  await page.evaluate(() => app.undo());
  expect(await page.evaluate(() => [app.state.elements[0].isoUnits, app.state.elements[0].height])).toEqual([6, h6]);
  await page.evaluate(() => app.redo());
  expect(await page.evaluate(() => app.state.elements[0].isoUnits)).toBe(8);
});

test('review mode blocks the stack count and adding or removing rows, but not row text', async ({ page }) => {
  await setup(page, [
    { id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3 },
    { id: 'P', type: 'iso_panel', name: 'Data', x: 400, y: 100, width: 150, height: 200, isoRows: [{ text: 'A', tone: 'safe' }, { text: 'B', tone: 'safe' }] },
  ]);
  await page.evaluate(() => { app.state.reviewMode = true; app.refreshAppViewVisualWorkspace(); app.handleElementSelectionEvent('S'); });
  await expect(page.locator('#props-iso-units')).toBeDisabled();
  await page.evaluate(() => app.handleElementSelectionEvent('P'));
  await expect(page.locator('#props-iso-row-add')).toBeDisabled();
  await expect(page.locator('button[data-iso-row-remove]').first()).toBeDisabled();
  const text = page.locator('input[data-iso-row-text]').first();
  await text.fill('Changed'); await text.press('Enter');
  expect(await page.evaluate(() => [app.state.elements[1].isoRows[0].text, app.state.elements[1].height, app.state.elements[0].isoUnits])).toEqual(['Changed', 200, 3]);
});

test('Properties: the panel rows editor adds, edits and removes rows (labelled, keyboard, max 12) and fits 375 px', async ({ page }) => {
  await setup(page, [{ id: 'P', type: 'iso_panel', name: 'Customer data', x: 100, y: 100, width: 150, height: 200, isoRows: [{ text: 'Name', tone: 'safe' }, { text: 'Card number', tone: 'sensitive' }] }]);
  await page.evaluate(() => app.handleElementSelectionEvent('P'));
  const box = page.locator('#box-props-iso-rows');
  await expect(box).toBeVisible();
  await expect(page.locator('#box-props-iso-units')).toBeHidden();
  const texts = box.locator('input[data-iso-row-text]'), tones = box.locator('select[data-iso-row-tone]');
  await expect(texts).toHaveCount(2);
  // Every control has an accessible name.
  for (const sel of ['input[data-iso-row-text]', 'select[data-iso-row-tone]', 'button[data-iso-row-remove]']) {
    const names = await box.locator(sel).evaluateAll((n) => n.map((x) => x.getAttribute('aria-label') || (x.labels && x.labels[0] && x.labels[0].textContent) || ''));
    names.forEach((n) => expect(n.trim().length, sel).toBeGreaterThan(0));
  }
  await expect(texts.first()).toHaveAttribute('maxlength', '60');
  // Edit text and tone.
  await texts.first().fill('Full name'); await texts.first().press('Enter');
  await tones.nth(1).selectOption('neutral');
  expect(await page.evaluate(() => app.state.elements[0].isoRows)).toEqual([{ text: 'Full name', tone: 'safe' }, { text: 'Card number', tone: 'neutral' }]);
  await expect(page.locator(`${nodeSel('P')} text[data-iso-part="row-text"]`).first()).toContainText('Full name');
  // Add with the keyboard; focus goes to the new row's text box.
  const add = page.locator('#props-iso-row-add');
  await add.focus(); await page.keyboard.press('Enter');
  await expect(texts).toHaveCount(3);
  await expect(texts.nth(2)).toBeFocused();
  await page.keyboard.type('Email');
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => app.state.elements[0].isoRows[2])).toEqual({ text: 'Email', tone: 'neutral' });
  await expect(parts(page, 'P', 'row')).toHaveCount(3);
  // Remove the first; undo brings it back.
  await box.locator('button[data-iso-row-remove]').first().click();
  expect(await page.evaluate(() => app.state.elements[0].isoRows.map((r) => r.text))).toEqual(['Card number', 'Email']);
  await page.evaluate(() => app.undo());
  expect(await page.evaluate(() => app.state.elements[0].isoRows.map((r) => r.text))).toEqual(['Full name', 'Card number', 'Email']);
  // At most 12 rows: the add button turns off.
  await page.evaluate(() => app.handleElementSelectionEvent('P'));
  for (let i = 0; i < 12; i++) if (await add.isEnabled()) await add.click();
  expect(await page.evaluate(() => app.state.elements[0].isoRows.length)).toBe(12);
  await expect(add).toBeDisabled();
  // At least 1 row: the last remove button turns off.
  await page.evaluate(() => { app.state.elements[0].isoRows = [{ text: 'Only', tone: 'safe' }]; app.handleElementSelectionEvent('P'); });
  await expect(box.locator('button[data-iso-row-remove]')).toBeDisabled();
  // 375 px: the editor fits without sideways scrolling.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.evaluate(() => { app.state.elements[0].isoRows = [{ text: 'A long row text that fills most of the sixty characters!!', tone: 'sensitive' }]; app.handleElementSelectionEvent('P'); });
  if (await page.locator('#tab-props-trigger').isVisible()) await page.click('#tab-props-trigger');
  const fit = await box.evaluate((n) => [n.scrollWidth, n.clientWidth]);
  expect(fit[0]).toBeLessThanOrEqual(fit[1] + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

// ── Validation ──────────────────────────────────────────────────────────────

test('normalizeSession clamps counts, caps rows and text, fixes tones and drops the fields on other types', async ({ page }) => {
  await setup(page);
  const long = 'x'.repeat(200);
  const raw = {
    elements: [
      { id: 'a', type: 'iso_server', name: 'a', x: 0, y: 0, isoUnits: 99 },
      { id: 'b', type: 'iso_server', name: 'b', x: 0, y: 0, isoUnits: -4 },
      { id: 'c', type: 'iso_server', name: 'c', x: 0, y: 0, isoUnits: 'lots' },
      { id: 'd', type: 'iso_panel', name: 'd', x: 0, y: 0, isoRows: [...Array.from({ length: 20 }, (_, i) => ({ text: `r${i}`, tone: 'safe' }))] },
      { id: 'e', type: 'iso_panel', name: 'e', x: 0, y: 0, isoRows: [{ text: long, tone: 'evil' }, 'not a row', null, { text: { toString: 1 }, tone: 'sensitive' }, { text: 'ok\u0000\nline', tone: 'neutral' }] },
      { id: 'f', type: 'iso_panel', name: 'f', x: 0, y: 0, isoRows: 'nope' },
      { id: 'g', type: 'process', name: 'g', x: 0, y: 0, isoUnits: 5, isoRows: [{ text: 'x', tone: 'safe' }] },
      { id: 'h', type: 'iso_server', name: 'h', x: 0, y: 0, isoUnits: 2.7, isoRows: [{ text: 'x', tone: 'safe' }] },
    ],
    flows: [], threats: [],
  };
  const out = await page.evaluate((raw) => {
    const m = normalizeSession(raw).session;
    return Object.fromEntries(m.elements.map((e) => [e.id, { u: e.isoUnits, r: e.isoRows }]));
  }, raw);
  expect(out.a.u).toBe(8);
  expect(out.b.u).toBe(1);
  expect(out.c.u).toBe(3);
  expect(out.h.u).toBe(3);
  expect(out.h.r).toBeUndefined();
  expect(out.d.r).toHaveLength(12);
  expect(out.e.r).toEqual([{ text: 'x'.repeat(60), tone: 'neutral' }, { text: '', tone: 'sensitive' }, { text: 'ok line', tone: 'neutral' }]);
  expect(out.f.r).toEqual([]);
  expect(out.g).toEqual({ u: undefined, r: undefined });
});

// ── Live status ─────────────────────────────────────────────────────────────

const SOURCE = { id: 'src-local', name: 'Local', kind: 'csv', url: 'tt-fake/status.csv' };
const GREEN = '#198754';
const RULES = [{ when: 'eq', value: 'up', fill: GREEN, stroke: GREEN }];
const check = (key) => ({ enabled: true, check: { kind: 'source', sourceId: SOURCE.id, key }, rules: RULES });

test('live status: the server stack colours its lights (no dot, tooltip on the shape); the others show the dot', async ({ page }) => {
  const errors = trackPageErrors(page);
  await page.route('**/tt-fake/status.csv', (route) => route.fulfill({ status: 200, contentType: 'text/csv', body: 'name,status\nsrv,up\npan,up\nscr,up\nplt,up\n' }));
  const els = [
    iso('iso_server', 'srv', { width: 140, height: 160, isoUnits: 2, liveStatus: check('srv') }),
    iso('iso_panel', 'pan', { x: 400, width: 150, height: 200, isoRows: [{ text: 'a', tone: 'safe' }], liveStatus: check('pan') }),
    iso('iso_screen', 'scr', { x: 700, width: 170, height: 200, liveStatus: check('scr') }),
    iso('iso_platform', 'plt', { x: 100, y: 500, width: 400, height: 260, liveStatus: check('plt') }),
  ];
  await setup(page, els, [], (s) => { s.statusSources = [SOURCE]; });
  await page.evaluate(async () => { app.setLiveStatus(true, { refresh: false }); await app.refreshLiveStatus({ manual: true }); });
  await expect(page.locator(`${nodeSel('srv')} .live-status-ind`)).toHaveCount(0);
  await expect(page.locator(`${nodeSel('srv')} > title.live-status-tip`)).toHaveCount(1);
  expect(await page.locator(`${nodeSel('srv')} > title.live-status-tip`).textContent()).toContain('up');
  const lights = await parts(page, 'srv', 'light').evaluateAll((n) => n.map((x) => x.getAttribute('fill')));
  expect(lights).toHaveLength(4);
  lights.forEach((c) => expect(c).toBe(GREEN));
  // The body keeps its own colours.
  expect(await page.evaluate(() => app.liveNodeView(app.state.elements[0]).fcFillColor)).toBeUndefined();
  for (const id of ['pan', 'scr', 'plt']) await expect(page.locator(`${nodeSel(id)} .live-status-ind`), id).toHaveCount(1);
  expect(errors).toEqual([]);
});

// ── Persistence, clipboard, exports ─────────────────────────────────────────

test('copy/paste, duplicate, undo and a JSON export → import round trip keep the new fields', async ({ page }) => {
  const rows = [{ text: 'IBAN', tone: 'sensitive' }, { text: 'Country', tone: 'safe' }];
  await setup(page, [
    { id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 230, isoUnits: 5, groupId: 'g-1' },
    { id: 'P', type: 'iso_panel', name: 'Payments', x: 400, y: 100, width: 150, height: 180, isoRows: rows, groupId: 'g-1', locked: true },
    { id: 'T', type: 'iso_screen', name: 'Console', x: 700, y: 100, width: 170, height: 200 },
    { id: 'L', type: 'iso_platform', name: 'Cluster', x: 50, y: 400, width: 500, height: 300 },
  ]);
  await page.evaluate(() => { app.state.selectedElementIds = ['S', 'P']; app.duplicateSelection(); });
  const dup = await page.evaluate(() => JSON.parse(JSON.stringify(app.state.elements.slice(4))));
  expect(dup.map((e) => e.type)).toEqual(['iso_server', 'iso_panel']);
  expect(dup[0].isoUnits).toBe(5);
  expect(dup[1].isoRows).toEqual(rows);
  expect(dup[0].groupId).toBe(dup[1].groupId);
  expect(dup[0].groupId).not.toBe('g-1');
  // The copy's rows are its own.
  expect(await page.evaluate(() => app.state.elements[5].isoRows === app.state.elements[1].isoRows)).toBe(false);
  await page.evaluate(() => app.undo());
  expect(await page.evaluate(() => app.state.elements.length)).toBe(4);
  const pick = () => page.evaluate(() => app.state.elements.map((e) => [e.id, e.type, e.isoUnits ?? null, e.isoRows ?? null, e.locked ?? null, e.groupId ?? null]));
  const before = await pick();
  const json = JSON.parse(await downloadText(page, '#btn-export'));
  await setup(page);
  await importJson(page, JSON.stringify(json));
  expect(await pick()).toEqual(before);
  for (const t of TYPES) await expect(page.locator(`#layers-nodes-group [data-dg-shape="${t}"]`), t).toHaveCount(1);
});

test('Markdown report lists the panel rows as text; Mermaid uses plain nodes; PNG export draws the shapes', async ({ page }) => {
  await setup(page, [
    { id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3 },
    { id: 'P', type: 'iso_panel', name: 'Payments', x: 400, y: 100, width: 150, height: 180, isoRows: [{ text: 'IBAN | number', tone: 'sensitive' }, { text: 'Country', tone: 'safe' }] },
    { id: 'T', type: 'iso_screen', name: 'Console', x: 700, y: 100, width: 170, height: 200 },
    { id: 'L', type: 'iso_platform', name: 'Cluster', x: 50, y: 400, width: 500, height: 300 },
  ], [{ id: 'f1', name: 'reads', sourceId: 'S', targetId: 'P', points: [], secProps: {} }]);
  const mmd = await downloadText(page, '#btn-export-mermaid');
  for (const name of ['Stack', 'Payments', 'Console', 'Cluster']) expect(mmd).toMatch(new RegExp(`n\\d+\\("${name}"\\)`));
  const md = await downloadText(page, '#btn-export-markdown');
  const components = (md.split('## Components')[1] || '');
  expect(components).toContain('Payments');
  expect(components).toContain('Server stack');
  expect(md).toMatch(/IBAN \\\| number \(sensitive\)/);
  expect(md).toContain('Country (safe)');
  // PNG export serialises the shapes.
  await page.evaluate(() => {
    window.__svgOut = [];
    const orig = XMLSerializer.prototype.serializeToString;
    XMLSerializer.prototype.serializeToString = function (n) { const s = orig.call(this, n); window.__svgOut.push(s); return s; };
  });
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-canvas-save-png')]);
  expect(download.suggestedFilename()).toMatch(/\.png$/);
  const svg = await page.evaluate(() => window.__svgOut.find((s) => s.includes('canvas-transform-group')) || '');
  for (const t of TYPES) expect(svg, t).toContain(`data-dg-shape="${t}"`);
  await page.emulateMedia({ media: 'print' });
  for (const t of TYPES) await expect(page.locator(`#layers-nodes-group [data-dg-shape="${t}"]`).first(), t).toBeVisible();
});

test('the Help guide and the Type dropdown know the four shapes', async ({ page }) => {
  await setup(page, [{ id: 'S', type: 'iso_server', name: 'Stack', x: 100, y: 100, width: 140, height: 160, isoUnits: 3 }]);
  const help = page.locator('#help-palette-data-nodes');
  for (const t of TYPES) await expect(help.locator(`[data-help-thumb="${palId(t).slice(1)}"]`), t).toHaveCount(1);
  await expect(help).toContainText('Server stack');
  await expect(help).toContainText('Platform');
  expect(await page.evaluate(() => app.legendTypeLabel('iso_server'))).toBe('Server stack');
  await page.evaluate(() => app.handleElementSelectionEvent('S'));
  const opts = await page.locator('#props-node-type option').evaluateAll((o) => o.map((x) => x.value));
  for (const t of TYPES) expect(opts).toContain(t);
  // Changing a server into a panel gives it rows and drops the stack count.
  await page.locator('#props-node-type').selectOption('iso_panel');
  const e = await page.evaluate(() => JSON.parse(JSON.stringify(app.state.elements[0])));
  expect(e.type).toBe('iso_panel');
  expect(e.isoUnits).toBeUndefined();
  expect(e.isoRows.length).toBeGreaterThan(0);
});

test('performance: 40 eight-unit stacks and twelve-row panels render quickly', async ({ page }) => {
  await setup(page);
  const rows = Array.from({ length: 12 }, (_, i) => ({ text: `Row number ${i}`, tone: ['sensitive', 'safe', 'neutral'][i % 3] }));
  const ms = await page.evaluate((rows) => {
    const els = [];
    for (let i = 0; i < 40; i++) els.push(i % 2 ? { id: `p${i}`, type: 'iso_panel', name: `P${i}`, x: (i % 10) * 220, y: Math.floor(i / 10) * 480, width: 150, height: 420, isoRows: rows }
      : { id: `s${i}`, type: 'iso_server', name: `S${i}`, x: (i % 10) * 220, y: Math.floor(i / 10) * 480, width: 140, height: 300, isoUnits: 8 });
    app.state.elements = els;
    app.refreshAppViewVisualWorkspace();
    const t0 = performance.now();
    for (let k = 0; k < 3; k++) app.renderSvgDiagramElements();
    return (performance.now() - t0) / 3;
  }, rows);
  expect(ms).toBeLessThan(400);
});

test('a 3D shape whose name is only spaces keeps the diagram bounds finite and draws no caption backdrop', async ({ page }) => {
  await openApp(page);
  const r = await page.evaluate(() => {
    app.state.elements.splice(0, app.state.elements.length, { id: 's', type: 'iso_server', name: '   ', x: 100, y: 100, width: 130, height: 160, isoUnits: 3 });
    app.renderSvgDiagramElements();
    const b = app.getIsometricBoundingBox ? app.getIsometricBoundingBox() : null;
    return { b, bg: document.querySelectorAll('#layers-nodes-group [data-id="s"] [data-iso-part="caption-bg"]').length };
  });
  expect(r.bg).toBe(0);
  if (r.b) for (const v of Object.values(r.b)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
});
