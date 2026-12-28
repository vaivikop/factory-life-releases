import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import mysql from 'mysql2/promise';
import { connect } from './db.mjs';
import { part, shelf } from './files.mjs';
import { iceFrom, rooms } from './rooms.mjs';
import { report, visit } from './stats.mjs';
import { cell, clean, home, smtp, start } from './server.mjs';

// Needs a MySQL to play with. Its tables are emptied: never point this at the real one
const DB = {
  DB_HOST: process.env.DB_HOST ?? '127.0.0.1',
  DB_PORT: process.env.DB_PORT ?? '3306',
  DB_NAME: process.env.DB_NAME ?? 'factory_life_test',
  DB_USER: process.env.DB_USER ?? 'factory_life',
  DB_PASSWORD: process.env.DB_PASSWORD ?? 'test',
};
const KEY = 'k'.repeat(32);
const mails = [];
const SETUP = 'FACTORY-LIFE-Setup.exe';
const PORTABLE = 'FACTORY-LIFE-Portable.exe';
/** Stands for the place where a new version is published. */
const release = {
  version: '1.4.2',
  [SETUP]: Buffer.alloc(300_000, 'setup'),
  [PORTABLE]: Buffer.alloc(90_000, 'one'),
  lie: false,
};
const sha = (b) => createHash('sha256').update(b).digest('hex');
const asked = [];
const origin = createServer((q, a) => {
  const f = q.url.slice(1);
  asked.push(f);
  if (f === 'latest.yml') a.end(`version: ${release.version}\nfiles:\n`);
  else if (f === 'SHA256SUMS.txt')
    a.end([SETUP, PORTABLE].map((n) => `${release.lie ? '0'.repeat(64) : sha(release[n])}  ${n}\n`).join(''));
  else if (release[f]) a.end(release[f]);
  else a.writeHead(404).end();
});
let dir, from;
let s, at;
const body = {
  name: 'Asha  Patel',
  email: 'Asha@Example.com',
  phone: '+91 98765-43210',
  pay: 'yes',
  amount: '399',
  currency: 'INR',
  agree: true,
};
const post = (path, b, o = {}) =>
  fetch(at + path, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
    ...o,
  });
const token = () => /\/d\/([\w-]{32})\n/.exec(mails.at(-1).text)[1];
const admin = (path, o = {}) => fetch(at + path, { ...o, headers: { Authorization: `Bearer ${KEY}` } });

before(async () => {
  assert.match(DB.DB_NAME, /test/, 'this is not a database for tests');
  await new Promise((done) => origin.listen(0, '127.0.0.1', done));
  from = `http://127.0.0.1:${origin.address().port}/`;
  dir = await mkdtemp(join(tmpdir(), 'factory-life-test-'));
  s = await start(
    {
      PUBLIC_URL: 'https://api.test/',
      SITE_URL: 'https://site.test/game',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      DOWNLOADS_PER_LINK: '2',
      FILES_URL: from,
      FILES_PATH: join(dir, 'server'),
    },
    { sendMail: async (m) => void mails.push(m) },
  );
  at = `http://127.0.0.1:${s.address().port}`;
  // the first time it has to fetch the game
  for (let i = 0; i < 50 && !(await (await admin('/admin/overview')).json()).files.version; i++) await wait(50);
  const c = await mysql.createConnection({
    host: DB.DB_HOST,
    port: Number(DB.DB_PORT),
    user: DB.DB_USER,
    password: DB.DB_PASSWORD,
    database: DB.DB_NAME,
  });
  for (const t of ['links', 'players', 'feedback', 'installs', 'errors', 'hits', 'factories'])
    await c.query(`DELETE FROM ${t}`);
  await c.end();
});
after(async () => {
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
  origin.close();
  await rm(dir, { recursive: true });
});

test('checks what people type', () => {
  assert.deepEqual(clean(body).entry, {
    name: 'Asha Patel',
    email: 'asha@example.com',
    phone: '+919876543210',
    pay: 'yes',
    amount: 399,
    currency: 'INR',
    news: 0,
  });
  assert.equal(clean({ ...body, phone: '' }).entry.phone, '');
  for (const [k, v] of [
    ['name', 'A'],
    ['email', 'a@b'],
    ['email', 'a b@c.de'],
    ['phone', '12ab'],
    ['pay', 'lots'],
    ['amount', '-1'],
    ['amount', ''],
    ['agree', false],
  ])
    assert.ok(clean({ ...body, [k]: v }).wrong[k], `${k} ${v}`);
  assert.equal(clean({ ...body, pay: 'no', amount: '' }).entry.amount, null);
  assert.equal(cell('=1+1'), "'=1+1");
  assert.equal(cell('+91987'), "'+91987");
  assert.equal(cell('a,"b"'), '"a,""b"""');
  assert.equal(cell(-5), '-5');
});
test('a sign-up brings a mail, the link gives the file as often as promised, and then no more', async () => {
  const r = await post('/api/join', body);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://site.test');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to.address, 'asha@example.com');
  const t = token();
  // mail programs open links by themselves: that uses nothing up
  for (let i = 0; i < 5; i++) assert.equal((await fetch(`${at}/d/${t}`)).status, 200);
  assert.match(await (await fetch(`${at}/d/${t}`)).text(), /2 downloads left/);
  const get = () =>
    fetch(`${at}/d/${t}/get`, {
      method: 'POST',
      redirect: 'manual',
      body: new URLSearchParams({ file: 'FACTORY-LIFE-Setup.exe' }),
    });
  const f = await get();
  assert.equal(f.status, 303);
  // the file comes from this server, and nothing leads to another one
  const place = f.headers.get('location');
  assert.match(place, /^\/get\/\d{13}-[\w-]{32}\/FACTORY-LIFE-Setup\.exe$/);
  assert.doesNotMatch(mails[0].text + mails[0].html, /github\.com/);
  const file = await fetch(at + place);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-disposition'), `attachment; filename="${SETUP}"`);
  assert.equal(file.headers.get('content-length'), '300000');
  assert.equal(sha(Buffer.from(await file.arrayBuffer())), sha(release[SETUP]));
  // after a break the browser asks for the rest
  const rest = await fetch(at + place, { headers: { Range: 'bytes=299000-', 'If-Range': file.headers.get('etag') } });
  assert.equal(rest.status, 206);
  assert.equal(rest.headers.get('content-range'), 'bytes 299000-299999/300000');
  assert.deepEqual(Buffer.from(await rest.arrayBuffer()), release[SETUP].subarray(299_000));
  assert.equal((await fetch(at + place, { headers: { Range: 'bytes=400000-' } })).status, 416);
  // of a newer version the whole file is needed, not the end of it
  assert.equal((await fetch(at + place, { headers: { Range: 'bytes=5-', 'If-Range': '"old"' } })).status, 200);
  // the address belongs to this file, and cannot be made longer
  assert.equal((await fetch(at + place.replace('Setup', 'Portable'))).status, 410);
  assert.equal((await fetch(at + place.replace(/\/get\/\d/, '/get/9'))).status, 410);
  assert.equal((await get()).status, 303);
  assert.equal((await get()).status, 410);
  assert.equal((await fetch(`${at}/d/${'x'.repeat(32)}`)).status, 410);
});
test('the same address keeps its first entry and gets a new link, at most four a day', async () => {
  for (let i = 0; i < 4; i++) assert.equal((await post('/api/join', { ...body, name: 'Somebody Else' })).status, 200);
  assert.equal(mails.length, 4);
  const l = await (await admin('/admin/players')).json();
  assert.equal(l.length, 1);
  assert.equal(l[0].name, 'Asha Patel');
  assert.equal(l[0].downloads, 2);
});
test('machines, nonsense and other files get nothing', async () => {
  const n = mails.length;
  assert.equal((await post('/api/join', { ...body, email: 'bot@x.yz', company: 'Bot' })).status, 200);
  assert.equal((await post('/api/join', { ...body, email: 'nope' })).status, 422);
  assert.equal(mails.length, n);
  const t = token();
  for (const file of ['../test.mjs', 'players.db', 'latest.yml'])
    assert.equal(
      (await fetch(`${at}/d/${t}/get`, { method: 'POST', body: new URLSearchParams({ file }) })).status,
      404,
    );
  assert.equal((await fetch(`${at}/%2e%2e/.env`)).status, 404);
});
test('the list opens only with the key, and people can delete themselves', async () => {
  assert.equal((await fetch(`${at}/admin/players`)).status, 401);
  assert.equal((await fetch(`${at}/admin/players`, { headers: { Authorization: 'Bearer x' } })).status, 401);
  const csv = await (await admin('/admin/players.csv')).text();
  assert.match(csv, /Asha Patel,asha@example\.com,'\+919876543210,yes,399,INR/);
  const t = token();
  assert.equal((await fetch(`${at}/d/${t}/forget`, { method: 'POST' })).status, 200);
  assert.deepEqual(await (await admin('/admin/players')).json(), []);
  assert.equal((await fetch(`${at}/d/${t}`)).status, 410);
});
test('takes what players write in the game, keeps the lines, and shows it only with the key', async () => {
  const f = {
    kind: 'review',
    rating: 5,
    title: ' Great ',
    text: 'Good:\r\npress\u0007',
    version: '1.4.1, Windows',
    email: 'ravi@example.com',
  };
  assert.equal((await post('/api/feedback', f)).status, 200);
  assert.equal((await post('/api/feedback', { kind: 'bug', text: 'x'.repeat(60_000), rating: 9 })).status, 200);
  assert.equal((await post('/api/feedback', { kind: 'spam', text: 'hello' })).status, 422);
  assert.equal((await post('/api/feedback', { kind: 'idea', text: ' ' })).status, 422);
  assert.equal((await post('/api/feedback', { kind: 'idea', text: 'more', email: 'no' })).status, 422);
  assert.equal((await post('/api/feedback', null)).status, 400);
  assert.equal((await post('/api/feedback', { kind: 'bug', text: 'y'.repeat(300_000) })).status, 413);
  assert.equal((await fetch(`${at}/admin/feedback`)).status, 401);
  const l = await (await admin('/admin/feedback')).json();
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].text.length, l[0].rating, l[0].email], [40_000, null, '']);
  assert.deepEqual([l[1].title, l[1].text, l[1].rating], ['Great', 'Good:\npress', 5]);
  assert.equal((await admin(`/admin/feedback/${l[0].id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await (await admin('/admin/feedback')).json()).length, 1);
});
test("whoever deletes themselves takes their messages along, and nobody else's", async () => {
  await post('/api/feedback', { kind: 'idea', text: 'without a name' });
  await post('/api/join', { ...body, email: 'ravi@example.com' });
  assert.equal((await fetch(`${at}/d/${token()}/forget`, { method: 'POST' })).status, 200);
  assert.deepEqual(
    (await (await admin('/admin/feedback')).json()).map((f) => f.text),
    ['without a name'],
  );
});
test('the website may ask whether the server is there', async () => {
  const r = await fetch(`${at}/health`);
  assert.deepEqual([r.status, await r.json()], [200, { ok: true }]);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
});
test('letters of all kinds survive the database', async () => {
  const name = "Zoë 🏭 O'Brien; DROP TABLE players";
  assert.equal((await post('/api/join', { ...body, name, email: 'zoë@example.com', amount: 100000 })).status, 200);
  const p = (await (await admin('/admin/players')).json()).find((q) => q.email === 'zoë@example.com');
  assert.equal(p.name, name);
  assert.match(p.agreed, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.ok(Math.abs(Date.now() - Date.parse(p.agreed)) < 60_000);
  assert.equal(p.last, null);
  // an address that differs only by an accent belongs to somebody else
  await post('/api/join', { ...body, email: 'zoe@example.com' });
  assert.equal((await (await admin('/admin/players')).json()).filter((q) => q.email.startsWith('zo')).length, 2);
});
test('ten requests at the same moment make one player and four links', async () => {
  const n = mails.length;
  const e = { ...body, email: 'twins@example.com' };
  const l = await Promise.all(Array.from({ length: 10 }, () => post('/api/join', e)));
  assert.ok(l.every((r) => r.status === 200));
  assert.equal(mails.length, n + 4);
  assert.equal((await (await admin('/admin/players')).json()).filter((p) => p.email === e.email).length, 1);
});
test('says at once which settings are missing, and never sends a password without TLS', async () => {
  await assert.rejects(start({ SMTP_HOST: 'x', SITE_URL: ' ' }), /PUBLIC_URL, SITE_URL, ADMIN_KEY, DB_HOST.*SMTP_PORT/);
  const g = { SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@gmail.com', SMTP_PASSWORD: 'abcd efgh ijkl mnop' };
  assert.deepEqual(smtp({ ...g, SMTP_PORT: '465', SMTP_SECURE: 'true' }), {
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    requireTLS: true,
    auth: { user: 'a@gmail.com', pass: 'abcdefghijklmnop' },
  });
  assert.equal(smtp({ ...g, SMTP_PORT: '587', SMTP_SECURE: 'false' }).secure, false);
  assert.equal(smtp({ ...g, SMTP_PORT: '587' }).requireTLS, true);
});
test('the admin panel: one sign-in, a cookie that scripts and other websites cannot use, and all the data', async () => {
  const login = (key) => post('/admin/login', { key });
  assert.equal((await login('no')).status, 401);
  assert.equal((await login(undefined)).status, 401);
  const r = await login(KEY);
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  for (const word of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/admin']) assert.ok(set.includes(word), word);
  const Cookie = set.split(';')[0];
  const go = (path, method = 'GET', more = { 'X-Admin': '1' }) =>
    fetch(`${at}/admin/${path}`, { method, headers: { Cookie, ...more } });
  assert.equal((await fetch(`${at}/admin/overview`)).status, 401);
  assert.equal((await fetch(`${at}/admin/overview`, { headers: { Cookie: `admin=${'x'.repeat(43)}` } })).status, 401);

  assert.equal((await post('/api/join', { ...body, email: 'panel@example.com', news: true })).status, 200);
  await fetch(`${at}/d/${token()}/get`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ file: PORTABLE }),
  });
  const o = await (await go('overview')).json();
  assert.equal(o.files.version, '1.4.2');
  assert.deepEqual([o.files.error, o.mail.ok], [null, true]);
  assert.deepEqual([o.latest[0].name, o.latest[0].file, o.latest[0].version], ['Asha Patel', PORTABLE, '1.4.2']);
  assert.ok(o.signups.length >= 1 && o.downloads.length >= 1 && o.links >= 1 && o.bytes > 0);

  const p = (await (await go('players')).json()).find((q) => q.email === 'panel@example.com');
  const n = mails.length;
  assert.equal((await go(`players/${p.id}/link`, 'POST', {})).status, 403); // sent by another website
  assert.equal((await go(`players/${p.id}/link`, 'POST')).status, 200);
  assert.equal(mails.length, n + 1);
  assert.equal(mails.at(-1).to.address, 'panel@example.com');
  assert.equal((await fetch(`${at}/d/${token()}`)).status, 200);
  assert.equal((await go('players/999999/link', 'POST')).status, 404);

  await post('/api/feedback', { kind: 'idea', text: 'more, please', email: 'panel@example.com' });
  const f = (await (await go('feedback')).json())[0];
  assert.equal(f.done, 0);
  assert.equal((await go(`feedback/${f.id}/done`, 'POST')).status, 200);
  assert.equal((await (await go('feedback')).json())[0].done, 1);
  assert.match(await (await go('feedback.csv')).text(), /idea,,,"more, please",panel@example\.com,,1/);

  // whoever is deleted is gone everywhere
  assert.equal((await go(`players/${p.id}`, 'DELETE')).status, 200);
  const later = await (await go('overview')).json();
  assert.ok(later.latest.every((d) => d.id !== p.id));
  assert.ok((await (await go('feedback')).json()).every((q) => q.email !== 'panel@example.com'));

  const page = await fetch(`${at}/admin`);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal((await go('logout', 'POST')).status, 200);
  assert.equal((await go('players')).status, 401);
});
test('a database from the version before keeps what it has, and without the files nobody loses a download', async (t) => {
  const c = await mysql.createConnection({
    host: DB.DB_HOST,
    port: Number(DB.DB_PORT),
    user: DB.DB_USER,
    password: DB.DB_PASSWORD,
    database: DB.DB_NAME,
  });
  await c.query('ALTER TABLE feedback DROP COLUMN done');
  await c.query('DROP TABLE downloads');
  await c.query("INSERT INTO feedback (kind, body, created_at) VALUES ('idea', 'from before', NOW())");
  await c.end();
  const empty = await start(
    {
      PUBLIC_URL: 'https://api.test',
      SITE_URL: 'https://site.test',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      FILES_URL: `${from}none/`,
      FILES_PATH: join(dir, 'empty'),
    },
    { sendMail: async () => {} },
  );
  t.after(() => {
    empty.closeAllConnections();
    return new Promise((done) => empty.close(done));
  });
  assert.equal((await post('/api/join', { ...body, email: 'early@example.com' })).status, 200);
  const url = `http://127.0.0.1:${empty.address().port}/d/${token()}`;
  const r = await fetch(`${url}/get`, { method: 'POST', body: new URLSearchParams({ file: SETUP }) });
  assert.equal(r.status, 503);
  assert.match(await (await fetch(url)).text(), /2 downloads left/);
  const old = (await (await admin('/admin/feedback')).json())[0];
  assert.deepEqual([old.text, old.done], ['from before', 0]);
});
test('takes over a new version, and never one that is broken', async () => {
  const at2 = join(dir, 'shelf');
  const a = await shelf(at2, from);
  assert.equal(a.has(SETUP), false);
  await a.refresh();
  assert.deepEqual([a.state.version, a.state.error, a.has(SETUP), a.has(PORTABLE)], ['1.4.2', null, true, true]);
  // nothing new: the files are not fetched again, also after a restart
  asked.length = 0;
  await a.refresh();
  const b = await shelf(at2, from);
  assert.equal(b.state.version, '1.4.2');
  await b.refresh();
  assert.ok(!asked.includes(SETUP));
  // a file that does not fit its checksum stays outside, and the old one stays
  release.version = '1.4.3';
  release.lie = true;
  await b.refresh();
  assert.match(b.state.error, /checksum/);
  assert.equal(b.state.version, '1.4.2');
  assert.equal(b.state.files[SETUP].sha, sha(release[SETUP]));
  assert.ok(!(await readdir(at2)).some((n) => n.endsWith('.part')));
  release.lie = false;
  release[SETUP] = Buffer.alloc(310_000, 'newer');
  await b.refresh();
  assert.deepEqual([b.state.version, b.state.error, b.state.files[SETUP].size], ['1.4.3', null, 310_000]);
});
test('without encryption nobody gets further than to the address with https', async () => {
  const cloud = await start(
    {
      PUBLIC_URL: 'https://api.test',
      SITE_URL: 'https://site.test',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      TRUST_PROXY: 'cloudflare',
      FILES_URL: from,
      FILES_PATH: join(dir, 'server'),
    },
    { sendMail: async () => {} },
  );
  const url = `http://127.0.0.1:${cloud.address().port}/admin`;
  const go = (proto) => fetch(url, { redirect: 'manual', headers: { 'X-Forwarded-Proto': proto } });
  const r = await go('http');
  assert.deepEqual([r.status, r.headers.get('location')], [308, 'https://api.test/admin']);
  const ok = await go('https');
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('strict-transport-security'), /max-age=\d{8}/);
  cloud.closeAllConnections();
  await new Promise((done) => cloud.close(done));
});
test('understands which part of a file a browser wants', () => {
  assert.equal(part(undefined, 100), null);
  assert.equal(part('bytes=0-1,5-9', 100), null);
  assert.equal(part('bytes=-', 100), null);
  assert.deepEqual(part('bytes=10-', 100), [10, 99]);
  assert.deepEqual(part('bytes=10-500', 100), [10, 99]);
  assert.deepEqual(part('bytes=-10', 100), [90, 99]);
  assert.equal(part('bytes=100-', 100), false);
  assert.equal(part('bytes=9-3', 100), false);
});
test('introduces two friends: a code, a knock, an answer, and then it forgets them', async () => {
  const ask = async (what, b) => {
    const r = await post(`/api/room/${what}`, b);
    return [r.status, await r.json()];
  };
  const [ok, room] = await ask('open', {});
  assert.equal(ok, 200);
  assert.match(room.code, /^[A-Z]+-\d{4}$/);
  assert.ok(room.ice.some((i) => i.urls.some((u) => u.startsWith('stun:'))));
  const { code, key } = room;
  // the host waits, and hears the knock at once
  const door = ask('host', { code, key });
  assert.equal((await ask('look', { code: code.toLowerCase() }))[0], 200);
  const [, k] = await ask('knock', { code, offer: 'how to reach Ravi' });
  const [, heard] = await door;
  assert.deepEqual(heard.knocks, [{ id: k.id, offer: 'how to reach Ravi' }]);
  const answer = ask('answer', { code, id: k.id });
  // each knock is told once, and only the host may answer
  assert.deepEqual((await ask('host', { code, key, wait: false }))[1].knocks, []);
  assert.equal((await ask('host', { code, key: 'x'.repeat(24), answers: [{ id: k.id, answer: 'me' }] }))[0], 404);
  await ask('host', { code, key, wait: false, answers: [{ id: k.id, answer: 'how to reach Vaivik' }] });
  assert.deepEqual(await answer, [200, { answer: 'how to reach Vaivik' }]);
  assert.equal((await ask('answer', { code, id: k.id }))[0], 404);
  // nonsense
  assert.equal((await ask('knock', { code, offer: 'x'.repeat(24_001) }))[0], 400);
  assert.equal((await ask('knock', { code, offer: { a: 1 } }))[0], 400);
  assert.equal((await ask('look', { code: 'NOBODY-0000' }))[0], 404);
  assert.equal((await ask('look', { code: ['A'] }))[0], 404);
  assert.equal((await fetch(`${at}/api/room/open`)).status, 404);
  assert.equal((await (await admin('/admin/overview')).json()).rooms, 1);
  // whoever still waits hears that the host has gone
  const [, late] = await ask('knock', { code, offer: 'too late' });
  const left = ask('answer', { code, id: late.id });
  await ask('host', { code, key, close: true });
  assert.equal((await left)[0], 404);
  assert.equal((await ask('look', { code }))[0], 404);
});
test('a room without its host is gone, and the doorbell has an end', async () => {
  let t = 0;
  const r = rooms(
    async () => [],
    () => t,
  );
  const [, { code, key }] = await r.open();
  for (let i = 0; i < 12; i++) assert.equal((await r.knock({ code, offer: 'x' }))[0], 200);
  assert.equal((await r.knock({ code, offer: 'x' }))[0], 429);
  t = 40_000;
  assert.equal((await r.host({ code, key, wait: false }))[1].knocks.length, 12);
  t = 80_000;
  assert.equal(r.size(), 1);
  t = 86_000;
  assert.equal(r.size(), 0);
});
test('the relay: its passwords are made with the key, kept for a while, and nobody is stuck without it', async () => {
  let n = 0;
  const env = { TURN_KEY_ID: 'id', TURN_KEY_TOKEN: 'secret' };
  const list = [{ urls: ['stun:a'] }, { urls: ['turn:b'], username: 'u', credential: 'c' }];
  const ice = iceFrom(env, async (url, o) => {
    n++;
    assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/id/credentials/generate-ice-servers');
    assert.equal(o.headers.Authorization, 'Bearer secret');
    return new Response(JSON.stringify({ iceServers: list }), { status: 201 });
  });
  assert.deepEqual(await ice(), list);
  await ice();
  assert.equal(n, 1);
  const broken = await iceFrom(env, async () => new Response('', { status: 500 }))();
  assert.ok(broken[0].urls[0].startsWith('stun:'));
});
const REPORT = {
  id: 'a'.repeat(22),
  session: 's'.repeat(22),
  version: '1.5.0',
  pc: { windows: 'Windows 11', graphics: 'NVIDIA GeForce RTX 4060', memory: 16, screen: '1920x1080' },
  minutes: 12,
  total: 42,
  mode: 'career',
  preset: 'high',
  fps: 71,
  low: 48,
  loading: 11,
  level: 3,
  orders: 4,
  money: 250000,
  guide: 9,
  levels: [
    [2, 18],
    [3, 40],
  ],
  did: { StartMachine: 30, VanDoors: 2, 'GrabCart:van': 1 },
  wrong: [{ text: 'Cannot read properties of null', n: 2 }],
};
test('numbers from the game: stored once per session, added up for the panel, and deleted by the player', async () => {
  const say = async (b) => (await post('/api/stats', b)).status;
  assert.equal(await say(REPORT), 200);
  // a later report of the same session takes the place of the first one
  assert.equal(
    await say({
      ...REPORT,
      minutes: 25,
      total: 55,
      level: 4,
      levels: [[4, 54]],
      did: { StartMachine: 44, VanDoors: 3 },
    }),
    200,
  );
  assert.equal(
    await say({
      ...REPORT,
      id: 'b'.repeat(22),
      session: 't'.repeat(22),
      friends: 1,
      together: 10,
      fps: 51,
      level: 2,
      levels: [[2, 22]],
      wrong: [],
    }),
    200,
  );
  assert.equal(await say({ ...REPORT, id: 'c'.repeat(22) }), 409); // somebody else's session
  const v = await (await admin('/admin/stats?days=30')).json();
  assert.equal(v.play.sessions, 2);
  assert.equal(v.play.players, 2);
  assert.equal(v.play.minutes, 37);
  assert.equal(v.play.shared, 1);
  assert.equal(v.playing.n, 2);
  assert.deepEqual(
    v.levels.map((l) => [l.level, l.n, l.minutes]),
    [
      [2, 2, 20],
      [3, 1, 40],
      [4, 1, 54],
    ],
  );
  const use = (k) => v.uses.find((u) => u.what === k);
  assert.deepEqual([use('StartMachine').players, use('StartMachine').n, use('VanDoors').n], [2, 74, 5]);
  assert.equal(v.graphics[0].fps, 61);
  assert.equal(v.presets[0].name, 'high');
  assert.deepEqual([v.errors[0].text, v.errors[0].n, v.errors[0].players], ['Cannot read properties of null', 2, 1]);
  assert.equal(v.active.length, 1);
  assert.equal(
    v.fresh.reduce((a, d) => a + d.n, 0),
    v.all.n,
  );
  // only with the key
  assert.equal((await fetch(at + '/admin/stats')).status, 401);
  // and it is gone when the player wants that
  assert.equal((await post('/api/stats/forget', { id: 'a'.repeat(22) })).status, 200);
  const w = await (await admin('/admin/stats')).json();
  assert.equal(w.play.sessions, 1);
  assert.ok(!w.levels.some((l) => l.level > 2));
  assert.equal((await post('/api/stats/forget', { id: "' OR 1=1" })).status, 400);
});
test('numbers that make no sense are left out', () => {
  assert.equal(report(null), null);
  assert.equal(report({ ...REPORT, id: 'short' }), null);
  assert.equal(report({ ...REPORT, version: 'new' }), null);
  const r = report({
    ...REPORT,
    pc: { windows: 7, graphics: 'x'.repeat(300), memory: -3, screen: '<b>' },
    minutes: 1e12,
    fps: 'fast',
    mode: 'god',
    level: 99,
    levels: [['a', 1], [40, 1], [5, -2], 7],
    did: { 'DROP TABLE': 4, constructor: 'x', Ok: 3, 'a:b:c': 1, Zero: 0 },
    wrong: [{ text: 'a' }, null, { text: 'line one\nline two', n: 1e9 }],
  });
  assert.deepEqual(
    [r.windows, r.graphics.length, r.memory, r.screen, r.minutes, r.fps, r.mode, r.level],
    ['', 80, 0, '', 6000, 0, '', 30],
  );
  assert.deepEqual(r.levels, [[5, 0]]);
  assert.deepEqual(r.did, [['Ok', 3]]);
  assert.deepEqual(r.wrong, [['line one line two', 100000]]);
  assert.equal(JSON.stringify(report({ ...REPORT, name: 'Asha', email: 'a@b.cd' })).includes('Asha'), false);
});
test('the website counts visits without knowing anybody', async () => {
  const here = { headers: { Origin: 'https://site.test' } };
  assert.equal((await post('/api/hit', { what: 'home' }, { headers: { Origin: 'https://evil.test' } })).status, 204);
  assert.equal((await post('/api/hit', { what: 'home' })).status, 204);
  for (const b of [
    { what: 'home', source: 'www.reddit.com' },
    { what: 'home', source: 'www.reddit.com' },
    { what: 'form' },
    { what: 'evil' },
    'x',
  ]) {
    assert.equal((await post('/api/hit', b, here)).status, 204);
  }
  const v = await (await admin('/admin/stats?days=7')).json();
  assert.deepEqual(v.hits.map((h) => [h.what, h.n]).sort(), [
    ['form', 1],
    ['home', 2],
  ]);
  assert.deepEqual(v.sources[0], { name: 'www.reddit.com', n: 2 });
  assert.deepEqual(visit({ what: 'home', source: '<script>' }), { what: 'home', source: '' });
});
test('short questions: stars and ticks, words are welcome but not needed', async () => {
  const ask = {
    kind: 'survey',
    rating: 4,
    text: '',
    version: '1.5.0',
    answers: { best: ['van', 'friends', 'hack', 'van'], better: ['sound'], tell: 'yes', minutes: 190, level: 9 },
  };
  assert.equal((await post('/api/feedback', ask)).status, 200);
  assert.equal((await post('/api/feedback', { ...ask, rating: null })).status, 422);
  const [f] = await (await admin('/admin/feedback')).json();
  assert.equal(f.kind, 'survey');
  assert.deepEqual(f.answers, { best: ['van', 'friends'], better: ['sound'], tell: 'yes', minutes: 190, level: 9 });
});
test('no website can let its visitors write here, only the game and our own page', async () => {
  const evil = { headers: { Origin: 'https://evil.test' } };
  for (const p of [
    '/api/feedback',
    '/api/stats',
    '/api/stats/forget',
    '/api/room/open',
    '/api/room/look',
    '/api/factory/mine',
    '/api/join',
  ])
    assert.equal((await post(p, {}, evil)).status, 403, p);
  assert.equal((await post('/api/stats', {}, { headers: { Origin: 'null' } })).status, 403);
  // our own page gets as far as being told what is missing, also without JavaScript
  assert.equal((await post('/api/join', {}, { headers: { Origin: 'https://site.test' } })).status, 422);
  const form = { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'null' };
  assert.equal((await post('/api/join', {}, { headers: form, body: 'name=A' })).status, 422);
  const n = mails.length;
  assert.equal(
    (await post('/api/join', body, { headers: { 'Content-Type': 'text/plain', Origin: 'null' } })).status,
    403,
  );
  assert.equal(mails.length, n);
});
test('the mail carries no address that a stranger has written into the name', () => {
  for (const name of ['Win at evil.com', 'http://evil.test', 'see www.evil', 'a@b.cd', 'evil.com/x', 'x<b>y'])
    assert.ok(clean({ ...body, name }).wrong?.name, name);
  for (const name of ['Asha Patel', 'J.R. Smith', 'Dr. O’Neil', 'St.John', 'Dr.med. Hans', 'अमित शाह', 'Ana-María'])
    assert.equal(clean({ ...body, name }).wrong, undefined, name);
});
test('one home counts as one visitor, however many addresses it has', () => {
  assert.equal(home('2405:201:1:2:aaaa::1'), home('2405:0201:0001:0002:bbbb:1:2:3'));
  assert.notEqual(home('2405:201:1:2::1'), home('2405:201:1:3::1'));
  assert.equal(home('2405:201::1'), '2405:201:0:0');
  assert.equal(home('203.0.113.7'), '203.0.113.7');
  assert.equal(home('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(home('::1'), '0:0:0:0');
  assert.equal(home(undefined), '');
});
test('nobody can try all codes or use up all rooms, and a right code still works for others', async () => {
  // another server without a proxy in front would believe this head as well: here it stands for Cloudflare
  const q = await start(
    {
      PUBLIC_URL: 'https://api.test/',
      SITE_URL: 'https://site.test/game',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      TRUST_PROXY: 'cloudflare',
      FILES_URL: 'none',
      FILES_PATH: join(dir, 'other'),
    },
    { sendMail: async () => undefined },
  );
  const ask = async (ip, what, b) =>
    (
      await fetch(`http://127.0.0.1:${q.address().port}/api/room/${what}`, {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify(b),
      })
    ).status;
  try {
    // from a new address each time, and through both doors at once
    const tries = await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        ask(`2405:201:1:2::${(i + 1).toString(16)}`, i % 2 ? 'look' : 'knock', { code: 'NOBODY-0000', offer: 'x' }),
      ),
    );
    assert.deepEqual([tries.filter((c) => c === 404).length, tries.filter((c) => c === 429).length], [40, 20]);
    assert.equal(await ask('203.0.113.9', 'look', { code: 'NOBODY-0000' }), 404);
    const opened = [];
    for (let i = 0; i < 31; i++) opened.push(await ask('203.0.113.8', 'open', {}));
    assert.deepEqual([opened.filter((c) => c === 200).length, opened.at(-1)], [30, 429]);
    // a flood of others does not free somebody who has guessed keys
    const key = (ip, k) =>
      fetch(`http://127.0.0.1:${q.address().port}/admin/login`, {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify({ key: k }),
      }).then((a) => a.status);
    for (let i = 0; i < 10; i++) await key('198.51.100.1', 'guess');
    assert.equal(await key('198.51.100.1', KEY), 429);
    assert.equal(await key('198.51.100.2', KEY), 200);
  } finally {
    q.closeAllConnections();
    await new Promise((done) => q.close(done));
  }
});
/** A server behind Cloudflare, so that every question can come from another home. The rules themselves are tried in the game (`tests/factories.test.ts`), here it is about MySQL, HTTP and the limits. */
const another = async () => {
  const q = await start(
    {
      PUBLIC_URL: 'https://api.test/',
      SITE_URL: 'https://site.test/game',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      TRUST_PROXY: 'cloudflare',
      FILES_URL: 'none',
      FILES_PATH: join(dir, 'other'),
    },
    { sendMail: async () => undefined },
  );
  const to = `http://127.0.0.1:${q.address().port}/api/factory/`;
  let n = 0;
  return {
    ask: async (who, what, b = {}, ip = `10.1.${n >> 8}.${n++ & 255}`) => {
      const r = await fetch(to + what, {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
        body: JSON.stringify({ key: who.repeat(32), ...b }),
      });
      return { status: r.status, ...(await r.json()) };
    },
    to,
    async end() {
      q.closeAllConnections();
      await new Promise((done) => q.close(done));
    },
  };
};
const packed = (n) => gzipSync(JSON.stringify({ version: 3, n, name: 'Größe ₹ 🏭' })).toString('base64');
const SUM = { name: 'Größe ₹ 🏭', level: 5, day: 3, clock: 600.25, money: -250000, units: 9, version: '1.7.1' };
const face = (name) => ({ name, color: '#e0563f', look: 1 });
const idOf = (who) => sha(who.repeat(32));
const sql = async (q, v = []) => {
  const c = await mysql.createConnection({
    host: DB.DB_HOST,
    port: Number(DB.DB_PORT),
    user: DB.DB_USER,
    password: DB.DB_PASSWORD,
    database: DB.DB_NAME,
  });
  try {
    return (await c.query(q, v))[0];
  } finally {
    await c.end();
  }
};
test('a factory of friends: made, let in, played by each of them, also over a restart, and deleted without a trace', async () => {
  let s = await another();
  try {
    const f = await s.ask('a', 'new', { card: face('Ann 🏭'), save: packed(1), sum: SUM });
    assert.equal(f.status, 200, JSON.stringify(f));
    const { code } = f;
    const open = (who, o = {}) => s.ask(who, 'open', { code, card: face(who), game: '1.7.1', ...o });
    assert.deepEqual(await open('b'), { status: 202, as: 'asking', inside: true });
    assert.equal((await s.ask('a', 'let', { code, hash: idOf('b'), yes: true })).status, 200);
    assert.equal((await open('b')).as, 'guest');
    const mine = (await s.ask('b', 'mine')).list;
    assert.equal(mine.length, 1);
    assert.deepEqual(mine[0].sum, SUM);
    assert.deepEqual(mine[0].inside, ['Ann 🏭']);
    assert.deepEqual(
      mine[0].members.map((m) => [m.hash, m.name, m.role]),
      [
        [idOf('a'), 'Ann 🏭', 'owner'],
        [idOf('b'), 'b', 'partner'],
      ],
    );
    assert.deepEqual((await s.ask('n', 'mine')).list, []);
    // the server is redeployed while Ann plays: she goes on, and nobody takes it from her
    await s.end();
    s = await another();
    assert.equal((await open('b')).as, 'guest');
    const r = await s.ask('a', 'save', { code, lease: f.lease, rev: 1, save: packed(2), sum: SUM, in: [idOf('b')] });
    assert.deepEqual([r.status, r.rev, r.room?.code], [200, 2, code]);
    const end = {
      code,
      lease: f.lease,
      rev: 2,
      save: packed(3),
      sum: { ...SUM, level: 6 },
      log: [{ t: 'level', n: 6 }],
    };
    assert.deepEqual(await s.ask('a', 'close', end), { status: 200, rev: 3 });
    const b = await open('b');
    // exactly the bytes that were sent
    assert.deepEqual([b.as, b.rev, b.save, b.sum.level], ['host', 3, packed(3), 6]);
    const old = (await s.ask('b', 'old', { code })).list;
    assert.deepEqual(
      old.map((q) => [q.rev, q.by, q.sum.level]),
      [
        [2, 'Ann 🏭', 5],
        [1, 'Ann 🏭', 5],
      ],
    );
    await s.ask('b', 'close', { code, lease: b.lease, rev: 3, save: packed(4), sum: SUM });
    assert.deepEqual(await s.ask('a', 'back', { code, rev: 1 }), { status: 200, rev: 5 });
    assert.equal((await open('a')).save, packed(1));
    // another code, the same factory
    const fresh = (await s.ask('a', 'code', { code })).code;
    assert.equal((await open('b')).status, 404);
    assert.equal((await s.ask('b', 'mine')).list[0].code, fresh);
    assert.equal((await s.ask('a', 'keep', { code: fresh, save: packed(9), sum: SUM })).status, 200);
    // nobody who reads the database can come as somebody else
    const all = JSON.stringify([
      await sql('SELECT id, code, data FROM factories'),
      await sql('SELECT * FROM factory_people'),
    ]);
    assert.ok(all.includes(idOf('a')));
    assert.ok(!all.includes('a'.repeat(32)) && !all.includes('10.1.0'));
    // Ben goes, and nothing of him stays
    await s.ask('b', 'leave', { code: fresh });
    const left = JSON.stringify([
      await sql('SELECT data FROM factories'),
      await sql('SELECT by_hash FROM factory_saves'),
      await sql('SELECT * FROM factory_people'),
    ]);
    assert.ok(!left.includes(idOf('b')));
    assert.equal((await (await admin('/admin/overview')).json()).factories, 1);
    assert.equal((await s.ask('a', 'delete', { code: fresh })).status, 200);
    for (const t of ['factories', 'factory_people', 'factory_saves'])
      assert.deepEqual(await sql(`SELECT COUNT(*) AS n FROM ${t}`), [{ n: 0 }], t);
  } finally {
    await s.end();
  }
});
test('of eight who open a factory in the same moment exactly one is the host, every time', async () => {
  const s = await another();
  try {
    const { code, lease } = await s.ask('a', 'new', { card: face('Ann'), save: packed(1), sum: SUM });
    const all = [...'abcdefgh'];
    for (const w of all.slice(1)) {
      await s.ask(w, 'open', { code, card: face(w), game: '1.7.1' });
      assert.equal((await s.ask('a', 'let', { code, hash: idOf(w), yes: true })).status, 200);
    }
    await s.ask('a', 'close', { code, lease, rev: 1, save: packed(1), sum: SUM });
    for (let round = 0; round < 8; round++) {
      const l = await Promise.all(all.map((w) => s.ask(w, 'open', { code, card: face(w), game: '1.7.1' })));
      assert.deepEqual(
        l.map((q) => q.as).sort(),
        [...Array(7).fill('guest'), 'host'],
        JSON.stringify(l.map((q) => [q.status, q.as, q.error])),
      );
      const i = l.findIndex((q) => q.as === 'host');
      // others ask, are let in and look at their lists meanwhile: nobody gets in anybody's way
      const r = await Promise.all([
        s.ask(all[i], 'close', { code, lease: l[i].lease, rev: l[i].rev, save: packed(round), sum: SUM }),
        ...all.map((w) => s.ask(w, 'mine')),
        ...all.map((w) => s.ask(w, 'new', { card: face(w), save: packed(1), sum: SUM })),
        s.ask('z', 'open', { code, card: face('z'), game: '1.7.1' }),
      ]);
      assert.deepEqual(
        [...new Set(r.map((q) => q.status))].sort(),
        [200, 202],
        JSON.stringify(r.filter((q) => q.status >= 400)),
      );
    }
    // a year later
    const db = await connect(DB);
    assert.equal((await sql('SELECT COUNT(*) AS n FROM factories'))[0].n, 65);
    await db.factories.sweep(new Date(Date.now() - 1000 * 3600));
    assert.equal(await db.factories.size(), 65);
    await db.factories.sweep(new Date(Date.now() + 1000));
    assert.equal(await db.factories.size(), 0);
    await db.close();
  } finally {
    await s.end();
  }
});
test('factories: too much, too often and nonsense', async () => {
  const s = await another();
  try {
    const b = { card: face('Eve'), save: packed(1), sum: SUM };
    // said beforehand, and only found out while reading
    const huge = JSON.stringify({ key: 'e'.repeat(32), x: 'x'.repeat(600_000) });
    const send = (body, o = {}) =>
      fetch(`${s.to}mine`, { method: 'POST', headers: { 'cf-connecting-ip': '10.9.0.1' }, body, ...o });
    assert.equal((await send(huge)).status, 413);
    assert.equal((await send(new Blob([huge]).stream(), { duplex: 'half' })).status, 413);
    for (const x of ['', '5', 'null', '[]', '{', '"a"']) assert.equal((await send(x)).status, 400, x);
    assert.equal((await fetch(`${s.to}mine`)).status, 404);
    assert.equal((await s.ask('e', 'nothing')).status, 404);
    // half an emoji, and what other databases have fallen for
    const r = await s.ask('e', 'new', {
      ...b,
      card: { name: "\ud83c'; DROP TABLE factories; --", color: 'red', look: -1 },
      sum: { ...SUM, name: `${'x'.repeat(59)}🏭` },
    });
    assert.equal(r.status, 200, JSON.stringify(r));
    assert.equal((await s.ask('e', 'mine')).list[0].members[0].name, "'; DROP TABLE fac");
    for (const code of ["' OR 1=1", '%', ['x'], { a: 1 }, null, 5, 'A-1', 'KESTREL-48271'])
      assert.equal((await s.ask('e', 'delete', { code })).status, 404, String(code));
    // ten new ones a day for one home, whoever asks
    const made = [];
    for (let i = 0; i < 12; i++) made.push((await s.ask(String.fromCharCode(97 + i), 'new', b, '10.9.0.2')).status);
    assert.deepEqual(made, [...Array(10).fill(200), 429, 429]);
    // sixty times through the door in an hour
    const { code } = r;
    const doors = [];
    for (let i = 0; i < 61; i++)
      doors.push((await s.ask('e', 'open', { code, card: face('Eve'), game: '1.7.1' }, '10.9.0.3')).status);
    assert.deepEqual([doors.filter((q) => q === 200).length, doors.at(-1)], [60, 429]);
    // forty wrong codes, and then not even a right one
    const tries = [];
    for (let i = 0; i < 41; i++)
      tries.push(
        (await s.ask('q', 'open', { code: 'NOBODY-0000', card: face('q'), game: '1.7.1' }, '10.9.0.4')).status,
      );
    assert.deepEqual([tries.filter((q) => q === 404).length, tries.at(-1)], [40, 429]);
    assert.equal((await s.ask('e', 'open', { code, card: face('Eve'), game: '1.7.1' }, '10.9.0.4')).status, 429);
    // a room is never opened with the code of a factory
    const room = await fetch(s.to.replace('factory', 'room') + 'look', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '10.9.0.5' },
      body: JSON.stringify({ code }),
    });
    assert.equal(room.status, 200);
  } finally {
    await s.end();
    await sql('DELETE FROM factories');
  }
});
// the last one, because nobody can sign up after it
test('too many sign-ups from one place are slowed down', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await post('/api/join', { ...body, email: `p${i}@x.yz` });
  assert.equal(last.status, 429);
});
