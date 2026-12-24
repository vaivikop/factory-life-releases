/** Introduces friends who want to play together: the host gets a code, a friend knocks with it, and both exchange one short description of how to reach each other. After that they talk directly, and nothing of the game comes by here. Everything is in memory and forgotten with the room. */
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const WORDS =
  'AMBER ANVIL ASPEN BADGER BARREL BEACON BIRCH BOLT BRASS BRIDGE CEDAR CHISEL COBALT COMET COPPER CRANE DELTA EAGLE EMBER FALCON FORGE GARNET GIRDER HAMMER HARBOR HERON INDIGO IRON IVORY JASPER KESTREL LANTERN LATHE LUMEN MAGNET MAPLE MARBLE METEOR NEEDLE NICKEL ORBIT OTTER PEBBLE PISTON PLANET QUARRY RAVEN RIVET ROCKET SADDLE SILVER SPARK SPRING STEEL SUMMIT TIGER TIMBER TORCH TURBINE VELVET WALNUT WILLOW WINCH ZENITH'.split(
    ' ',
  );
/** A room without its host for so long is gone. */
const EMPTY = 45_000;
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

/** `ice` gives the servers that help two computers to find each other. */
export function rooms(ice, now = Date.now) {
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
    for (const k of r.knocks.values()) wake(k.bell);
  };
  const find = (code) => {
    sweep();
    return all.get(String(code ?? '').toUpperCase());
  };
  return {
    size: () => (sweep(), all.size),
    /** The host opens a room. */
    async open() {
      sweep();
      if (all.size >= ROOMS) return [503, { error: 'Too many games at once. Please try again later' }];
      let code;
      do code = `${WORDS[randomInt(WORDS.length)]}-${String(randomInt(10_000)).padStart(4, '0')}`;
      while (all.has(code));
      const r = { key: key(), seen: now(), knocks: new Map(), bell: [], gone: false };
      all.set(code, r);
      return [200, { code, key: r.key, ice: await ice() }];
    },
    /** The host waits for somebody to knock, and brings answers for those who did. */
    async host(b) {
      const r = find(b.code);
      if (!r || !same(b.key, r.key)) return [404, { error: 'This game is over' }];
      r.seen = now();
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
      const fresh = () => [...r.knocks].filter(([, k]) => !k.told);
      if (b.wait !== false) await news(r.bell, () => r.gone || fresh().length > 0);
      if (r.gone) return [404, { error: 'This game is over' }];
      r.seen = now();
      const l = fresh();
      for (const [, k] of l) k.told = true;
      return [200, { knocks: l.map(([id, k]) => ({ id, offer: k.offer })) }];
    },
    /** What a friend needs before knocking. */
    async look(b) {
      return find(b.code) ? [200, { ice: await ice() }] : [404, { error: 'There is no game with this code' }];
    },
    /** A friend knocks, and waits for the answer. */
    async knock(b) {
      const r = find(b.code);
      if (!r) return [404, { error: 'There is no game with this code' }];
      const offer = text(b.offer, LONGEST);
      if (!offer) return [400, { error: 'That could not be read' }];
      for (const [id, k] of r.knocks) if (now() - k.at > 180_000) r.knocks.delete(id);
      if (r.knocks.size >= KNOCKS) return [429, { error: 'Too many are knocking. Please try again in a minute' }];
      const id = key();
      r.knocks.set(id, { offer, answer: null, told: false, at: now(), bell: [] });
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
