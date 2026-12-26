// Every file or folder the Dockerfile copies must be let through by .dockerignore (a whitelist), or `docker build` fails.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const allowed = fs.readFileSync(path.join(root, '.dockerignore'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('!')).map((l) => l.slice(1));
const covers = (src) => allowed.some((a) => a === src || a === `${src.replace(/\/$/, '')}/**` || (a.endsWith('/**') && src.startsWith(a.slice(0, -2))));

test('.dockerignore lets through every source the Dockerfile copies', () => {
  const sources = [];
  for (const line of fs.readFileSync(path.join(root, 'Dockerfile'), 'utf8').split('\n')) {
    const m = line.match(/^COPY\s+(?:--\S+\s+)*(.+)$/);
    if (!m) continue;
    const parts = m[1].trim().split(/\s+/);
    sources.push(...parts.slice(0, -1));
  }
  expect(sources.length).toBeGreaterThan(3);
  expect(sources.filter((s) => !covers(s))).toEqual([]);
});
