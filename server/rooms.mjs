/** Introduces friends who want to play together: the host gets a code, a friend knocks with it, and both exchange one short description of how to reach each other. After that they talk directly. Everything is in memory and forgotten with the room. The room of a saved factory (`factories.mjs`) always has the code of that factory. */
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const WORDS =
  'AMBER ANVIL ASPEN BADGER BARREL BEACON BIRCH BOLT BRASS BRIDGE CEDAR CHISEL COBALT COMET COPPER CRANE DELTA EAGLE EMBER FALCON FORGE GARNET GIRDER HAMMER HARBOR HERON INDIGO IRON IVORY JASPER KESTREL LANTERN LATHE LUMEN MAGNET MAPLE MARBLE METEOR NEEDLE NICKEL ORBIT OTTER PEBBLE PISTON PLANET QUARRY RAVEN RIVET ROCKET SADDLE SILVER SPARK SPRING STEEL SUMMIT TIGER TIMBER TORCH TURBINE VELVET WALNUT WILLOW WINCH ZENITH'.split(
    ' ',
  );
/** A room without its host for so long is gone. */
const EMPTY = 45_000;
/** Whoever has just opened a factory, or saves it, is believed to be there for so long, also before the first request of the room. */
const GRACE = 150_000;
/** So long a host has to ask again when a friend says that the line is broken. A living one does it at once. */
const PULSE = 4000;
/** Longest wait for news in one request. Cloudflare allows a hundred seconds. */
const WAIT = 25_000;
const ROOMS = 2000;
const KNOCKS = 12;
const LONGEST = 24_000;
const key = () => randomBytes(18).toString('base64url');
const same = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const text = (v, most) => (typeof v === 'string' && v.length > 0 && v.length <= most ? v : null);

/** `ice` gives the servers that help two computers to find each other. `taken` says whether a code belongs to a saved factory. */
export function rooms(ice, now = Date.now, taken = async () => false) {
  const all = new Map();
  const wake = (l) => {
    for (const f of l.splice(0)) f();
  };
  const news = (l, ready, ms = WAIT) =>
    new Promise((done) => {
      if (ready()) return done();
      const t = setTimeout(end, ms);
      function end() {
        clearTimeout(t);
        const i = l.indexOf(end);
        if (i >= 0) l.splice(i, 1);
        done();
      }
      l.push(end);
    });
  const sweep = () => {
    for (const [c, r] of all) if (now() - r.seen > EMPTY) shut(c, r);
  };
  const shut = (c, r) => {
    all.delete(c);
    r.gone = true;
    wake(r.bell);
    wake(r.pulse);
    for (const k of r.knocks.values()) wake(k.bell);
  };
  const find = (code) => {
    sweep();
    return all.get(String(code ?? '').toUpperCase());
  };
  const fresh = () => {
    let code;
    do code = `${WORDS[randomInt(WORDS.length)]}-${String(randomInt(10_000)).padStart(4, '0')}`;
    while (all.has(code));
    return code;
  };
  const make = (code, seen) => {
    const r = { key: key(), seen, knocks: new Map(), bell: [], gone: false, calls: 0, pulse: [] };
    all.set(code, r);
    return r;
  };
  return {
    size: () => (sweep(), all.size),
    // ------------------------------------------------ for saved factories
    /** A code that no room has. */
    fresh,
    alive: (code) => !!find(code),
    /** A room for the host of a factory. Whatever had this code before is over. */
    hold(code) {
      const old = all.get(code);
      if (old) shut(code, old);
      make(code, now() + GRACE - EMPTY);
    },
    /** What the host needs to know about it, or null if it is gone. */
    async card(code) {
      const r = all.get(code);
      return r ? { code, key: r.key, ice: await ice() } : null;
    },
    /** The host has saved. False if there is no room any more, for example after a restart. */
    prolong(code) {
      const r = find(code);
      if (r) r.seen = Math.max(r.seen, now() + (r.calls ? 0 : GRACE - EMPTY));
      return !!r;
    },
    drop(code) {
      const r = all.get(code);
      if (r) shut(code, r);
    },
    move(from, to) {
      const r = all.get(from);
      if (!r) return;
      all.delete(from);
      all.set(to, r);
    },
    /** Is the host still there? They get an answer without news, and have to ask again. */
    async answers(code) {
      const r = find(code);
      if (!r) return false;
      const n = r.calls;
      wake(r.bell);
      await news(r.pulse, () => r.gone || r.calls > n, PULSE);
      return !r.gone && r.calls > n;
    },
    // ------------------------------------------------ for the game
    /** The host opens a room. */
    async open() {
      sweep();
      if (all.size >= ROOMS) return [503, { error: 'Too many games at once. Please try again later' }];
      let code = fresh();
      while ((await taken(code)) || all.has(code)) code = fresh();
      const r = make(code, now());
      return [200, { code, key: r.key, ice: await ice() }];
    },
    /** The host waits for somebody to knock, and brings answers for those who did. */
    async host(b) {
      const r = find(b.code);
      if (!r || !same(b.key, r.key)) return [404, { error: 'This game is over' }];
      r.seen = now();
      r.calls++;
      wake(r.pulse);
      if (b.close) {
        shut(String(b.code).toUpperCase(), r);
        return [200, {}];
      }
      for (const a of Array.isArray(b.answers) ? b.answers.slice(0, KNOCKS) : []) {
        const k = r.knocks.get(a?.id);
        if (!k || k.answer) continue;
        k.answer = text(a.answer, LONGEST) ?? 'no';
        wake(k.bell);
      }
      const waiting = () => [...r.knocks].filter(([, k]) => !k.told);
      if (b.wait !== false) await news(r.bell, () => r.gone || waiting().length > 0);
      if (r.gone) return [404, { error: 'This game is over' }];
      r.seen = now();
      const l = waiting();
      for (const [, k] of l) k.told = true;
      return [200, { knocks: l.map(([id, k]) => ({ id, offer: k.offer, ...k.who })) }];
    },
    /** What a friend needs before knocking. */
    async look(b) {
      return find(b.code) ? [200, { ice: await ice() }] : [404, { error: 'There is no game with this code' }];
    },
    /** A friend knocks, and waits for the answer. `who` is what the server knows about them, for the host of a factory. */
    async knock(b, who) {
      const r = find(b.code);
      if (!r) return [404, { error: 'There is no game with this code' }];
      const offer = text(b.offer, LONGEST);
      if (!offer) return [400, { error: 'That could not be read' }];
      for (const [id, k] of r.knocks) if (now() - k.at > 180_000) r.knocks.delete(id);
      if (r.knocks.size >= KNOCKS) return [429, { error: 'Too many are knocking. Please try again in a minute' }];
      const id = key();
      r.knocks.set(id, { offer, who, answer: null, told: false, at: now(), bell: [] });
      wake(r.bell);
      return [200, { id }];
    },
    async answer(b) {
      const r = find(b.code);
      const k = r?.knocks.get(b.id);
      if (!k) return [404, { error: 'This game is over' }];
      await news(k.bell, () => r.gone || !!k.answer);
      if (r.gone) return [404, { error: 'This game is over' }];
      if (k.answer) r.knocks.delete(b.id);
      return [200, { answer: k.answer }];
    },
  };
}

/** Where computers learn their own address from outside, and, with a key from Cloudflare, a relay for networks that allow no direct way. Its passwords last for a few hours and are made anew. */
export function iceFrom(env, ask = fetch) {
  const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
  if (!env.TURN_KEY_ID || !env.TURN_KEY_TOKEN) return async () => STUN;
  let kept = null;
  return async () => {
    if (kept && kept.until > Date.now()) return kept.list;
    try {
      const r = await ask(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.TURN_KEY_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl: 86_400 }),
          signal: AbortSignal.timeout(6000),
        },
      );
      if (!r.ok) throw new Error(String(r.status));
      const list = [(await r.json()).iceServers].flat().filter((s) => s?.urls);
      if (!list.length) throw new Error('nothing');
      kept = { list, until: Date.now() + 6 * 3600_000 };
      return list;
    } catch (e) {
      console.error('relay:', e.message);
      return STUN;
    }
  };
}
