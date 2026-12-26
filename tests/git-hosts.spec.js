// Git sync and import from git with Bitbucket Cloud and Gitea / Forgejo (codeberg.org and self-hosted).
// Both APIs are faked in memory with page.route; nothing reaches the network.
const crypto = require('node:crypto');
const { test } = require('@playwright/test');
const { expect, openApp, demoSession, openSettingsTab, clickControl } = require('./helpers');

const BB_EMAIL = 'dev@example.com';
const BB_TOKEN = 'ATATT3xFfGF0TESTTOKEN0123456789';   // secret-scan:allow (fake test token)
const GT_TOKEN = 'gtea0123456789abcdef0123456789abcdef0123';   // secret-scan:allow (fake test token)
const PASS = 'correct horse battery';
const cors = { 'access-control-allow-origin': '*' };
const preflight = (route) => route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, PUT, POST, OPTIONS' } });
const blobSha = (text) => { const b = Buffer.from(text, 'utf8'); return crypto.createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex'); };
const hex40 = (seed) => crypto.createHash('sha1').update(String(seed)).digest('hex');
const modelText = (title, name = 'API') => JSON.stringify({ appVersion: '1.28.0', schemaVersion: 1, projectTitle: title, elements: [{ id: 'n1', type: 'process', name, x: 0, y: 0, width: 200, height: 80 }], flows: [], threats: [] }, null, 2);

/**
 * An in-memory Bitbucket Cloud (api.bitbucket.org/2.0) with one workspace and repository. Files are committed with
 * POST …/src (form fields: message, branch, parents, and the file path as a field name); `parents` must be the branch tip.
 */
async function fakeBitbucket(page, { ws = 'acme', repo = 'models', files: initial = {}, branches = ['main', 'dev', 'feature/x'] } = {}) {
  const basic = 'Basic ' + Buffer.from(`${BB_EMAIL}:${BB_TOKEN}`).toString('base64');
  const files = new Map(Object.entries(initial)), calls = [];
  let tip = hex40('c0'), n = 0;
  const heads = new Map(branches.map(b => [b, tip]));
  await page.route('https://api.bitbucket.org/**', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'OPTIONS') return preflight(route);
    const auth = req.headers()['authorization'] || null;
    calls.push({ method: req.method(), path: url.pathname, search: url.search, auth, body: req.method() === 'POST' ? req.postData() : null, type: req.headers()['content-type'] || '' });
    if (auth && auth !== basic && auth !== 'Bearer repo-access-token') return route.fulfill({ status: 401, headers: cors, json: { type: 'error', error: { message: 'Unauthorized' } } });
    const p = url.pathname, base = `/2.0/repositories/${ws}/${repo}`;
    const err404 = () => route.fulfill({ status: 404, headers: cors, json: { type: 'error', error: { message: 'Not found' } } });
    if (p === `/2.0/repositories/${ws}`) {
      if (url.searchParams.get('page') === '2') return route.fulfill({ headers: cors, json: { values: [{ full_name: `${ws}/site`, mainbranch: { name: 'trunk' } }] } });
      return route.fulfill({ headers: cors, json: { values: [{ full_name: `${ws}/${repo}`, mainbranch: { name: 'main' }, description: 'Our models' }], next: `https://api.bitbucket.org${p}?page=2&pagelen=100` } });
    }
    if (p === base) return route.fulfill({ headers: cors, json: { full_name: `${ws}/${repo}`, mainbranch: { name: 'main' } } });
    if (p === `${base}/refs/branches`) {
      const names = [...heads.keys()];
      if (url.searchParams.get('page') === '2') return route.fulfill({ headers: cors, json: { values: names.slice(2).map(name => ({ name, target: { hash: heads.get(name) } })) } });
      return route.fulfill({ headers: cors, json: { values: names.slice(0, 2).map(name => ({ name, target: { hash: heads.get(name) } })), next: `https://api.bitbucket.org${p}?page=2&pagelen=100` } });
    }
    if (p.startsWith(`${base}/refs/branches/`)) {
      const name = decodeURIComponent(p.slice(`${base}/refs/branches/`.length));
      return heads.has(name) ? route.fulfill({ headers: cors, json: { name, target: { hash: heads.get(name) } } }) : err404();
    }
    if (p.startsWith(`${base}/src/`) && req.method() === 'GET') {
      const rest = p.slice(`${base}/src/`.length), slash = rest.indexOf('/'), commit = rest.slice(0, slash), path = decodeURIComponent(rest.slice(slash + 1));
      if (![...heads.values()].includes(commit)) return err404();
      if (path === '' || path.endsWith('/')) {   // a directory listing (recursive with max_depth)
        const all = [...new Set([...files.keys()].flatMap(f => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))].map(d => ({ type: 'commit_directory', path: d }))
          .concat([...files.keys()].map(f => ({ type: 'commit_file', path: f })));
        const page2 = url.searchParams.get('page') === '2', half = Math.ceil(all.length / 2);
        return route.fulfill({ headers: cors, json: page2 ? { values: all.slice(half) } : { values: all.slice(0, half), next: `https://api.bitbucket.org${p}?max_depth=10&pagelen=100&page=2` } });
      }
      return files.has(path) ? route.fulfill({ headers: { ...cors, 'content-type': 'text/plain' }, body: files.get(path) }) : err404();
    }
    if (p === `${base}/src` && req.method() === 'POST') {
      if (!auth) return route.fulfill({ status: 401, headers: cors, json: { type: 'error', error: { message: 'Unauthorized' } } });
      const form = new URLSearchParams(req.postData());
      const branch = form.get('branch');
      if (form.get('parents') && form.get('parents') !== heads.get(branch)) return route.fulfill({ status: 409, headers: cors, json: { type: 'error', error: { message: 'Commit parents do not match the branch head' } } });
      for (const [k, v] of form) if (!['message', 'branch', 'parents', 'author'].includes(k)) files.set(k.replace(/^\//, ''), v);
      tip = hex40(`c${++n}`); heads.set(branch, tip);
      return route.fulfill({ status: 201, headers: { ...cors, location: `https://api.bitbucket.org${base}/commit/${tip}` }, body: '' });
    }
    return err404();
  });
  return {
    files, calls, heads,
    model: (path = 'threat-model.json') => JSON.parse(files.get(path)),
    commitElsewhere(path, text) { files.set(path, text); tip = hex40(`c${++n}`); heads.set('main', tip); },
  };
}

/** An in-memory Gitea / Forgejo (contents API, Link-header paging). */
async function fakeGitea(page, { host = 'https://git.example.com', owner = 'acme', repo = 'models', files: initial = {}, linkHeader = true } = {}) {
  const files = new Map(Object.entries(initial)), calls = [];
  const api = `${host}/api/v1`, base = `/api/v1/repos/${owner}/${repo}`;
  const hostPath = new URL(host).pathname.replace(/\/$/, '');
  await page.route(`${api}/**`, async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === 'OPTIONS') return preflight(route);
    const auth = req.headers()['authorization'] || null;
    calls.push({ method: req.method(), path: url.pathname, search: url.search, auth, body: ['PUT', 'POST'].includes(req.method()) ? req.postDataJSON() : null });
    if (auth && auth !== `token ${GT_TOKEN}`) return route.fulfill({ status: 401, headers: cors, json: { message: 'user does not exist [uid: 0, name: ]' } });
    const p = url.pathname.slice(hostPath.length);
    const err404 = () => route.fulfill({ status: 404, headers: cors, json: { message: 'The target couldn\'t be found.' } });
    const paged = (all, limit) => {
      const pg = Number(url.searchParams.get('page') || 1), lim = Number(url.searchParams.get('limit') || limit);
      const items = all.slice((pg - 1) * lim, pg * lim), headers = { ...cors, 'x-total-count': String(all.length) };
      if (linkHeader && pg * lim < all.length) { const nx = new URL(url); nx.searchParams.set('page', String(pg + 1)); headers.link = `<${nx.href}>; rel="next"`; }
      return route.fulfill({ headers, json: items });
    };
    if (p === `/api/v1/users/${owner}/repos`) return paged([{ full_name: `${owner}/${repo}`, default_branch: 'main', description: 'Our models' }, { full_name: `${owner}/site`, default_branch: 'main' }], 50);
    if (p === base) return route.fulfill({ headers: cors, json: { full_name: `${owner}/${repo}`, default_branch: 'main', permissions: { admin: false, push: true, pull: true } } });
    if (p.startsWith(`${base}/branches/`)) return route.fulfill({ headers: cors, json: { name: decodeURIComponent(p.slice(`${base}/branches/`.length)), commit: { id: hex40('tip') } } });
    if (p === `${base}/branches`) return paged(Array.from({ length: 52 }, (_, i) => ({ name: i === 0 ? 'main' : i === 51 ? 'feature/x' : `b${i}`, commit: { id: hex40(i) } })), 50);
    if (p.startsWith(`${base}/git/trees/`)) {
      const all = [...new Set([...files.keys()].flatMap(f => f.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))))].map(d => ({ path: d, type: 'tree' }))
        .concat([...files.keys()].map(f => ({ path: f, type: 'blob', sha: blobSha(files.get(f)) })));
      return route.fulfill({ headers: cors, json: { sha: 'x', tree: all, truncated: false, page: 1, total_count: all.length } });
    }
    const m = p.match(new RegExp(`^${base}/contents/(.+)$`));
    if (!m) return err404();
    const path = decodeURIComponent(m[1]), f = files.get(path);
    if (req.method() === 'GET') return f !== undefined ? route.fulfill({ headers: cors, json: { type: 'file', encoding: 'base64', sha: blobSha(f), content: Buffer.from(f).toString('base64'), path } }) : err404();
    if (!auth) return route.fulfill({ status: 401, headers: cors, json: { message: 'token is required' } });
    const body = req.postDataJSON(), text = Buffer.from(body.content, 'base64').toString('utf8');
    if (req.method() === 'POST' && f !== undefined) return route.fulfill({ status: 422, headers: cors, json: { message: 'repository file already exists [path: ' + path + ']' } });
    if (req.method() === 'PUT' && (f === undefined || body.sha !== blobSha(f))) return route.fulfill({ status: 409, headers: cors, json: { message: `sha does not match [given: ${body.sha}, expected: ${f === undefined ? '' : blobSha(f)}]` } });
    files.set(path, text);
    return route.fulfill({ status: req.method() === 'POST' ? 201 : 200, headers: cors, json: { content: { path, sha: blobSha(text) }, commit: { sha: hex40(text) } } });
  });
  return { files, calls, model: (path = 'threat-model.json') => JSON.parse(files.get(path)) };
}

async function setup(page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openApp(page, { session: demoSession((s) => { s.projectTitle = 'Payments'; }) });
}

async function connect(page, { provider, host, repo = 'acme/models', branch = 'main', path = 'threat-model.json', token, user, readable } = {}) {
  await openSettingsTab(page, 'sync');
  await page.selectOption('#git-provider', provider);
  if (host !== undefined) await page.fill('#git-host', host);
  await page.fill('#git-repo', repo);
  await page.fill('#git-branch', branch);
  await page.fill('#git-path', path);
  if (readable !== undefined) await page.setChecked('#git-readable', !!readable);
  if (user !== undefined) await page.fill('#git-user', user);
  await page.fill('#git-token', token);
  await page.fill('#git-passphrase', PASS); await page.fill('#git-passphrase2', PASS);
  await page.click('#btn-git-connect');
  await expect(page.locator('#git-status')).toHaveClass(/text-(success|danger)/);
}

async function sync(page) {
  await page.click('#btn-git-sync');
  await expect(page.locator('#btn-git-sync')).not.toHaveClass(/syncing/);
}

// ── Settings ──────────────────────────────────────────────────────────────

test('Settings offers Bitbucket (fixed API address, email + API token) and Gitea / Forgejo (own server)', async ({ page }) => {
  await setup(page);
  await openSettingsTab(page, 'sync');
  expect(await page.locator('#git-provider option').evaluateAll(o => o.map(x => x.value))).toEqual(['github', 'gitlab', 'bitbucket', 'gitea']);
  await expect(page.locator('#git-user')).toBeHidden();
  await page.selectOption('#git-provider', 'bitbucket');
  await expect(page.locator('#git-host')).toHaveValue('https://api.bitbucket.org');
  await expect(page.locator('#git-host')).toHaveAttribute('readonly', '');
  await expect(page.locator('#git-user')).toBeVisible();
  await expect(page.locator('#git-token-help')).toContainText(/API token/);
  await page.selectOption('#git-provider', 'gitea');
  await expect(page.locator('#git-host')).toHaveValue('https://codeberg.org');
  await expect(page.locator('#git-host')).not.toHaveAttribute('readonly', '');
  await expect(page.locator('#git-user')).toBeHidden();
  await page.fill('#git-host', 'https://git.example.com');
  await page.selectOption('#git-provider', 'github');
  await expect(page.locator('#git-host')).toHaveValue('https://git.example.com');   // a typed server is kept
});

test('sync settings for the new services are validated: fixed Bitbucket host, https only, no credentials', async ({ page }) => {
  await setup(page);
  const r = await page.evaluate(() => {
    const n = (g) => normalizeGitSync(g);
    const bb = { provider: 'bitbucket', host: 'https://api.bitbucket.org', repo: 'acme/models', branch: 'main', path: 'threat-model.json' };
    const gt = { provider: 'gitea', host: 'https://codeberg.org', repo: 'acme/models', branch: 'feature/x', path: 'dir/m.json' };
    return {
      bb: n(bb), bbNoHost: n({ ...bb, host: '' }), gt: n(gt),
      gtApi: n({ ...gt, host: 'https://git.example.com/sub/api/v1/' }),
      bbOtherHost: n({ ...bb, host: 'https://evil.example.com' }),
      bbWebHost: n({ ...bb, host: 'https://bitbucket.org' }),
      bbDeepRepo: n({ ...bb, repo: 'a/b/c' }),
      gtDeepRepo: n({ ...gt, repo: 'a/b/c' }),
      gtHttp: n({ ...gt, host: 'http://git.example.com' }),
      gtCreds: n({ ...gt, host: 'https://u:p@git.example.com' }),
      gtQuery: n({ ...gt, host: 'https://git.example.com/?x=1' }),
      gtJs: n({ ...gt, host: 'javascript:alert(1)' }),
      gtDots: n({ ...gt, repo: '../x' }),
      fromImport: normalizeSession({ gitSync: { ...bb, token: 'leak', user: 'leak@example.com' } }).session.gitSync,
    };
  });
  expect(r.bb).toEqual({ provider: 'bitbucket', host: 'https://api.bitbucket.org', repo: 'acme/models', branch: 'main', path: 'threat-model.json' });
  expect(r.bbNoHost).toEqual(r.bb);
  expect(r.gt).toEqual({ provider: 'gitea', host: 'https://codeberg.org', repo: 'acme/models', branch: 'feature/x', path: 'dir/m.json' });
  expect(r.gtApi.host).toBe('https://git.example.com/sub');   // the API address typed by mistake becomes the server
  for (const k of ['bbOtherHost', 'bbWebHost', 'bbDeepRepo', 'gtDeepRepo', 'gtHttp', 'gtCreds', 'gtQuery', 'gtJs', 'gtDots']) expect(r[k], k).toBeNull();
  expect(r.fromImport).toEqual(r.bb);
});

// ── Bitbucket Cloud ───────────────────────────────────────────────────────

test('Bitbucket: connect with email + API token (Basic auth), push creates the file, then updates it with the branch tip as parent', async ({ page }) => {
  await setup(page);
  const bb = await fakeBitbucket(page);
  await connect(page, { provider: 'bitbucket', user: BB_EMAIL, token: BB_TOKEN });
  await expect(page.locator('#git-status')).toContainText('Connected');
  expect(await page.evaluate(() => app.state.gitSync)).toEqual({ provider: 'bitbucket', host: 'https://api.bitbucket.org', repo: 'acme/models', branch: 'main', path: 'threat-model.json' });
  const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n'));
  expect(stored).not.toContain(BB_TOKEN);
  expect(stored).not.toContain(BB_EMAIL);
  const basic = 'Basic ' + Buffer.from(`${BB_EMAIL}:${BB_TOKEN}`).toString('base64');
  expect(bb.calls.every(c => c.auth === basic)).toBe(true);
  await sync(page);
  expect(bb.model().projectTitle).toBe('Payments');
  let posts = bb.calls.filter(c => c.method === 'POST');
  expect(posts).toHaveLength(1);
  const f1 = new URLSearchParams(posts[0].body);
  expect(posts[0].type).toContain('application/x-www-form-urlencoded');
  expect(f1.get('branch')).toBe('main');
  expect(f1.get('message')).toContain('Payments');
  expect(f1.get('parents')).toBe(hex40('c0'));   // the branch tip when the file was read
  // Nothing changed: no commit.
  await sync(page);
  expect(bb.calls.filter(c => c.method === 'POST')).toHaveLength(1);
  await expect(page.locator('#app-toast-container')).toContainText(/up to date/i);
  const tipBefore = bb.heads.get('main');
  await page.evaluate(() => { app.state.projectTitle = 'Payments v2'; app.logEvent('CHANGE', 'title'); });
  await sync(page);
  posts = bb.calls.filter(c => c.method === 'POST');
  expect(posts).toHaveLength(2);
  expect(new URLSearchParams(posts[1].body).get('parents')).toBe(tipBefore);
  expect(bb.model().projectTitle).toBe('Payments v2');
});

test('Bitbucket: a commit made elsewhere while syncing is a conflict, not an overwrite; a pull loads the newer copy', async ({ page }) => {
  await setup(page);
  const bb = await fakeBitbucket(page);
  await connect(page, { provider: 'bitbucket', user: BB_EMAIL, token: BB_TOKEN });
  await sync(page);
  // Someone else changes the model: only the repository changed → it is loaded.
  bb.commitElsewhere('threat-model.json', modelText('Changed by a colleague'));
  await sync(page);
  await expect.poll(() => page.evaluate(() => app.state.projectTitle)).toBe('Changed by a colleague');
  // Race: the branch moves between our read and our write.
  await page.evaluate(() => { app.state.projectTitle = 'Mine'; app.logEvent('CHANGE', 'title'); });
  await page.route('https://api.bitbucket.org/2.0/repositories/acme/models/src', async (route) => {
    if (route.request().method() === 'POST') bb.commitElsewhere('other.txt', 'x');
    return route.fallback();
  });
  await sync(page);
  await expect(page.locator('#app-toast-container')).toContainText(/changed in the repository while syncing/i);
  expect(bb.model().projectTitle).toBe('Changed by a colleague');
});

test('Bitbucket: branches over several pages, the default branch, and a recursive file listing', async ({ page }) => {
  await setup(page);
  await fakeBitbucket(page, { files: { 'models/pay.threat-tiger.json': modelText('Pay'), 'docs/readme.md': '# x', 'top.json': modelText('Top') } });
  await openSettingsTab(page, 'sync');
  await page.selectOption('#git-provider', 'bitbucket');
  await page.fill('#git-repo', 'acme/models');
  await page.fill('#git-user', BB_EMAIL);
  await page.fill('#git-token', BB_TOKEN);
  await page.click('#btn-git-branches');
  await expect(page.locator('#git-branch-list option')).toHaveCount(3);
  expect(await page.locator('#git-branch-list option').evaluateAll(o => o.map(x => x.value))).toEqual(['main', 'dev', 'feature/x']);
  await page.fill('#git-branch', 'feature/x');
  await page.click('#btn-git-browse');
  const list = page.locator('#git-browse-list');
  await expect(list.getByRole('button', { name: 'models/pay.threat-tiger.json' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'top.json' })).toBeVisible();
  await expect(list.getByRole('button', { name: /^Folder docs/ })).toBeVisible();
  await expect(list).not.toContainText('readme.md');
});

test('Bitbucket: wrong token says so; a repository access token is sent as Bearer', async ({ page }) => {
  await setup(page);
  const bb = await fakeBitbucket(page);
  await connect(page, { provider: 'bitbucket', user: BB_EMAIL, token: 'wrong' });
  await expect(page.locator('#git-status')).toContainText(/401/);
  await expect(page.locator('#git-status')).toContainText(/email/i);
  expect(await page.evaluate(() => app.state.gitSync)).toBeNull();
  await connect(page, { provider: 'bitbucket', user: '', token: 'repo-access-token' });
  await expect(page.locator('#git-status')).toContainText('Connected');
  expect(bb.calls.at(-1).auth).toBe('Bearer repo-access-token');
});

// ── Gitea / Forgejo ───────────────────────────────────────────────────────

test('Gitea/Forgejo: connect with a token, push creates the file (POST), updates send the sha (PUT), a stale sha is a conflict', async ({ page }) => {
  await setup(page);
  const gt = await fakeGitea(page, { host: 'https://git.example.com' });
  await connect(page, { provider: 'gitea', host: 'https://git.example.com', token: GT_TOKEN });
  await expect(page.locator('#git-status')).toContainText('Connected');
  expect(gt.calls.every(c => c.auth === `token ${GT_TOKEN}`)).toBe(true);
  await sync(page);
  const post = gt.calls.find(c => c.method === 'POST');
  expect(post.path).toBe('/api/v1/repos/acme/models/contents/threat-model.json');
  expect(post.body.branch).toBe('main');
  expect(gt.model().projectTitle).toBe('Payments');
  const sha1 = blobSha(gt.files.get('threat-model.json'));
  await page.evaluate(() => { app.state.projectTitle = 'v2'; app.logEvent('CHANGE', 'title'); });
  await sync(page);
  const put = gt.calls.find(c => c.method === 'PUT');
  expect(put.body.sha).toBe(sha1);
  expect(gt.model().projectTitle).toBe('v2');
  // Race: the file changes between our read and our write.
  await page.evaluate(() => { app.state.projectTitle = 'v3'; app.logEvent('CHANGE', 'title'); });
  await page.route('https://git.example.com/api/v1/repos/acme/models/contents/**', async (route) => {
    if (route.request().method() === 'PUT') gt.files.set('threat-model.json', modelText('Someone else'));
    return route.fallback();
  });
  await sync(page);
  await expect(page.locator('#app-toast-container')).toContainText(/changed in the repository while syncing/i);
  expect(gt.model().projectTitle).toBe('Someone else');
});

test('Gitea/Forgejo: a file created by someone else after our read is a conflict too (422 already exists)', async ({ page }) => {
  await setup(page);
  const gt = await fakeGitea(page, { host: 'https://codeberg.org' });
  await connect(page, { provider: 'gitea', host: 'https://codeberg.org', token: GT_TOKEN });
  await page.route('https://codeberg.org/api/v1/repos/acme/models/contents/**', async (route) => {
    if (route.request().method() === 'POST') gt.files.set('threat-model.json', modelText('First'));
    return route.fallback();
  });
  await sync(page);
  await expect(page.locator('#app-toast-container')).toContainText(/changed in the repository while syncing/i);
  expect(gt.model().projectTitle).toBe('First');
});

test('Gitea/Forgejo: the readable copy is written next to the JSON', async ({ page }) => {
  await setup(page);
  const gt = await fakeGitea(page, { host: 'https://git.example.com' });
  await connect(page, { provider: 'gitea', host: 'https://git.example.com', token: GT_TOKEN, readable: true });
  await sync(page);
  await expect.poll(() => gt.files.has('README.md')).toBe(true);
  expect(gt.files.get('README.md')).toContain('```mermaid');
});

test('Bitbucket: the readable copy is written after the JSON, on the new branch tip', async ({ page }) => {
  await setup(page);
  const bb = await fakeBitbucket(page);
  await connect(page, { provider: 'bitbucket', user: BB_EMAIL, token: BB_TOKEN, readable: true });
  await sync(page);
  await expect.poll(() => bb.files.has('README.md')).toBe(true);
  expect(bb.calls.filter(c => c.method === 'POST')).toHaveLength(2);
  await expect(page.locator('#app-toast-container')).not.toContainText(/could not be saved/);
});

test('Gitea/Forgejo: branches follow the Link header, and without it the next page is asked for while pages are full', async ({ page }) => {
  for (const linkHeader of [true, false]) {
    await setup(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await fakeGitea(page, { host: 'https://git.example.com', linkHeader, files: { 'a/m.json': modelText('A') } });
    await openSettingsTab(page, 'sync');
    await page.selectOption('#git-provider', 'gitea');
    await page.fill('#git-host', 'https://git.example.com');
    await page.fill('#git-repo', 'acme/models');
    await page.click('#btn-git-branches');
    await expect(page.locator('#git-branch-list option'), `link header: ${linkHeader}`).toHaveCount(52);
    await page.click('#btn-git-browse');
    await expect(page.locator('#git-browse-list').getByRole('button', { name: 'a/m.json' })).toBeVisible();
  }
});

test('Gitea/Forgejo: a request the browser blocks (CORS) explains the [cors] setting in app.ini', async ({ page }) => {
  await setup(page);
  await page.route('https://git.example.com/api/v1/**', (route) => route.abort('failed'));
  await connect(page, { provider: 'gitea', host: 'https://git.example.com', token: GT_TOKEN });
  await expect(page.locator('#git-status')).toContainText(/Could not reach git\.example\.com/);
  await expect(page.locator('#git-status')).toContainText(/\[cors\]/);
  await expect(page.locator('#git-status')).toContainText(/app\.ini/);
});

test('Gitea/Forgejo and Bitbucket: 403 and 404 answers give clear messages', async ({ page }) => {
  await setup(page);
  await page.route('https://git.example.com/api/v1/**', (route) => route.request().method() === 'OPTIONS' ? preflight(route) : route.fulfill({ status: 403, headers: cors, json: { message: 'token does not have at least one of required scope(s): [write:repository]' } }));
  await connect(page, { provider: 'gitea', host: 'https://git.example.com', token: GT_TOKEN });
  await expect(page.locator('#git-status')).toContainText(/403/);
  await expect(page.locator('#git-status')).toContainText(/write:repository/);
  await page.route('https://api.bitbucket.org/**', (route) => route.request().method() === 'OPTIONS' ? preflight(route) : route.fulfill({ status: 404, headers: cors, json: { type: 'error', error: { message: 'Repository acme/nope not found' } } }));
  await connect(page, { provider: 'bitbucket', repo: 'acme/nope', user: BB_EMAIL, token: BB_TOKEN });
  await expect(page.locator('#git-status')).toContainText(/not found \(404\)/);
});

// ── Import from git ───────────────────────────────────────────────────────

test('links are understood: Bitbucket web, raw and API links; Gitea/Forgejo src and raw links on any https server', async ({ page }) => {
  await openApp(page, { session: demoSession() });
  const r = await page.evaluate(() => [
    'https://bitbucket.org/acme/models/src/main/docs/model.json',
    'https://bitbucket.org/acme/models/raw/dev/model.json',
    'https://bitbucket.org/acme/models/src/main/model.json?at=main',
    'https://api.bitbucket.org/2.0/repositories/acme/models/src/main/m.json',
    'https://codeberg.org/acme/models/src/branch/main/dir/m.json',
    'https://codeberg.org/acme/models/raw/branch/dev/m.json',
    'https://git.example.com/acme/models/src/branch/release/m.json',
    'https://git.example.com/acme/models/raw/tag/v1/m.json',
    'https://bitbucket.org/acme/models/src/main/README.md',
    'http://codeberg.org/acme/models/src/branch/main/m.json',
  ].map((u) => parseGitFileLink(u)));
  const bb = { provider: 'bitbucket', host: 'https://api.bitbucket.org', repo: 'acme/models' };
  expect(r).toEqual([
    { ...bb, branch: 'main', path: 'docs/model.json' },
    { ...bb, branch: 'dev', path: 'model.json' },
    { ...bb, branch: 'main', path: 'model.json' },
    { ...bb, branch: 'main', path: 'm.json' },
    { provider: 'gitea', host: 'https://codeberg.org', repo: 'acme/models', branch: 'main', path: 'dir/m.json' },
    { provider: 'gitea', host: 'https://codeberg.org', repo: 'acme/models', branch: 'dev', path: 'm.json' },
    { provider: 'gitea', host: 'https://git.example.com', repo: 'acme/models', branch: 'release', path: 'm.json' },
    { provider: 'gitea', host: 'https://git.example.com', repo: 'acme/models', branch: 'v1', path: 'm.json' },
    null, null,
  ]);
});

test('Import from git: a public Bitbucket file opens without a token; a private Gitea file with a typed token that is not stored', async ({ page }) => {
  await openApp(page, { session: demoSession((s) => { s.projectTitle = 'Before'; }) });
  const bb = await fakeBitbucket(page, { files: { 'docs/model.json': modelText('From Bitbucket') } });
  await clickControl(page, '#btn-import-git');
  await page.fill('#git-import-url', 'https://bitbucket.org/acme/models/src/main/docs/model.json');
  await page.click('#btn-git-import-go');
  await expect(page.locator('#modal-git-import')).toBeHidden();
  await expect.poll(() => page.evaluate(() => app.state.projectTitle)).toBe('From Bitbucket');
  expect(bb.calls.every(c => c.auth === null)).toBe(true);
  expect(bb.calls.every(c => c.method === 'GET')).toBe(true);
  // Gitea: private, so the anonymous read is refused.
  await page.route('https://codeberg.org/api/v1/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return preflight(route);
    if (req.headers()['authorization'] !== `token ${GT_TOKEN}`) return route.fulfill({ status: 404, headers: cors, json: { message: 'not found' } });
    return route.fulfill({ headers: cors, json: { type: 'file', encoding: 'base64', sha: blobSha('x'), content: Buffer.from(modelText('Private Gitea')).toString('base64') } });
  });
  await clickControl(page, '#btn-import-git');
  await page.fill('#git-import-url', 'https://codeberg.org/acme/models/src/branch/main/m.json');
  await page.click('#btn-git-import-go');
  await expect(page.locator('#git-import-error')).toContainText(/private|not found/i);
  await page.fill('#git-import-token', GT_TOKEN);
  await page.click('#btn-git-import-go');
  await expect(page.locator('#modal-git-import')).toBeHidden();
  await expect.poll(() => page.evaluate(() => app.state.projectTitle)).toBe('Private Gitea');
  const stored = await page.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join('\n'));
  expect(stored).not.toContain(GT_TOKEN);
});

test('Import from git → Browse: a Bitbucket workspace lists its repositories (paged), then the models in one', async ({ page }) => {
  await openApp(page, { session: demoSession() });
  await fakeBitbucket(page, { files: { 'models/pay.threat-tiger.json': modelText('Payments'), 'package.json': '{"name":"x"}', 'notes.json': '{"a":1}' } });
  await clickControl(page, '#btn-import-git');
  await page.fill('#git-import-repo', 'https://bitbucket.org/acme');
  await page.click('#btn-git-import-browse');
  const list = page.locator('#git-import-list');
  await expect(list.getByRole('button')).toHaveCount(2);
  await expect(list).toContainText('acme/site');
  await list.getByRole('button', { name: /acme\/models/ }).click();
  await expect(list.getByRole('button')).toHaveCount(1);
  await expect(list).toContainText('Payments');
  await list.getByRole('button', { name: /Payments/ }).click();
  await expect(page.locator('#modal-git-import')).toBeHidden();
  await expect.poll(() => page.evaluate(() => app.state.projectTitle)).toBe('Payments');
});

test('Import from git → Browse: codeberg.org users and repositories, and a self-hosted Gitea found after GitLab and GitHub Enterprise say no', async ({ page }) => {
  await openApp(page, { session: demoSession() });
  await fakeGitea(page, { host: 'https://codeberg.org', files: { 'tm/threat-model.json': modelText('Codeberg model') } });
  await clickControl(page, '#btn-import-git');
  await page.fill('#git-import-repo', 'https://codeberg.org/acme');
  await page.click('#btn-git-import-browse');
  const list = page.locator('#git-import-list');
  await expect(list.getByRole('button')).toHaveCount(2);
  await list.getByRole('button', { name: /acme\/models/ }).click();
  await expect(list).toContainText('Codeberg model');
  // An unknown server: GitLab's and GitHub Enterprise's APIs answer 404, Gitea's knows the repository.
  await fakeGitea(page, { host: 'https://code.example.org', files: { 'x.threat-tiger.json': modelText('Self-hosted') } });
  await page.route('https://code.example.org/api/v4/**', (route) => route.request().method() === 'OPTIONS' ? preflight(route) : route.fulfill({ status: 404, headers: cors, json: { message: '404' } }));
  await page.route('https://code.example.org/api/v3/**', (route) => route.request().method() === 'OPTIONS' ? preflight(route) : route.fulfill({ status: 404, headers: cors, json: { message: 'Not Found' } }));
  await page.fill('#git-import-repo', 'https://code.example.org/acme/models');
  await page.click('#btn-git-import-browse');
  await expect(list).toContainText('Self-hosted');
});
