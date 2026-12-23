import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mysql from 'mysql2/promise';
import { cell, clean, smtp, start } from './server.mjs';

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
  s = await start(
    {
      PUBLIC_URL: 'https://api.test/',
      SITE_URL: 'https://site.test/game',
      ADMIN_KEY: KEY,
      ...DB,
      PORT: '0',
      DOWNLOADS_PER_LINK: '2',
    },
    { sendMail: async (m) => void mails.push(m) },
  );
  at = `http://127.0.0.1:${s.address().port}`;
  const c = await mysql.createConnection({
    host: DB.DB_HOST,
    port: Number(DB.DB_PORT),
    user: DB.DB_USER,
    password: DB.DB_PASSWORD,
    database: DB.DB_NAME,
  });
  for (const t of ['links', 'players', 'feedback']) await c.query(`DELETE FROM ${t}`);
  await c.end();
});
after(async () => {
  s.closeAllConnections();
  await new Promise((r) => s.close(r));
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
  assert.equal(
    f.headers.get('location'),
    'https://github.com/vaivikop/factory-life-releases/releases/latest/download/FACTORY-LIFE-Setup.exe',
  );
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
  assert.equal(
    (await post('/api/feedback', { kind: 'bug', text: 'y'.repeat(300_000) }).catch(() => ({ status: 413 }))).status,
    413,
  );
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
test('too many sign-ups from one place are slowed down', async () => {
  let last;
  for (let i = 0; i < 31; i++) last = await post('/api/join', { ...body, email: `p${i}@x.yz` });
  assert.equal(last.status, 429);
});
