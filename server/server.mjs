// FACTORY LIFE: sign-ups and download links by mail. The files and the updates of the game stay on GitHub. One process, one database file. Settings come from the environment, see .env.example.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** The two files somebody can choose. */
const FILES = ['FACTORY-LIFE-Setup.exe', 'FACTORY-LIFE-Portable.exe'];
const PAY = ['yes', 'maybe', 'no'];
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const hash = (s) => createHash('sha256').update(s).digest('hex');
const html = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (v, max) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\s]+/gu, ' ')
        .trim()
        .slice(0, max + 1)
    : '';

const MAIL = /^(?=.{5,120}$)[^\s@<>",;:\\]+@[^\s@<>",;:\\]+\.[a-z\u00a1-\uffff-]{2,}$/i;

/** Checks what somebody has typed. Returns the clean entry, or what is wrong with which field. */
export function clean(b) {
  const wrong = {};
  const name = text(b.name, 60);
  if (name.length < 2 || name.length > 60) wrong.name = 'Please write your name, 2 to 60 letters';
  const email = text(b.email, 120).toLowerCase();
  if (!MAIL.test(email)) wrong.email = 'This does not look like a mail address';
  const phone = text(b.phone, 24).replace(/[\s().-]/g, '');
  if (phone && !/^\+?\d{7,15}$/.test(phone)) wrong.phone = 'Only digits, with + and the country code in front';
  const pay = PAY.includes(b.pay) ? b.pay : '';
  if (!pay) wrong.pay = 'Please choose one';
  const currency = b.currency === 'USD' ? 'USD' : 'INR';
  const n = b.amount === '' || b.amount === undefined || b.amount === null ? null : Number(b.amount);
  if (n !== null && !(Number.isFinite(n) && n >= 0 && n <= 100_000)) wrong.amount = 'A number, please';
  if (pay === 'yes' && n === null) wrong.amount = 'How much would be fair?';
  const on = (v) => v === true || v === 'on' || v === 'true';
  if (!on(b.agree)) wrong.agree = 'Without your consent nothing may be stored';
  const entry = {
    name,
    email,
    phone,
    pay,
    amount: n === null ? null : Math.round(n),
    currency,
    news: on(b.news) ? 1 : 0,
  };
  return Object.keys(wrong).length ? { wrong } : { entry };
}
const KINDS = ['review', 'bug', 'idea'];
/** The same for what the game sends from "Community and support". The text keeps its lines. */
export function heard(b) {
  const long = (v, max) =>
    typeof v === 'string'
      ? v
          .replace(/\r\n?/g, '\n')
          .replace(/(?!\n)\p{Cc}/gu, ' ')
          .trim()
          .slice(0, max)
      : '';
  const mail = text(b.email, 120).toLowerCase();
  const rating = Number(b.rating);
  const entry = {
    kind: KINDS.includes(b.kind) ? b.kind : '',
    title: text(b.title, 160).slice(0, 160),
    text: long(b.text, 40_000),
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
    email: mail,
    version: text(b.version, 60).slice(0, 60),
  };
  if (!entry.kind || entry.text.length < 3) return { wrong: { text: 'There is nothing in it' } };
  if (mail && !MAIL.test(mail)) return { wrong: { email: 'This does not look like a mail address' } };
  return { entry };
}
/** A cell of the table. Leading signs would be read as a formula by Excel. */
export const cell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function start(env = process.env, mailer = null) {
  const need = (k) => {
    if (!env[k]) throw new Error(`${k} is missing. See .env.example`);
    return env[k];
  };
  const HOME = need('PUBLIC_URL').replace(/\/+$/, '');
  const SITE = need('SITE_URL').replace(/\/*$/, '/');
  const ADMIN = need('ADMIN_KEY');
  if (ADMIN.length < 24) throw new Error('ADMIN_KEY needs at least 24 characters');
  const files = (
    env.FILES_URL || 'https://github.com/vaivikop/factory-life-releases/releases/latest/download/'
  ).replace(/\/*$/, '/');
  const uses = Number(env.DOWNLOADS_PER_LINK) || 3;
  const days = Number(env.LINK_DAYS) || 7;
  const from = need('MAIL_FROM');
  const post = mailer ?? nodemailer.createTransport(need('SMTP_URL'));
  const origin = new URL(SITE).origin;
  const data = env.DATA_DIR || join(HERE, 'data');
  mkdirSync(data, { recursive: true });
  const db = new DatabaseSync(join(data, 'players.db'));
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS players (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT NOT NULL, pay TEXT NOT NULL,
      amount INTEGER, currency TEXT NOT NULL, news INTEGER NOT NULL, agreed TEXT NOT NULL, downloads INTEGER NOT NULL DEFAULT 0, last TEXT);
    CREATE TABLE IF NOT EXISTS links (hash TEXT PRIMARY KEY, player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE, until INTEGER NOT NULL, left INTEGER NOT NULL, made INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, rating INTEGER, title TEXT NOT NULL, text TEXT NOT NULL, email TEXT NOT NULL, version TEXT NOT NULL);`);
  const q = {
    find: db.prepare('SELECT * FROM players WHERE email = ?'),
    add: db.prepare(
      'INSERT INTO players (name, email, phone, pay, amount, currency, news, agreed) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    link: db.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?)'),
    sent: db.prepare('SELECT count(*) AS n FROM links WHERE player = ? AND made > ?'),
    open: db.prepare(
      'SELECT l.*, p.name FROM links l JOIN players p ON p.id = l.player WHERE l.hash = ? AND l.until > ? AND l.left > 0',
    ),
    use: db.prepare('UPDATE links SET left = left - 1 WHERE hash = ? AND left > 0'),
    count: db.prepare('UPDATE players SET downloads = downloads + 1, last = ? WHERE id = ?'),
    forget: db.prepare('DELETE FROM players WHERE id = ?'),
    mailOf: db.prepare('SELECT email FROM players WHERE id = ?'),
    say: db.prepare(
      'INSERT INTO feedback (at, kind, rating, title, text, email, version) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ),
    said: db.prepare('SELECT * FROM feedback ORDER BY id DESC'),
    unsay: db.prepare('DELETE FROM feedback WHERE id = ?'),
    unsayAll: db.prepare("DELETE FROM feedback WHERE email = ? AND email <> ''"),
    all: db.prepare('SELECT * FROM players ORDER BY id DESC'),
    old: db.prepare('DELETE FROM links WHERE until < ?'),
  };

  // ponytail: counters in memory, one process. Behind several processes they belong into the database
  const seen = new Map();
  const often = (key, most, ms) => {
    const now = Date.now();
    if (seen.size > 20_000) seen.clear();
    const l = (seen.get(key) ?? []).filter((t) => t > now - ms);
    l.push(now);
    seen.set(key, l);
    return l.length > most;
  };
  /** The address of the visitor. Behind a proxy it is the last one that the proxy has added. It is never stored. */
  const who = (req) =>
    (env.TRUST_PROXY === 'cloudflare' && req.headers['cf-connecting-ip']) ||
    (env.TRUST_PROXY === '1'
      ? (req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress
      : req.socket.remoteAddress);

  const HEAD = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  };
  const send = (res, code, type, body, more = {}) => {
    res.writeHead(code, { ...HEAD, 'Content-Type': type, ...more });
    res.end(body);
  };
  const json = (res, code, v, more) => send(res, code, 'application/json; charset=utf-8', JSON.stringify(v), more);
  const page = (res, code, title, body) =>
    send(
      res,
      code,
      'text/html; charset=utf-8',
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${html(title)}</title><link rel="stylesheet" href="/style.css"><main><a class="name" href="${html(SITE)}">FACTORY <b>LIFE</b></a>${body}</main></html>`,
    );
  const gone = (res) =>
    page(
      res,
      410,
      'This link is used up',
      `<h1>This link is used up</h1><p>A link works for ${uses} downloads and ${days} days. Enter your mail address on the website again, and a new one is on its way.</p><p><a class="get" href="${html(SITE)}#play">Get a new link</a></p>`,
    );
  const read = (req, most = 8192) =>
    new Promise((done, fail) => {
      const l = [];
      let n = 0;
      req.on('data', (c) => {
        if ((n += c.length) > most) {
          fail(Object.assign(new Error('too large'), { code: 413 }));
          req.destroy();
        } else l.push(c);
      });
      req.on('end', () => done(Buffer.concat(l).toString('utf8')));
      req.on('error', fail);
    });

  /** Everything about one player: the entry, the links, and what they have written with this mail address. */
  const forget = (id) => {
    q.unsayAll.run(q.mailOf.get(id)?.email ?? '');
    return Number(q.forget.run(id).changes);
  };

  // ---------------------------------------------------------------- what can be asked for
  /** Reviews, bugs and ideas from inside the game. It has no browser and no form, so there is nothing to allow for other websites. */
  async function feedback(req, res) {
    if (often(`say ${who(req)}`, 20, HOUR))
      return json(res, 429, { error: 'Too many at once. Please try again later' });
    let b;
    try {
      b = JSON.parse(await read(req, 200_000));
    } catch (e) {
      if (e.code === 413) throw e;
      return json(res, 400, { error: 'That could not be read' });
    }
    if (typeof b !== 'object' || b === null) return json(res, 400, { error: 'That could not be read' });
    const { entry: e, wrong } = heard(b);
    if (wrong) return json(res, 422, { wrong });
    q.say.run(new Date().toISOString(), e.kind, e.rating, e.title, e.text, e.email, e.version);
    return json(res, 200, { ok: true });
  }
  async function join_(req, res) {
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
      });
      return res.end();
    }
    const form = (req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded');
    const say = (code, v) =>
      form
        ? page(
            res,
            code,
            code === 200 ? 'Look into your mail' : 'Something is missing',
            code === 200
              ? '<h1>Look into your mail</h1><p>Your download link is on its way. It can take a minute. If nothing comes, look into the spam folder.</p>'
              : `<h1>Something is missing</h1><p>${html(Object.values(v.wrong ?? { a: v.error }).join('. '))}</p><p><a class="get" href="${html(SITE)}#play">Back</a></p>`,
          )
        : json(res, code, v, cors);
    // generous, because in mobile networks many people share one address
    if (often(`join ${who(req)}`, 30, HOUR))
      return say(429, { error: 'Too many attempts. Please try again in an hour' });
    const raw = await read(req);
    let b;
    try {
      b = form ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
    } catch {
      return say(400, { error: 'That could not be read' });
    }
    if (typeof b !== 'object' || b === null) return say(400, { error: 'That could not be read' });
    // a field that people do not see. Whoever fills it in is a machine, and is told that all is well
    if (b.company) return say(200, { ok: true });
    const { entry: e, wrong } = clean(b);
    if (wrong) return say(422, { wrong });
    // whoever is already there keeps their entry, and gets a new link. Nobody learns whether an address is known
    if (!q.find.get(e.email))
      q.add.run(e.name, e.email, e.phone, e.pay, e.amount, e.currency, e.news, new Date().toISOString());
    const p = q.find.get(e.email);
    const now = Date.now();
    if (q.sent.get(p.id, now - DAY).n >= 4) return say(200, { ok: true });
    const token = randomBytes(24).toString('base64url');
    q.link.run(hash(token), p.id, now + days * DAY, uses, now);
    const link = `${HOME}/d/${token}`;
    try {
      await post.sendMail({
        from,
        to: { name: p.name, address: p.email },
        subject: 'Your download link for FACTORY LIFE',
        text: `Hello ${p.name},\n\nhere is your personal download link:\n${link}\n\nIt works for ${uses} downloads and ${days} days. If you need a new one, enter your mail address on ${SITE} again.\n\nWindows shows a blue window the first time: choose "More info", then "Run anyway". The game finds new versions by itself.\n\nYou did not ask for this? Then somebody has mistyped their address. Open the link and choose "Delete my data".\n\nHave fun in your workshop!\nVaivik`,
        html: `<div style="font:16px/1.5 Segoe UI,Arial,sans-serif;color:#17191b;max-width:520px"><p>Hello ${html(p.name)},</p><p>here is your personal download link:</p><p><a href="${link}" style="display:inline-block;background:#f2b01e;color:#16110a;padding:14px 26px;font-weight:700;text-decoration:none">Download FACTORY LIFE</a></p><p>It works for ${uses} downloads and ${days} days. If you need a new one, enter your mail address on the <a href="${html(SITE)}">website</a> again.</p><p>Windows shows a blue window the first time: choose <b>More info</b>, then <b>Run anyway</b>. The game finds new versions by itself.</p><p style="color:#5b6469;font-size:14px">You did not ask for this? Then somebody has mistyped their address. Open the link and choose “Delete my data”.</p><p>Have fun in your workshop!<br>Vaivik</p></div>`,
      });
    } catch (x) {
      console.error('mail:', x.message);
      return say(502, { error: 'The mail could not be sent. Please try again in a few minutes' });
    }
    return say(200, { ok: true });
  }
  /** The page behind a link. Opening it uses nothing up, because mail programs look at links by themselves. */
  async function door(req, res, token, act) {
    if (often(`door ${who(req)}`, 60, HOUR)) return page(res, 429, 'One moment', '<h1>Please try again later</h1>');
    const l = q.open.get(hash(token), Date.now());
    if (!l) return gone(res);
    if (req.method === 'GET' && !act) {
      return page(
        res,
        200,
        'Your download',
        `<h1>Hello ${html(l.name)}, the workshop is yours</h1>
        <form method="post" action="/d/${token}/get"><button class="get" name="file" value="FACTORY-LIFE-Setup.exe"><b>Installer</b><span>Recommended. For you alone, no administrator password</span></button>
        <button name="file" value="FACTORY-LIFE-Portable.exe"><b>Portable</b><span>One file, nothing to install</span></button></form>
        <p>${l.left} ${l.left === 1 ? 'download' : 'downloads'} left, until ${new Date(l.until).toUTCString().slice(0, 16)}.</p>
        <h2>Windows shows a blue window</h2><p>That is normal for a new game. Choose <b>More info</b>, then <b>Run anyway</b>. If there is no “Run anyway”, Smart App Control is switched on. Please leave it on and tell me.</p>
        <details><summary>Delete my data</summary><p>Your name, your address, your number and your answers are removed at once. The game keeps working.</p><form method="post" action="/d/${token}/forget"><button>Delete everything about me</button></form></details>`,
      );
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Not like this' });
    if (act === 'forget') {
      forget(l.player);
      return page(res, 200, 'Deleted', '<h1>Everything about you is deleted</h1><p>Have fun with the game.</p>');
    }
    const file = new URLSearchParams(await read(req)).get('file');
    if (act !== 'get' || !FILES.includes(file)) return json(res, 404, { error: 'There is no such file' });
    if (!q.use.run(hash(token)).changes) return gone(res);
    q.count.run(new Date().toISOString(), l.player);
    return send(res, 303, 'text/plain', '', { Location: files + file });
  }
  function admin(req, res, path) {
    if (path === '/admin')
      return send(res, 200, 'text/html; charset=utf-8', readFileSync(join(HERE, 'public/admin.html')));
    if (often(`admin ${who(req)}`, 200, HOUR)) return json(res, 429, { error: 'Too many attempts' });
    const key = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!timingSafeEqual(Buffer.from(hash(key)), Buffer.from(hash(ADMIN)))) {
      return often(`key ${who(req)}`, 10, HOUR)
        ? json(res, 429, { error: 'Too many attempts' })
        : json(res, 401, { error: 'Wrong key' });
    }
    if (path === '/admin/players' && req.method === 'GET') return json(res, 200, q.all.all());
    if (path === '/admin/players.csv' && req.method === 'GET') {
      const l = q.all.all();
      const k = ['id', 'name', 'email', 'phone', 'pay', 'amount', 'currency', 'news', 'agreed', 'downloads', 'last'];
      return send(
        res,
        200,
        'text/csv; charset=utf-8',
        `\ufeff${[k, ...l.map((p) => k.map((x) => p[x]))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`,
        { 'Content-Disposition': 'attachment; filename="players.csv"' },
      );
    }
    const one = /^\/admin\/players\/(\d+)$/.exec(path);
    if (one && req.method === 'DELETE') return json(res, 200, { deleted: forget(Number(one[1])) });
    if (path === '/admin/feedback' && req.method === 'GET') return json(res, 200, q.said.all());
    const word = /^\/admin\/feedback\/(\d+)$/.exec(path);
    if (word && req.method === 'DELETE')
      return json(res, 200, { deleted: Number(q.unsay.run(Number(word[1])).changes) });
    return json(res, 404, { error: 'There is nothing here' });
  }

  const STATIC = { '/style.css': 'text/css; charset=utf-8', '/admin.js': 'text/javascript; charset=utf-8' };
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://x').pathname;
      const d = /^\/d\/([\w-]{32})(?:\/(get|forget))?$/.exec(path);
      if (path === '/api/join' && (req.method === 'POST' || req.method === 'OPTIONS')) return await join_(req, res);
      if (path === '/api/feedback' && req.method === 'POST') return await feedback(req, res);
      if (d) return await door(req, res, d[1], d[2]);
      if (path === '/admin' || path.startsWith('/admin/')) return admin(req, res, path);
      if (Object.hasOwn(STATIC, path))
        return send(res, 200, STATIC[path], readFileSync(join(HERE, 'public', path.slice(1))));
      // the website asks here whether the form can be shown
      if (path === '/health') return json(res, 200, { ok: true }, { 'Access-Control-Allow-Origin': '*' });
      if (path === '/') return send(res, 302, 'text/plain', '', { Location: SITE });
      return json(res, 404, { error: 'There is nothing here' });
    } catch (e) {
      if (e.code !== 413) console.error(req.method, req.url.replace(/\/d\/[\w-]+/, '/d/…'), e.message);
      if (!res.headersSent) json(res, e.code === 413 ? 413 : 500, { error: 'Something went wrong. Please try again' });
    }
  });
  const broom = setInterval(() => q.old.run(Date.now() - 30 * DAY), 6 * HOUR);
  broom.unref();
  server.on('close', () => {
    clearInterval(broom);
    db.close();
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  if (!mailer) {
    // to be read at the start, and not only when the first player waits for a mail
    post.verify().then(
      () => console.log('mail account works'),
      (x) => console.error('mail account does NOT work:', x.message.split('\n')[0]),
    );
  }
  return new Promise((done) => server.listen(Number(env.PORT ?? 8080), () => done(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start();
  console.log(`listening on port ${s.address().port}`);
  for (const k of ['SIGTERM', 'SIGINT']) process.on(k, () => s.close(() => process.exit(0)));
}
