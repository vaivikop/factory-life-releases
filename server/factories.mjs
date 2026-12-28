/** Factories that friends have together: one code for the whole life, saved here and at every partner. What is said and what comes back stands in docs/evolution/SAVED_FACTORY.md of the game. Knows nothing about MySQL and nothing about HTTP: `store` keeps, `meet` are the rooms of `rooms.mjs`. */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

const DAY = 86_400_000;
/** So long somebody is believed to be inside after a restart of this server, when no room is left that would show it. */
const LEASE = 150_000;
const APART = 10_000;
export const LIMITS = { factories: 20, partners: 12, all: 20_000, body: 500_000 };
const PACKED = 400_000;
const LARGEST = 6 * 1024 * 1024;
/** Older versions: so many newest ones together with the present one, and the last of each of so many days. */
const NEWEST = 10;
const DAYS = 14;
const ASKS = 12;
const PARTS = 60;
const COLORS = ['#f2b01e', '#4aa3e8', '#e0563f', '#4cbf73', '#b77fe0', '#ef8fb4', '#e8e4da', '#3fb8b0'];

const sha = (s) => createHash('sha256').update(s, 'utf8').digest();
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(sha(a), sha(b));
const words = (v, most) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\p{Cf}<>[\]|]/gu, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, most)
        // half a sign, sent like that or cut off just now: the database would refuse it
        .replace(/\p{Cs}/gu, '')
    : '';
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const HASH = /^[0-9a-f]{64}$/;
const CODE = /^[A-Z]{4,8}-\d{4}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(-[\w.]{1,20})?$/;
const no = (status, error, why) => [status, { error, ...(why ? { why } : {}) }];
const NOBODY = no(404, 'There is no factory with this code');
const UNREADABLE = no(400, 'That could not be read');
const OWNER = no(403, 'Only the owner of the factory can do that');

/** Like `goodName` and `goodColor` in the game. */
export const card = (v) => {
  const name = words(v?.name, 18);
  return name
    ? { name, color: COLORS.includes(v.color) ? v.color : COLORS[1], look: int(v.look, 0, 99) ? v.look : 0 }
    : null;
};
export const summary = (v) => {
  const ok =
    int(v?.level, 1, 100) &&
    int(v.day, 1, 1e6) &&
    Number.isFinite(v.clock) &&
    v.clock >= 0 &&
    v.clock <= 1440 &&
    int(v.money, -1e13, 1e13) &&
    int(v.units, 0, 1000) &&
    typeof v.version === 'string' &&
    VERSION.test(v.version);
  return ok
    ? {
        name: words(v.name, 60),
        level: v.level,
        day: v.day,
        clock: v.clock,
        money: v.money,
        units: v.units,
        version: v.version,
      }
    : null;
};
/** The saved game stays as it is. But it has to be one: small, packed, and JSON inside. */
export async function packed(v) {
  if (typeof v !== 'string' || !v || v.length > PACKED || !/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return null;
  try {
    const b = Buffer.from(v, 'base64');
    const o = JSON.parse((await promisify(gunzip)(b, { maxOutputLength: LARGEST })).toString('utf8'));
    return typeof o === 'object' && o !== null && !Array.isArray(o) ? b : null;
  } catch {
    return null;
  }
}
/** Is version `a` newer than `b`? */
const newer = (a, b) => {
  const [x, y] = [a, b].map((s) => s.split('-')[0].split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};
/** What happened in one minute is added to the part of the evening it belongs to. A new part begins with every host, and whenever somebody comes or goes: so everybody later hears exactly about the parts they were not in. */
function note(f, facts, at) {
  const here = [f.lease.by, ...f.here].sort().join();
  let p = f.log.at(-1);
  if (!p || p.word !== f.lease.word || p.here !== here) {
    p = { word: f.lease.word, by: f.lease.by, here, at, bought: {} };
    f.log = [...f.log.slice(1 - PARTS), p];
  }
  p.at = at;
  for (const q of Array.isArray(facts) ? facts.slice(0, 10) : []) {
    if (['played', 'shipped', 'money'].includes(q?.t) && int(q.n, -1e13, 1e13)) p[q.t] = (p[q.t] ?? 0) + q.n;
    else if (q?.t === 'level' && int(q.n, 1, 100)) p.level = q.n;
    else if (q?.t === 'bought' && typeof q.what === 'string' && /^[a-z][\w-]{0,39}$/i.test(q.what))
      if (Object.hasOwn(p.bought, q.what) || Object.keys(p.bought).length < 30)
        p.bought[q.what] = (Object.hasOwn(p.bought, q.what) ? p.bought[q.what] : 0) + (int(q.n, 1, 1000) ? q.n : 1);
  }
}
const named = (f, hash) => f.members.find((m) => m.hash === hash)?.name ?? '';
/** What the others have done since somebody was last in it: one line for each person and thing, at most 20. */
function since(f, me, last) {
  const l = new Map();
  for (const p of f.log) {
    if (p.at <= last || p.by === me) continue;
    const add = (t, n, what) => {
      const k = `${p.by} ${t} ${what ?? ''}`;
      const q = l.get(k) ?? { by: named(f, p.by), at: 0, t, n: 0, ...(what ? { what } : {}) };
      l.delete(k); // the newest at the end
      l.set(k, { ...q, at: p.at, n: t === 'level' ? n : q.n + n });
    };
    for (const t of ['back', 'played', 'shipped', 'money', 'level']) if (p[t] !== undefined) add(t, p[t]);
    for (const [what, n] of Object.entries(p.bought)) add('bought', n, what);
  }
  return [...l.values()].slice(-20);
}

/**
 * `store`: `create(f, save)` is false if the code is taken, `taken(code)`, `of(hash)` gives all factories of somebody, `count(hash)` how many, `size()` how many there are,
 * and `change(code, work)` calls `work(f, saves)` while nobody else can touch the factory, and keeps what it changed. `f` is null if there is none, and `f.gone = true` deletes it.
 */
export function factories(store, meet, now = Date.now) {
  const started = now();
  const id = () => Array.from({ length: 16 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[randomInt(36)]).join('');
  const word = () => randomBytes(18).toString('base64url');
  const codeOf = (b) => {
    const c = typeof b.code === 'string' ? b.code.toUpperCase() : '';
    return CODE.test(c) ? c : null;
  };
  /** Is somebody in it? Their room shows it. Right after a restart there is no room yet, and then their word counts. */
  const inside = (f) => !!f.lease?.until && (meet.alive(f.code) || (f.lease.until > now() && now() - started < LEASE));
  const recent = (f) => f.asks.filter((a) => a.at > now() - 30 * DAY);
  const waiting = (f) =>
    recent(f)
      .filter((a) => !a.no)
      .map(({ hash, name }) => ({ hash, name }));
  const people = (f) => f.members.map(({ since: _, ...m }) => m);
  const role = (f, me) => f?.members.find((m) => m.hash === me) ?? null;
  const entry = (f, me) => ({
    id: f.id,
    code: f.code,
    sum: f.sum,
    owner: role(f, me).role === 'owner',
    alone: f.alone,
    members: people(f),
    asks: waiting(f),
    by: named(f, f.by),
    at: f.at,
    inside: inside(f) ? [f.lease.by, ...f.here].map((h) => named(f, h)).filter(Boolean) : null,
  });
  /** Everything with a code. Whoever is no partner hears the same as if there were no factory. */
  const as = async (b, me, who, work) => {
    const code = codeOf(b);
    if (!code) return NOBODY;
    return store.change(code, async (f, saves) => {
      const m = role(f, me);
      if (!m) return NOBODY;
      if (who === 'owner' && m.role !== 'owner') return OWNER;
      return work(f, saves, m);
    });
  };
  const end = (f) => {
    if (f.lease) f.lease.until = 0;
    f.here = [];
    meet.drop(f.code);
  };
  /** The present version goes to the older ones, and those that are too many go. */
  const archive = async (f, saves) => {
    await saves.archive({ rev: f.rev, at: f.at, by: f.by, sum: f.sum });
    await thin(saves);
  };
  const thin = async (saves) => {
    const days = new Set();
    const drop = (await saves.list())
      .sort((a, b) => b.rev - a.rev)
      .filter(({ at }, i) => {
        const day = Math.floor(at / DAY);
        const last = !days.has(day) && day > now() / DAY - DAYS - 1;
        days.add(day);
        return i >= NEWEST - 1 && !last;
      });
    if (drop.length) await saves.drop(drop.map((q) => q.rev));
  };
  const forget = async (f, saves, hash) => {
    f.members = f.members.filter((m) => m.hash !== hash);
    f.here = f.here.filter((h) => h !== hash);
    for (const p of f.log) {
      if (p.by === hash) p.by = '';
      if (p.here.includes(hash)) p.here = '';
    }
    if (f.by === hash) f.by = '';
    await saves.unname(hash);
    if (f.lease?.by === hash) {
      end(f);
      f.lease = null;
    }
  };

  const does = {
    async mine(b, me) {
      const l = await store.of(me);
      return [200, { list: l.sort((a, c) => c.at - a.at).map((f) => entry(f, me)) }];
    },
    async new(b, me) {
      const [who, sum, save] = [card(b.card), summary(b.sum), await packed(b.save)];
      if (!who || !sum || !save) return UNREADABLE;
      if ((await store.count(me)) >= LIMITS.factories)
        return no(409, `You are in ${LIMITS.factories} factories already. Leave or delete one first`, 'full');
      if ((await store.size()) >= LIMITS.all) return no(503, 'There is no room for more factories at the moment');
      const at = now();
      const f = {
        id: id(),
        alone: true,
        rev: 1,
        top: 1,
        at,
        by: me,
        used: at,
        sum,
        members: [{ hash: me, ...who, role: 'owner', last: at, since: at }],
        asks: [],
        log: [],
        here: [],
        lease: { word: word(), by: me, rev: 1, until: at + LEASE, at: 0 },
      };
      do f.code = meet.fresh();
      while (!(await store.create(f, save)));
      meet.hold(f.code);
      return [200, { id: f.id, code: f.code, rev: 1, lease: f.lease.word, room: await meet.card(f.code) }];
    },
    async open(b, me) {
      const who = card(b.card);
      const code = codeOf(b);
      if (!code) return NOBODY;
      if (!who || typeof b.game !== 'string' || !VERSION.test(b.game)) return UNREADABLE;
      /** The word of a host who does not answer any more. */
      let dead = null;
      let held = false;
      const go = () =>
        store.change(code, async (f, saves) => {
          if (!f) return NOBODY;
          const m = role(f, me);
          if (!m) {
            f.asks = recent(f);
            const old = f.asks.find((a) => a.hash === me);
            const at = now();
            // after a no one is not shown again for a day
            if (old) Object.assign(old, who, old.no && at - old.no > DAY ? { no: 0, at } : {});
            else if (f.asks.length < ASKS) f.asks.push({ hash: me, ...who, at });
            else {
              const i = f.asks.findIndex((a) => a.no);
              if (i >= 0) f.asks.splice(i, 1, { hash: me, ...who, at });
            }
            return [202, { as: 'asking', inside: inside(f) }];
          }
          if (newer(f.sum.version, b.game))
            return no(
              426,
              `This factory was played with version ${f.sum.version}. Please update the game first`,
              'version',
            );
          const other = inside(f) && f.lease.by !== me;
          if (other && b.lost === true && dead === null) return f.lease.word;
          Object.assign(m, who);
          const was = m.last;
          const news = since(f, me, was);
          if (other && f.lease.word !== dead) {
            m.last = now();
            return [
              200,
              {
                as: 'guest',
                id: f.id,
                by: named(f, f.lease.by),
                members: people(f),
                since: news,
                owner: m.role === 'owner',
                alone: f.alone,
              },
            ];
          }
          if (!f.alone && m.role !== 'owner')
            return no(403, 'The owner wants to be there when somebody plays in this factory', 'alone');
          // what an answer that got lost has already brought here is one's own
          const yours = b.rev === f.rev || (f.lease?.by === me && int(b.rev, f.lease.rev, f.rev));
          m.last = f.used = now();
          f.lease = { word: word(), by: me, rev: f.rev, until: now() + LEASE, at: 0 };
          f.here = [];
          // before anybody else can look: of two who come in the same moment, the second one finds this room
          meet.hold(code);
          held = true;
          return [
            200,
            {
              as: 'host',
              id: f.id,
              rev: f.rev,
              save: (await saves.read()).toString('base64'),
              sum: f.sum,
              lease: f.lease.word,
              members: people(f),
              asks: waiting(f),
              since: news,
              owner: m.role === 'owner',
              alone: f.alone,
              ...(b.dirty === true ? (yours ? { yours: true } : { both: true }) : {}),
            },
          ];
        });
      let r;
      try {
        r = await go();
        if (typeof r === 'string') {
          dead = (await meet.answers(code)) ? '' : r;
          r = await go();
        }
      } catch (e) {
        if (held) meet.drop(code);
        throw e;
      }
      if (r[1].as === 'host') r[1].room = await meet.card(code);
      return r;
    },
    async save(b, me, last = false) {
      const [sum, save] = [summary(b.sum), await packed(b.save)];
      if (!sum || !save) return UNREADABLE;
      let anew = false;
      const r = await as(b, me, 'partner', async (f, saves, m) => {
        const l = f.lease;
        if (!l || l.by !== me || !same(b.lease, l.word) || (!l.until && !last))
          return no(409, 'Somebody else is playing in this factory now', 'lease');
        // the answer to `close` got lost, and it comes once more
        if (!l.until) return [200, { rev: f.rev }];
        if (!int(b.rev, l.rev, f.rev)) return no(409, 'There is a newer version of this factory', 'rev');
        const at = now();
        if (!last && at - l.at < APART) return no(429, 'Too often', 'soon');
        await archive(f, saves);
        await saves.write(save);
        Object.assign(f, { rev: ++f.top, at, by: me, used: at, sum });
        const here = Array.isArray(b.in) ? b.in.slice(0, LIMITS.partners) : [];
        const all = f.members.filter((q) => q !== m && here.includes(q.hash));
        const before = f.here;
        // this minute belongs to those who were there until now
        note(f, b.log, at);
        for (const q of [m, ...f.members.filter((q) => before.includes(q.hash)), ...all]) q.last = at;
        f.here = all.map((q) => q.hash);
        if (last) {
          end(f);
          return [200, { rev: f.rev }];
        }
        Object.assign(l, { at, until: at + LEASE });
        if (!meet.prolong(f.code)) {
          meet.hold(f.code);
          anew = true;
        }
        return [200, { rev: f.rev, lease: l.word, members: people(f), asks: waiting(f) }];
      });
      if (anew && r[0] === 200) r[1].room = await meet.card(codeOf(b));
      return r;
    },
    close: (b, me) => does.save(b, me, true),
    async keep(b, me) {
      const [sum, save] = [summary(b.sum), await packed(b.save)];
      if (!sum || !save) return UNREADABLE;
      return as(b, me, 'partner', async (f, saves) => {
        if (now() - (f.kept ?? 0) < APART) return no(429, 'Too often', 'soon');
        f.kept = f.used = now();
        await saves.add({ rev: ++f.top, at: f.kept, by: me, sum }, save);
        await thin(saves);
        return [200, {}];
      });
    },
    async let(b, me) {
      if (typeof b.hash !== 'string' || !HASH.test(b.hash) || typeof b.yes !== 'boolean') return UNREADABLE;
      const theirs = b.yes ? await store.count(b.hash) : 0;
      return as(b, me, 'partner', async (f) => {
        if (role(f, b.hash)) return [200, {}];
        const a = f.asks.find((q) => q.hash === b.hash);
        if (!a) return no(404, 'Nobody with this name is waiting');
        if (!b.yes) {
          a.no = now();
          return [200, {}];
        }
        if (f.members.length >= LIMITS.partners)
          return no(409, `A factory has at most ${LIMITS.partners} partners`, 'full');
        if (theirs >= LIMITS.factories) return no(409, `${a.name} is in too many factories already`, 'full');
        const { hash, name, color, look } = a;
        f.members.push({ hash, name, color, look, role: 'partner', last: now(), since: now() });
        f.asks = f.asks.filter((q) => q !== a);
        return [200, {}];
      });
    },
    async drop(b, me) {
      if (typeof b.hash !== 'string' || !HASH.test(b.hash)) return UNREADABLE;
      if (b.hash === me) return no(400, 'To go yourself, leave the factory');
      return as(b, me, 'owner', async (f, saves) => {
        await forget(f, saves, b.hash);
        return [200, {}];
      });
    },
    async leave(b, me) {
      const code = codeOf(b);
      if (code)
        await store.change(code, async (f, saves) => {
          if (!f) return;
          f.asks = f.asks.filter((a) => a.hash !== me);
          const m = role(f, me);
          if (!m) return;
          await forget(f, saves, me);
          if (!f.members.length) f.gone = true;
          else if (m.role === 'owner') f.members.reduce((a, q) => (q.since < a.since ? q : a)).role = 'owner';
        });
      return [200, {}];
    },
    async code(b, me) {
      const old = codeOf(b);
      let fresh = meet.fresh();
      while (await store.taken(fresh)) fresh = meet.fresh();
      const r = await as(b, me, 'owner', async (f) => {
        if (inside(f) && (f.lease.by !== me || f.here.length))
          return no(409, 'Only while nobody else is in it', 'busy');
        f.code = fresh;
        // whoever has knocked with the old code is not waited for
        f.asks = [];
        return [200, { code: fresh }];
      });
      if (r[0] === 200) meet.move(old, fresh);
      return r;
    },
    async rule(b, me) {
      if (typeof b.alone !== 'boolean') return UNREADABLE;
      return as(b, me, 'owner', async (f) => {
        f.alone = b.alone;
        return [200, {}];
      });
    },
    old: (b, me) =>
      as(b, me, 'partner', async (f, saves) => {
        const l = (await saves.list()).sort((a, q) => q.rev - a.rev);
        return [200, { list: l.map(({ rev, at, by, sum }) => ({ rev, at, by: named(f, by), sum })) }];
      }),
    async back(b, me) {
      if (!int(b.rev, 1, 1e12)) return UNREADABLE;
      return as(b, me, 'owner', async (f, saves) => {
        if (inside(f)) return no(409, 'Only while nobody is in it', 'busy');
        const was = (await saves.list()).find((q) => q.rev === b.rev);
        if (!was) return no(404, 'This version is not there any more');
        const save = await saves.get(b.rev);
        await archive(f, saves);
        await saves.write(save);
        const at = now();
        Object.assign(f, { rev: ++f.top, at, by: me, used: at, sum: was.sum, lease: null, here: [] });
        f.log = [...f.log.slice(1 - PARTS), { word: '', by: me, here: me, at, bought: {}, back: 1 }];
        return [200, { rev: f.rev }];
      });
    },
    delete: (b, me) =>
      as(b, me, 'owner', async (f) => {
        end(f);
        f.gone = true;
        return [200, {}];
      }),
  };
  return {
    /** One question of the game. Whoever asks is known by the checksum of their secret only. */
    async ask(what, b) {
      if (!Object.hasOwn(does, what)) return no(404, 'There is nothing here');
      if (typeof b?.key !== 'string' || !/^[\w-]{32,64}$/.test(b.key)) return UNREADABLE;
      return does[what](b, sha(b.key).toString('hex'));
    },
    /** The rooms, with what they need to know about factories: who knocks, and that a host who shuts the door has gone. */
    async room(what, b) {
      const code = codeOf(b);
      if (what === 'knock' && code && typeof b.key === 'string' && /^[\w-]{32,64}$/.test(b.key)) {
        const hash = sha(b.key).toString('hex');
        const who = await store.change(code, async (f) => (f ? { who: hash, partner: !!role(f, hash) } : undefined));
        return meet.knock(b, who);
      }
      const r = await meet[what](b);
      if (what === 'host' && b.close && r[0] === 200 && code)
        await store.change(code, async (f) => {
          // somebody else may have opened it in the meantime
          if (!f?.lease || meet.alive(code)) return;
          f.lease.until = 0;
          f.here = [];
        });
      return r;
    },
  };
}
