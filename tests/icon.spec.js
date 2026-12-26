// DES-ICON-1: the app has its own icon in the browser tab and on the home screen.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

// [rel, href, type, expected pixel size]
const ICONS = [
  ['icon', 'favicon.ico', /^image\/(x-icon|vnd\.microsoft\.icon)/, 48],
  ['icon', 'icons/favicon.svg', /^image\/svg\+xml/, null],
  ['apple-touch-icon', 'apple-touch-icon.png', /^image\/png/, 180],
];

test('the page links its favicon, SVG favicon and home screen icon', async ({ page }) => {
  await page.goto('/threat-tiger.html');
  const links = await page.locator('head link[rel~="icon"], head link[rel="apple-touch-icon"]').evaluateAll(
    (els) => els.map((e) => [e.getAttribute('rel'), e.getAttribute('href')]));
  for (const [rel, href] of ICONS) expect(links).toContainEqual([rel, href]);
});

test('every icon loads as an image of the right size', async ({ page, request }) => {
  await page.goto('/threat-tiger.html');
  for (const [, href, type, size] of ICONS) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    expect(res.headers()['content-type'], href).toMatch(type);
    const dims = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, href);
    if (size) expect(dims, href).toEqual([size, size]);
    else expect(dims[0], href).toBe(dims[1]); // the SVG is square
  }
});

test('the home screen icon has no transparency (iOS fills it with black)', async ({ page }) => {
  await page.goto('/threat-tiger.html');
  const minAlpha = await page.evaluate(async () => {
    const img = new Image();
    img.src = 'apple-touch-icon.png';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let min = 255;
    for (let i = 3; i < data.length; i += 4) min = Math.min(min, data[i]);
    return min;
  });
  expect(minAlpha).toBe(255);
});

test('the icon source is kept in the repo and the container ships every icon', () => {
  expect(fs.existsSync(path.join(ROOT, 'icons/icon-1024.png'))).toBe(true);
  const docker = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
  const dockerignore = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split('\n');
  for (const [, href] of ICONS) {
    expect(docker, href).toContain(href);
    expect(dockerignore, href).toContain(`!${href}`);
  }
});
