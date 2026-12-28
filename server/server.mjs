// FACTORY LIFE: sign-ups, download links by mail, the files of the game, feedback from the game, and the admin panel. Settings come from the environment, see README.md.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { connect } from './db.mjs';
import { factories, LIMITS } from './factories.mjs';
import { FILES, shelf } from './files.mjs';
import { iceFrom, rooms } from './rooms.mjs';
import { report, visit } from './stats.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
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
  // it stands in the mail: nobody may use that to send strangers a link of their own
  else if (/[/\\@:<>]|\bwww\./i.test(name) || /[a-z0-9-]\.[a-z]{2,}(?![a-z.])/.test(name))
    wrong.name = 'Only your name, please, without an address';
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
const KINDS = ['review', 'bug', 'idea', 'survey'];
/** What can be ticked in the short questions. The game and the panel know the words for it. */
const TICKS = [
  'making',
  'van',
  'business',
  'friends',
  'building',
  'story',
  'automation',
  'looks',
  'sound',
  'speed',
  'start',
  'controls',
  'bugs',
  'more',
];
const ticks = (v) => (Array.isArray(v) ? [...new Set(v.filter((t) => TICKS.includes(t)))] : []);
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
  if (entry.kind === 'survey') {
    const a = typeof b.answers === 'object' && b.answers !== null ? b.answers : {};
    const n = (x, most) => (Number.isFinite(x) && x > 0 ? Math.min(most, Math.round(x)) : 0);
    const answers = {
      best: ticks(a.best),
      better: ticks(a.better),
      tell: ['yes', 'maybe', 'no'].includes(a.tell) ? a.tell : '',
      minutes: n(a.minutes, 4_000_000),
      level: n(a.level, 30),
    };
    return entry.rating ? { entry: { ...entry, answers } } : { wrong: { rating: 'Stars are missing' } };
  }
  if (!entry.kind || entry.text.length < 3) return { wrong: { text: 'There is nothing in it' } };
  if (mail && !MAIL.test(mail)) return { wrong: { email: 'This does not look like a mail address' } };
  return { entry };
}
/** A cell of the table. Leading signs would be read as a formula by Excel. */
export const cell = (v) => {
  const s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

const APP = ['PUBLIC_URL', 'SITE_URL', 'ADMIN_KEY', 'DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const SMTP = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'];
/** SMTP_SECURE=true speaks TLS from the first byte (port 465). Otherwise the connection has to change to TLS before the password is sent (port 587). "none" is for a mail server on a test machine only. */
export const smtp = (env) => ({
  host: env.SMTP_HOST,
  port: Number(env.SMTP_PORT),
  secure: env.SMTP_SECURE === 'true',
  requireTLS: env.SMTP_SECURE !== 'none',
  // Google shows its app passwords in four groups, and the spaces do not belong to them
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_HOST === 'smtp.gmail.com' ? env.SMTP_PASSWORD.replace(/\s/g, '') : env.SMTP_PASSWORD,
  },
});

/** Whom an address belongs to. A home has a whole block of IPv6 addresses, and could otherwise come as somebody else each time. */
export function home(ip = '') {
  const v4 = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip)?.[1];
  if (v4 || !ip.includes(':')) return v4 ?? ip;
  const [head, tail] = ip.split('::').map((s) => s.split(':').filter(Boolean));
  const all = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return all
    .slice(0, 4)
    .map((h) => parseInt(h, 16).toString(16))
    .join(':');
}

export async function start(env = process.env, mailer = null) {
  const missing = [...APP, ...(mailer ? [] : SMTP)].filter((k) => !env[k]?.trim());
  if (missing.length) throw new Error(`These settings are missing: ${missing.join(', ')}`);
  const HOME = env.PUBLIC_URL.replace(/\/+$/, '');
  const SITE = env.SITE_URL.replace(/\/*$/, '/');
  const ADMIN = env.ADMIN_KEY;
  if (ADMIN.length < 24) throw new Error('ADMIN_KEY needs at least 24 characters');
  /** Where the newest version is published. Only this server looks there, players get their files from here. */
  const source = (
    env.FILES_URL || 'https://github.com/vaivikop/factory-life-releases/releases/latest/download/'
  ).replace(/\/*$/, '/');
  const uses = Number(env.DOWNLOADS_PER_LINK) || 3;
  const days = Number(env.LINK_DAYS) || 7;
  const from = { name: 'FACTORY LIFE', address: env.SMTP_FROM ?? 'test@localhost' };
  const post = mailer ?? nodemailer.createTransport(smtp(env));
  const origin = new URL(SITE).origin;
  const db = await connect(env);
  const files = await shelf(env.FILES_PATH || join(tmpdir(), 'factory-life-files'), source);
  /** The mail account, as it was at the last mail. */
  const mail = { ok: null, error: null, at: null };
  const mailed = (e) => Object.assign(mail, { ok: !e, error: e ? e.message.split('\n')[0] : null, at: new Date() });
  const started = new Date();

  // a download can break off and go on: the address of the file works for some hours, and cannot be guessed
  const seal = (s) =>
    createHmac('sha256', hash(`files ${ADMIN}`))
      .update(s)
      .digest('base64url')
      .slice(0, 32);
  const same = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));
  /** Who has the admin panel open: a checksum of the cookie, and until when. */
  const open = new Map();
  const cookie = (req) => /(?:^|;\s*)admin=([\w-]{43})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? '';

  // ponytail: counters in memory, one process. Behind several processes they belong into the database
  const seen = new Map();
  /** When something has happened, as far as it still counts. */
  const times = (key) => {
    const q = seen.get(key);
    return q ? q.l.filter((t) => t > Date.now() - q.ms) : [];
  };
  const tidy = () => {
    for (const k of [...seen.keys()]) if (!times(k).length) seen.delete(k);
    // a flood of visitors must not wipe out who has guessed keys, and what counts for the whole day
    for (const k of [...seen.keys()]) {
      if (seen.size <= 15_000) break;
      if (!/^(key|all) /.test(k)) seen.delete(k);
    }
  };
  const often = (key, most, ms) => {
    if (seen.size > 20_000) tidy();
    const l = times(key);
    if (l.length >= most) return true;
    l.push(Date.now());
    seen.set(key, { l, ms });
    return false;
  };
  /** The address of the visitor. Behind a proxy it is the last one that the proxy has added. It is never stored. */
  const who = (req) =>
    home(
      (env.TRUST_PROXY === 'cloudflare' && req.headers['cf-connecting-ip']) ||
        (env.TRUST_PROXY === '1'
          ? (req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim() || req.socket.remoteAddress
          : req.socket.remoteAddress),
    );

  const HEAD = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
    ...(HOME.startsWith('https:') ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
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
      // whoever says beforehand that it is too much is not listened to at all
      if (Number(req.headers['content-length']) > most) {
        req.resume();
        return fail(Object.assign(new Error('too large'), { code: 413 }));
      }
      req.on('data', (c) => {
        if ((n += c.length) > most) {
          // the rest is read and thrown away, so that the answer still gets through
          l.length = 0;
          fail(Object.assign(new Error('too large'), { code: 413 }));
        } else l.push(c);
      });
      req.on('end', () => done(Buffer.concat(l).toString('utf8')));
      req.on('error', fail);
    });

  // ---------------------------------------------------------------- what can be asked for
  /** Reviews, bugs and ideas from inside the game. It has no browser and no form, so there is nothing to allow for other websites. */
  async function feedback(req, res) {
    if (often(`say ${who(req)}`, 20, HOUR) || times('all feedback').length >= 2000)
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
    often('all feedback', 2000, DAY);
    await db.addFeedback(e);
    return json(res, 200, { ok: true });
  }
  /** Something small from the game or the website. Whatever makes no sense is dropped without a word. */
  const small = async (req, most) => {
    try {
      return JSON.parse(await read(req, most));
    } catch (e) {
      if (e.code === 413) throw e;
      return null;
    }
  };
  /** Numbers from a game whose player has said yes, or the wish to delete them. */
  async function numbers(req, res, forget) {
    if (often(`stats ${who(req)}`, 400, HOUR)) return json(res, 429, { error: 'Too many at once' });
    const b = await small(req, 40_000);
    if (forget) {
      if (typeof b?.id !== 'string' || !/^[\w-]{22}$/.test(b.id))
        return json(res, 400, { error: 'That could not be read' });
      await db.forgetReports(b.id);
      return json(res, 200, { ok: true });
    }
    const r = report(b);
    if (!r) return json(res, 400, { error: 'That could not be read' });
    // many people can share one address, but not hundreds a day: made-up players would drown the real ones
    if (!times(`id ${r.id}`).length && often(`ids ${who(req)}`, 100, DAY))
      return json(res, 429, { error: 'Too many at once' });
    often(`id ${r.id}`, 1, DAY);
    return (await db.addReport(r)) ? json(res, 200, { ok: true }) : json(res, 409, { error: 'Not like this' });
  }
  /** The website counts how often it is opened: only the day, the step and the website before. */
  async function hit(req, res) {
    const v = visit(await small(req, 500));
    if (v && req.headers.origin === origin && !often(`hit ${who(req)}`, 60, HOUR)) await db.addVisit(v);
    res.writeHead(204, { ...HEAD, 'Access-Control-Allow-Origin': origin, Vary: 'Origin' });
    res.end();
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
    // only our own page. A browser without JavaScript may keep to itself where a form comes from
    if (![undefined, origin, ...(form ? ['null'] : [])].includes(req.headers.origin))
      return say(403, { error: 'Please use the form on our website' });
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
    const now = Date.now();
    const token = randomBytes(24).toString('base64url');
    const p = await db.signUp(
      e,
      { hash: hash(token), uses, created: new Date(now), expires: new Date(now + days * DAY) },
      4,
      new Date(now - DAY),
    );
    if (!p) return say(200, { ok: true });
    try {
      await letter(p, token);
    } catch {
      return say(502, { error: 'The mail could not be sent. Please try again in a few minutes' });
    }
    return say(200, { ok: true });
  }
  /** The mail with the personal link. */
  async function letter(p, token) {
    const link = `${HOME}/d/${token}`;
    try {
      // ponytail: fits an account of Gmail, which is locked after 500 a day. A setting once the mails go another way
      if (often('all mails', 400, DAY)) throw new Error('400 mails in one day, the rest has to wait');
      await post.sendMail({
        from,
        to: { name: p.name, address: p.email },
        subject: 'Your download link for FACTORY LIFE',
        text: `Hello ${p.name},\n\nhere is your personal download link:\n${link}\n\nIt works for ${uses} downloads and ${days} days. If you need a new one, enter your mail address on ${SITE} again.\n\nWindows shows a blue window the first time: choose "More info", then "Run anyway". The game finds new versions by itself.\n\nYou did not ask for this? Then somebody has mistyped their address. Open the link and choose "Delete my data".\n\nHave fun in your workshop!\nVaivik`,
        html: `<div style="font:16px/1.5 Segoe UI,Arial,sans-serif;color:#17191b;max-width:520px"><p>Hello ${html(p.name)},</p><p>here is your personal download link:</p><p><a href="${link}" style="display:inline-block;background:#f2b01e;color:#16110a;padding:14px 26px;font-weight:700;text-decoration:none">Download FACTORY LIFE</a></p><p>It works for ${uses} downloads and ${days} days. If you need a new one, enter your mail address on the <a href="${html(SITE)}">website</a> again.</p><p>Windows shows a blue window the first time: choose <b>More info</b>, then <b>Run anyway</b>. The game finds new versions by itself.</p><p style="color:#5b6469;font-size:14px">You did not ask for this? Then somebody has mistyped their address. Open the link and choose “Delete my data”.</p><p>Have fun in your workshop!<br>Vaivik</p></div>`,
      });
      mailed();
    } catch (x) {
      mailed(x);
      console.error('mail:', x.message);
      throw x;
    }
  }
  /** The page behind a link. Opening it uses nothing up, because mail programs look at links by themselves. */
  async function door(req, res, token, act) {
    if (often(`door ${who(req)}`, 60, HOUR)) return page(res, 429, 'One moment', '<h1>Please try again later</h1>');
    const l = await db.link(hash(token));
    if (!l) return gone(res);
    if (req.method === 'GET' && !act) {
      return page(
        res,
        200,
        'Your download',
        `<h1>Hello ${html(l.name)}, the workshop is yours</h1>${files.state.version ? `<p>Version ${html(files.state.version)} for Windows 10 and 11</p>` : ''}
        <form method="post" action="/d/${token}/get"><button class="get" name="file" value="FACTORY-LIFE-Setup.exe"><b>Installer</b><span>Recommended. For you alone, no administrator password</span></button>
        <button name="file" value="FACTORY-LIFE-Portable.exe"><b>Portable</b><span>One file, nothing to install</span></button></form>
        <p>${l.uses} ${l.uses === 1 ? 'download' : 'downloads'} left, until ${l.expires.toUTCString().slice(0, 16)}.</p>
        <h2>Windows shows a blue window</h2><p>That is normal for a new game. Choose <b>More info</b>, then <b>Run anyway</b>. If there is no “Run anyway”, Smart App Control is switched on. Please leave it on and tell me.</p>
        <details><summary>Delete my data</summary><p>Your name, your address, your number and your answers are removed at once. The game keeps working.</p><form method="post" action="/d/${token}/forget"><button>Delete everything about me</button></form></details>`,
      );
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Not like this' });
    if (act === 'forget') {
      await db.forget(l.player);
      return page(res, 200, 'Deleted', '<h1>Everything about you is deleted</h1><p>Have fun with the game.</p>');
    }
    const file = new URLSearchParams(await read(req)).get('file');
    if (act !== 'get' || !FILES.includes(file)) return json(res, 404, { error: 'There is no such file' });
    if (!files.has(file)) {
      void files.refresh();
      return page(
        res,
        503,
        'One moment',
        '<h1>The newest version is on its way to this server</h1><p>Please try again in two minutes. Nothing has been used up.</p>',
      );
    }
    if (!(await db.download(hash(token), l.player, file, files.state.version ?? ''))) return gone(res);
    const until = Date.now() + 6 * HOUR;
    return send(res, 303, 'text/plain', '', { Location: `/get/${until}-${seal(`${until} ${file}`)}/${file}` });
  }
  async function admin(req, res, path) {
    if (path === '/admin')
      return send(res, 200, 'text/html; charset=utf-8', readFileSync(join(HERE, 'public/admin.html')));
    if (often(`admin ${who(req)}`, 2000, HOUR)) return json(res, 429, { error: 'Too many attempts' });
    // after ten wrong keys even the right one has to wait, otherwise one could go on guessing
    const wrong = () => times(`key ${who(req)}`).length >= 10;
    const refuse = () => {
      often(`key ${who(req)}`, 10, HOUR);
      console.warn('a wrong key at the admin panel');
      return wrong()
        ? json(res, 429, { error: 'Too many attempts. Try again in an hour' })
        : json(res, 401, { error: 'Wrong key' });
    };
    const mine = 'Path=/admin; HttpOnly; Secure; SameSite=Strict';
    if (path === '/admin/login' && req.method === 'POST') {
      if (wrong()) return refuse();
      let b = null;
      try {
        b = JSON.parse(await read(req));
      } catch {
        // the same as a wrong key
      }
      if (typeof b?.key !== 'string' || !same(b.key, ADMIN)) return refuse();
      const t = randomBytes(32).toString('base64url');
      for (const [k, until] of open) if (until < Date.now()) open.delete(k);
      open.set(hash(t), Date.now() + 12 * HOUR);
      console.log('the admin panel was opened');
      return json(res, 200, { ok: true }, { 'Set-Cookie': `admin=${t}; Max-Age=43200; ${mine}` });
    }
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const session = hash(cookie(req));
    if (bearer !== undefined) {
      if (wrong() || !same(bearer, ADMIN)) return refuse();
    } else if (!((open.get(session) ?? 0) > Date.now())) return json(res, 401, { error: 'Please sign in' });
    // another website can make a browser send something, but not with a head of its own
    else if (req.method !== 'GET' && req.headers['x-admin'] !== '1') return json(res, 403, { error: 'Not like this' });

    if (path === '/admin/logout' && req.method === 'POST') {
      open.delete(session);
      return json(res, 200, { ok: true }, { 'Set-Cookie': `admin=; Max-Age=0; ${mine}` });
    }
    if (path === '/admin/overview' && req.method === 'GET') {
      return json(res, 200, {
        now: new Date(),
        started,
        mail,
        files: { ...files.state, busy: files.busy() },
        rules: { uses, days },
        rooms: meet.size(),
        factories: await db.factories.size(),
        relay: !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN),
        ...(await db.overview(new Date(Date.now() - 30 * DAY))),
      });
    }
    if (path === '/admin/stats' && req.method === 'GET') {
      const n = Number(new URL(req.url, 'http://x').searchParams.get('days'));
      return json(res, 200, await db.statistics(new Date(Date.now() - ([7, 30, 90, 365].includes(n) ? n : 30) * DAY)));
    }
    if (path === '/admin/files' && req.method === 'POST') {
      void files.refresh();
      return json(res, 202, { ok: true });
    }
    const again = /^\/admin\/players\/(\d+)\/link$/.exec(path);
    if (again && req.method === 'POST') {
      const token = randomBytes(24).toString('base64url');
      const now = Date.now();
      const p = await db.newLink(Number(again[1]), {
        hash: hash(token),
        uses,
        created: new Date(now),
        expires: new Date(now + days * DAY),
      });
      if (!p) return json(res, 404, { error: 'This player is not there any more' });
      try {
        await letter(p, token);
      } catch {
        return json(res, 502, { error: `The mail could not be sent: ${mail.error}` });
      }
      return json(res, 200, { ok: true });
    }
    if (path === '/admin/players' && req.method === 'GET') return json(res, 200, await db.players());
    const table = /^\/admin\/(players|feedback)\.csv$/.exec(path)?.[1];
    if (table && req.method === 'GET') {
      const l = await db[table]();
      const k = {
        players: ['id', 'name', 'email', 'phone', 'pay', 'amount', 'currency', 'news', 'agreed', 'downloads', 'last'],
        feedback: ['id', 'at', 'kind', 'rating', 'title', 'text', 'email', 'version', 'done'],
      }[table];
      return send(
        res,
        200,
        'text/csv; charset=utf-8',
        `\ufeff${[k, ...l.map((p) => k.map((x) => p[x]))].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`,
        { 'Content-Disposition': `attachment; filename="${table}.csv"` },
      );
    }
    const one = /^\/admin\/players\/(\d+)$/.exec(path);
    if (one && req.method === 'DELETE') return json(res, 200, { deleted: await db.forget(Number(one[1])) });
    if (path === '/admin/feedback' && req.method === 'GET') return json(res, 200, await db.feedback());
    const word = /^\/admin\/feedback\/(\d+)$/.exec(path);
    if (word && req.method === 'DELETE') return json(res, 200, { deleted: await db.removeFeedback(Number(word[1])) });
    const done = /^\/admin\/feedback\/(\d+)\/(done|open)$/.exec(path);
    if (done && req.method === 'POST') {
      return json(res, 200, { changed: await db.markFeedback(Number(done[1]), done[2] === 'done') });
    }
    return json(res, 404, { error: 'There is nothing here' });
  }

  const STATIC = {
    '/style.css': 'text/css; charset=utf-8',
    '/admin.css': 'text/css; charset=utf-8',
    '/admin.js': 'text/javascript; charset=utf-8',
    '/head.woff2': 'font/woff2',
    '/text.woff2': 'font/woff2',
    '/bold.woff2': 'font/woff2',
  };
  const meet = rooms(iceFrom(env), Date.now, db.factories.taken);
  const works = factories(db.factories, meet);
  /** Friends who want to play together find each other here. The game asks, not a page, so nothing has to be allowed for other websites. */
  async function room(req, res, what) {
    const later = () => json(res, 429, { error: 'Too many attempts. Please try again in an hour' });
    // the host waits here all evening, but does not open one game after the other: two people could use up all rooms
    if (often(`room ${who(req)}`, 1200, HOUR) || (what === 'open' && often(`open ${who(req)}`, 30, HOUR)))
      return later();
    let b;
    try {
      b = JSON.parse(await read(req, 60_000));
    } catch (e) {
      if (e.code === 413) throw e;
      return json(res, 400, { error: 'That could not be read' });
    }
    if (typeof b !== 'object' || b === null) return json(res, 400, { error: 'That could not be read' });
    // friends may mistype a code. But nobody can try them all, whichever way they ask
    const asks = what === 'look' || what === 'knock';
    if (asks && times(`code ${who(req)}`).length >= 40) return later();
    const [code, v] = await works.room(what, b);
    if (asks && code === 404) often(`code ${who(req)}`, 40, HOUR);
    return json(res, code, v);
  }
  /** Factories that friends have together. What may be asked, and by whom, stands in `factories.mjs`. Here is only how often. */
  async function factory(req, res, what) {
    const at = who(req);
    if (
      often(`factory ${at}`, 1200, HOUR) ||
      (what === 'open' && often(`enter ${at}`, 60, HOUR)) ||
      (what === 'new' && (times('all factories').length >= 2000 || often(`found ${at}`, 10, DAY)))
    )
      return json(res, 429, { error: 'Too many attempts. Please try again later' });
    let b;
    try {
      b = JSON.parse(await read(req, LIMITS.body));
    } catch (e) {
      if (e.code === 413) throw e;
      return json(res, 400, { error: 'That could not be read' });
    }
    // the same count as for the rooms: a code is a code, whichever door somebody tries
    if (what === 'open' && times(`code ${at}`).length >= 40)
      return json(res, 429, { error: 'Too many attempts. Please try again in an hour' });
    const [code, v] = await works.ask(what, b);
    if (what === 'open' && code === 404) often(`code ${at}`, 40, HOUR);
    if (what === 'new' && code === 200) often('all factories', 2000, DAY);
    return json(res, code, v);
  }
  /** The file itself, after the page behind the link has said yes. */
  async function give(req, res, until, sign, file) {
    if (!same(sign, seal(`${until} ${file}`)) || Number(until) < Date.now() || !files.has(file)) return gone(res);
    if (often(`file ${who(req)}`, 300, HOUR))
      return json(res, 429, { error: 'Too many at once. Please try again later' });
    await files.send(req, res, file, HEAD);
  }
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://x').pathname;
      // Cloudflare says how the visitor has come. Without encryption nobody may send a key or a name
      if (env.TRUST_PROXY === 'cloudflare' && req.headers['x-forwarded-proto'] === 'http') {
        return send(res, 308, 'text/plain', '', { Location: `${HOME}${path}` });
      }
      const d = /^\/d\/([\w-]{32})(?:\/(get|forget))?$/.exec(path);
      const g = /^\/get\/(\d{13})-([\w-]{32})\/([\w-]+\.exe)$/.exec(path);
      if (g && (req.method === 'GET' || req.method === 'HEAD')) return await give(req, res, g[1], g[2], g[3]);
      if (path === '/api/join' && (req.method === 'POST' || req.method === 'OPTIONS')) return await join_(req, res);
      // a browser says from which website it writes, the game does not. So no website can let its visitors write here
      if (/^\/api\/(feedback|stats|room|factory)(\/|$)/.test(path) && req.headers.origin !== undefined)
        return json(res, 403, { error: 'Only for the game' });
      if (path === '/api/feedback' && req.method === 'POST') return await feedback(req, res);
      if ((path === '/api/stats' || path === '/api/stats/forget') && req.method === 'POST')
        return await numbers(req, res, path.endsWith('/forget'));
      if (path === '/api/hit' && req.method === 'POST') return await hit(req, res);
      const r = /^\/api\/room\/(open|host|look|knock|answer)$/.exec(path);
      if (r && req.method === 'POST') return await room(req, res, r[1]);
      const w = /^\/api\/factory\/([a-z]+)$/.exec(path);
      if (w && req.method === 'POST') return await factory(req, res, w[1]);
      if (d) return await door(req, res, d[1], d[2]);
      if (path === '/admin' || path.startsWith('/admin/')) return await admin(req, res, path);
      if (Object.hasOwn(STATIC, path))
        return send(res, 200, STATIC[path], readFileSync(join(HERE, 'public', path.slice(1))));
      // the website asks here whether the form can be shown: only if an entry could be stored as well
      if (path === '/health') {
        const ok = await db.alive().then(
          () => true,
          () => false,
        );
        return json(res, ok ? 200 : 503, { ok }, { 'Access-Control-Allow-Origin': '*' });
      }
      if (path === '/') return send(res, 302, 'text/plain', '', { Location: SITE });
      return json(res, 404, { error: 'There is nothing here' });
    } catch (e) {
      // what MySQL says can contain what somebody has sent, for example a code
      if (e.code !== 413)
        console.error(
          req.method,
          req.url.split('?')[0].replace(/\/(d|get)\/[\w-]+/, '/$1/…'),
          e.sqlState ? e.code : e.message,
        );
      if (res.headersSent) return;
      if (e.code === 413) json(res, 413, { error: 'That is too large' }, { Connection: 'close' });
      else json(res, 500, { error: 'Something went wrong. Please try again' });
    }
  });
  const broom = setInterval(() => {
    db.sweep(new Date(Date.now() - 30 * DAY)).catch((e) => console.error('sweep:', e.message));
    // numbers about the game are kept for a year and a half
    db.sweepReports(new Date(Date.now() - 550 * DAY)).catch((e) => console.error('sweep:', e.message));
    // a factory where nobody has been for a year
    db.factories.sweep(new Date(Date.now() - 365 * DAY)).catch((e) => console.error('sweep:', e.message));
  }, 6 * HOUR);
  broom.unref();
  if (env.FILES_URL !== 'none')
    void files.refresh().then(() => files.state.error && console.error('files:', files.state.error));
  const news = setInterval(() => env.FILES_URL !== 'none' && void files.refresh(), 10 * 60_000);
  news.unref();
  server.on('close', () => {
    clearInterval(broom);
    clearInterval(news);
    void db.close();
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  if (!mailer) {
    // to be read at the start, and not only when the first player waits for a mail
    post.verify().then(
      () => {
        mailed();
        console.log('mail account works');
      },
      (x) => {
        mailed(x);
        console.error('mail account does NOT work:', mail.error);
      },
    );
  }
  return new Promise((done) => server.listen(Number(env.PORT ?? 8080), () => done(server)));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await start().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
  console.log(`listening on port ${s.address().port}`);
  for (const k of ['SIGTERM', 'SIGINT']) process.on(k, () => s.close(() => process.exit(0)));
}
