// 1.28.4 live status fixes:
// - a followed node whose status check cannot run (deleted source, check off) neither decides the flow nor colours its
//   traffic: the flow's own check applies, its line stays visible and the Status check section stays unfolded;
// - the line under followed traffic is hidden only while the flow's own status check is not in use;
// - a cloud stencil shape whose matching rule has an icon stays icon-only (no card, no status dot), as the rule editor shows;
// - on icon shapes the Border colour is disabled only when the rule has a fill (icons use the fill, else the border);
// - the per-render caches (element index, looks) keep the drawing identical.
// The status source is a fake file on the app's own site (no host approval, no network beyond the test server).
const { test } = require('@playwright/test');
const { expect, openApp, trackPageErrors } = require('./helpers');

const SOURCE = { id: 'src-local', name: 'Local', kind: 'csv', url: 'tt-fake/status.csv' };
const GREEN = '#198754', RED = '#dc3545', BLUE = '#0000ff';
const RULES = [{ when: 'eq', value: 'up', fill: GREEN, stroke: GREEN, icon: 'bi-check-circle' }, { when: 'nodata', fill: RED, stroke: RED }];
const FLOW_RULES = [{ when: 'eq', value: 'up', stroke: BLUE, label: 'OWN', pulse: true }];
const check = (key, rules = RULES, sourceId = SOURCE.id) => ({ enabled: true, check: { kind: 'source', sourceId, key }, rules });
const STENCIL = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#f90"/></svg>').toString('base64')}`;

async function open(page, m, body) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route('**/tt-fake/status.csv', (route) => route.fulfill({ status: 200, contentType: 'text/csv', body }));
  await openApp(page, { session: m });
}
const liveOn = (page) => page.evaluate(async () => { app.setLiveStatus(true, { refresh: false }); await app.refreshLiveStatus({ manual: true }); });
const selectElement = (page, id) => page.evaluate((x) => app.handleElementSelectionEvent(x), id);

function flowModel(nodeLive, traffic = { on: true, speed: 'normal', style: 'dashes', follow: 'source' }) {
  return {
    projectTitle: 'F', activeUser: 'T', threats: [], statusSources: [SOURCE],
    elements: [
      { id: 'n-a', type: 'process', name: 'A', x: 100, y: 100, width: 240, height: 80, secProps: {}, liveStatus: nodeLive },
      { id: 'n-b', type: 'process', name: 'B', x: 700, y: 100, width: 240, height: 80, secProps: {} }],
    flows: [{ id: 'f-1', name: 'L', sourceId: 'n-a', targetId: 'n-b', sourceAnchor: 'right-2', targetAnchor: 'left-2', points: [], secProps: {},
      traffic, liveStatus: check('f', FLOW_RULES) }],
  };
}
const flowState = (page) => page.evaluate(() => {
  const f = app.state.flows[0], g = document.querySelector('#canvas-svg g[data-flow-id="f-1"]'), line = g.querySelector('path.flow-line');
  const traffic = g.querySelector('path.flow-traffic');
  return { ownOff: app.flowOwnCheckOff(f), followRule: app.flowFollowRule(f, f.traffic), checked: app.liveItems().some((i) => i.id === 'f-1'),
    hidden: line.classList.contains('tt-line-followed'), lineOpacity: getComputedStyle(line).strokeOpacity, lineStroke: getComputedStyle(line).stroke,
    traffic: !!traffic, follow: traffic ? traffic.getAttribute('data-follow') : null, trafficStroke: traffic ? traffic.getAttribute('stroke') : '',
    label: !!g.querySelector('.live-status-label-pill'), pulse: !!g.querySelector('.live-status-pulse') };
});

for (const [why, nodeLive] of [
  ['its source was deleted', check('a', RULES, 'gone')],
  ['its check has no source chosen', { enabled: true, check: { kind: 'source', sourceId: '', key: 'a' }, rules: RULES }],
]) {
  test(`followed node whose check cannot run (${why}): the flow's own check colours the line, which stays visible`, async ({ page }) => {
    const errors = trackPageErrors(page);
    await open(page, flowModel(nodeLive), 'name,status\nf,up\n');
    await liveOn(page);
    const s = await flowState(page);
    expect(s.ownOff).toBe(false);
    expect(s.checked).toBe(true);
    expect(s.followRule).toBeNull();   // the broken node's no-data rule does not colour the traffic
    expect(s.hidden).toBe(false);
    expect(s.lineOpacity).toBe('1');
    expect(s.lineStroke).toBe('rgb(0, 0, 255)');   // the flow's own rule
    expect(s.traffic).toBe(true);
    expect(s.follow).toBeNull();
    expect(s.trafficStroke).toBe(BLUE);   // the flow's own colour, not the node's red
    expect(s.label).toBe(true);
    expect(s.pulse).toBe(true);
    await page.evaluate(() => { app.state.selectedElementIds = []; app.handleFlowSelectionEvent('f-1'); });
    await expect(page.locator('#props-live-details')).toBeVisible();   // Status check section unfolded
    await expect(page.locator('#props-live-flow-off')).toBeHidden();
    expect(errors).toEqual([]);
  });
}

test('a followed node with its check switched off does not colour the traffic either', async ({ page }) => {
  await open(page, flowModel(Object.assign(check('a'), { enabled: false })), 'name,status\na,up\nf,up\n');
  await liveOn(page);
  const s = await flowState(page);
  expect(s.followRule).toBeNull();
  expect(s.hidden).toBe(false);
  expect(s.trafficStroke).toBe(BLUE);
});

test('the line under followed traffic is hidden only while the flow\'s own check is not in use', async ({ page }) => {
  // Model traffic off, so the flow's own check runs; a live override turns followed traffic on.
  await open(page, flowModel(check('a'), { on: false, speed: 'normal', style: 'dashes' }), 'name,status\na,up\nf,up\n');
  await liveOn(page);
  await page.evaluate(() => { app.trafficOverride = new Map([['f-1', { on: true, follow: 'source' }]]); app.renderSvgDiagramElements(); });
  const s = await flowState(page);
  expect(s.ownOff).toBe(false);
  expect(s.follow).toBe('true');   // followed traffic is drawn…
  expect(s.hidden).toBe(false);    // …but the flow's own check is in use: its line stays
  expect(s.lineStroke).toBe('rgb(0, 0, 255)');
  // Without its own check, the line under followed traffic is hidden as in 1.28.3.
  await page.evaluate(() => { app.state.flows[0].liveStatus.enabled = false; app.renderSvgDiagramElements(); });
  expect((await flowState(page)).hidden).toBe(true);
});

test('followed node with a working check still hides the line and colours the traffic (1.28.3 unchanged)', async ({ page }) => {
  await open(page, flowModel(check('a')), 'name,status\na,up\nf,up\n');
  await liveOn(page);
  const s = await flowState(page);
  expect(s.ownOff).toBe(true);
  expect(s.hidden).toBe(true);
  expect(s.follow).toBe('true');
  expect(s.trafficStroke).toBe(GREEN);
  expect(s.label).toBe(false);
});

test('a cloud stencil shape whose rule has an icon stays icon-only, as the rule editor shows', async ({ page }) => {
  const errors = trackPageErrors(page);
  const m = { projectTitle: 'S', activeUser: 'T', threats: [], statusSources: [SOURCE], flows: [],
    elements: [{ id: 'n-s', type: 'process', name: 'S', x: 100, y: 100, width: 96, height: 100, secProps: {}, stencilIcon: STENCIL, liveStatus: check('s') }] };
  await open(page, m, 'name,status\ns,up\n');
  await liveOn(page);
  const g = page.locator('#canvas-svg g[data-id="n-s"]');
  const r = await g.evaluate((n) => {
    const i = n.querySelector('.canvas-card i.bi-check-circle');
    return { stripe: !!n.querySelector('.card-icon-stripe'), dot: !!n.querySelector('.live-status-ind'), tip: !!n.querySelector('title.live-status-tip'),
      borderless: !!n.querySelector('.canvas-card.card-infrastructure-borderless'), icon: !!i, colour: i ? getComputedStyle(i).color : '' };
  });
  expect(r).toEqual({ stripe: false, dot: false, tip: true, borderless: true, icon: true, colour: 'rgb(25, 135, 84)' });
  expect(await page.evaluate(() => app.state.elements[0].stencilIcon)).toBeTruthy();   // the stored picture is kept
  await selectElement(page, 'n-s');
  await expect(page.locator('#props-live-rules .live-rule-stroke-on').first()).toBeDisabled();   // editor: icon-only too
  expect(errors).toEqual([]);
});

test('icon shapes: the Border colour is disabled only when the rule has a fill', async ({ page }) => {
  const rules = [{ when: 'eq', value: 'up', stroke: GREEN }, { when: 'eq', value: 'down', fill: RED, stroke: RED }];
  const m = { projectTitle: 'I', activeUser: 'T', threats: [], statusSources: [SOURCE], flows: [],
    elements: [{ id: 'n-i', type: 'infrastructure', name: 'Gw', x: 100, y: 100, width: 80, height: 70, icon: 'bi-router', secProps: {}, liveStatus: check('gw', rules) }] };
  await open(page, m, 'name,status\ngw,up\n');
  await liveOn(page);
  await selectElement(page, 'n-i');
  const rows = page.locator('#props-live-rules .live-rule-row');
  await expect(rows.nth(0).locator('.live-rule-stroke-on')).toBeEnabled();   // stroke only: its colour is what the icon shows
  await expect(rows.nth(0).locator('.live-rule-stroke')).toBeEnabled();
  await expect(rows.nth(1).locator('.live-rule-stroke-on')).toBeDisabled();  // with a fill: the fill is used
  await expect(rows.nth(1).locator('.live-rule-stroke')).toBeDisabled();
  await expect(rows.nth(0).locator('.live-rule-stroke-note')).toHaveText('Icons use the fill colour (else the border colour).');
  // The stroke-only rule's colour is the one on the canvas.
  expect(await page.locator('#canvas-svg g[data-id="n-i"] .canvas-card > i.bi').evaluate((i) => getComputedStyle(i).color)).toBe('rgb(25, 135, 84)');
});

test('per-render caches: a model edit between renders is drawn with the new values', async ({ page }) => {
  await open(page, flowModel(check('a')), 'name,status\na,up\nf,up\n');
  await liveOn(page);
  expect((await flowState(page)).trafficStroke).toBe(GREEN);
  // Replace the followed node with a copy whose check has another source (a broken one), then redraw.
  await page.evaluate(() => {
    const i = app.state.elements.findIndex((e) => e.id === 'n-a');
    app.state.elements[i] = Object.assign({}, app.state.elements[i], { liveStatus: Object.assign({}, app.state.elements[i].liveStatus, { check: { kind: 'source', sourceId: 'gone', key: 'a' } }) });
    app.renderSvgDiagramElements();
  });
  const s = await flowState(page);
  expect(s.ownOff).toBe(false);
  expect(s.followRule).toBeNull();
  expect(s.trafficStroke).toBe(BLUE);
});
