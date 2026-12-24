/** How the game is played: numbers from players who have said yes, and how often the website is opened. No names, no internet addresses. A player is a random number that the game has made up for itself, and can be deleted from inside the game. */
import { createHash } from 'node:crypto';

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS installs (
    id CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    first_at DATETIME(3) NOT NULL,
    last_at DATETIME(3) NOT NULL,
    version VARCHAR(20) NOT NULL,
    windows VARCHAR(60) NOT NULL DEFAULT '',
    graphics VARCHAR(80) NOT NULL DEFAULT '',
    memory SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    screen VARCHAR(12) NOT NULL DEFAULT '',
    minutes INT UNSIGNED NOT NULL DEFAULT 0,
    level TINYINT UNSIGNED NOT NULL DEFAULT 1,
    orders INT UNSIGNED NOT NULL DEFAULT 0,
    guide TINYINT UNSIGNED NOT NULL DEFAULT 0,
    KEY installs_first (first_at),
    KEY installs_last (last_at)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    install_id CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    began_at DATETIME(3) NOT NULL,
    last_at DATETIME(3) NOT NULL,
    minutes SMALLINT UNSIGNED NOT NULL,
    version VARCHAR(20) NOT NULL,
    mode VARCHAR(12) NOT NULL DEFAULT '',
    preset VARCHAR(12) NOT NULL DEFAULT '',
    fps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    low SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    loading SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    level TINYINT UNSIGNED NOT NULL DEFAULT 1,
    money BIGINT NOT NULL DEFAULT 0,
    friends TINYINT UNSIGNED NOT NULL DEFAULT 0,
    together SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    KEY sessions_install (install_id, began_at),
    KEY sessions_began (began_at),
    KEY sessions_last (last_at),
    CONSTRAINT sessions_install_fk FOREIGN KEY (install_id) REFERENCES installs (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS uses (
    session_id CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    what VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    n INT UNSIGNED NOT NULL,
    PRIMARY KEY (session_id, what),
    KEY uses_what (what),
    CONSTRAINT uses_session_fk FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS levels (
    install_id CHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    level TINYINT UNSIGNED NOT NULL,
    minutes INT UNSIGNED NOT NULL,
    PRIMARY KEY (install_id, level),
    CONSTRAINT levels_install_fk FOREIGN KEY (install_id) REFERENCES installs (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS errors (
    hash CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    text VARCHAR(400) NOT NULL,
    version VARCHAR(20) NOT NULL,
    first_at DATETIME(3) NOT NULL,
    last_at DATETIME(3) NOT NULL
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS hits (
    day DATE NOT NULL,
    what VARCHAR(12) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    source VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    n INT UNSIGNED NOT NULL,
    PRIMARY KEY (day, what, source)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
];

const ID = /^[\w-]{22}$/;
const MODES = ['career', 'sandbox', 'challenge', 'friends'];
const PRESETS = ['low', 'medium', 'high', 'ultra', 'custom'];
const WHAT = /^[A-Za-z]{2,24}(?::[a-z0-9-]{1,14})?$/;
const words = (v, most) =>
  typeof v === 'string'
    ? v
        .replace(/[\p{Cc}\s]+/gu, ' ')
        .trim()
        .slice(0, most)
    : '';
const int = (v, most) => (Number.isFinite(v) && v > 0 ? Math.min(most, Math.round(v)) : 0);
const list = (v, most) => (Array.isArray(v) ? v.slice(0, most) : []);

/** Checks what a game has sent. Everything unknown is left out. Returns null if it is no report at all. */
export function report(b) {
  if (typeof b !== 'object' || b === null || !ID.test(b.id) || !ID.test(b.session)) return null;
  const version = words(b.version, 20);
  if (!/^\d+\.\d+\.\d+/.test(version)) return null;
  const pc = typeof b.pc === 'object' && b.pc !== null ? b.pc : {};
  const did = typeof b.did === 'object' && b.did !== null && !Array.isArray(b.did) ? b.did : {};
  return {
    id: b.id,
    session: b.session,
    version,
    windows: words(pc.windows, 60),
    graphics: words(pc.graphics, 80),
    memory: int(pc.memory, 2048),
    screen: /^\d{3,5}x\d{3,5}$/.test(pc.screen) ? pc.screen : '',
    minutes: int(b.minutes, 6000),
    total: int(b.total, 4_000_000),
    mode: MODES.includes(b.mode) ? b.mode : '',
    preset: PRESETS.includes(b.preset) ? b.preset : '',
    fps: int(b.fps, 1000),
    low: int(b.low, 1000),
    loading: int(b.loading, 3600),
    level: Math.max(1, int(b.level, 30)),
    orders: int(b.orders, 10_000_000),
    money: Number.isFinite(b.money) ? Math.max(-1e15, Math.min(1e15, Math.round(b.money))) : 0,
    friends: int(b.friends, 3),
    together: int(b.together, 6000),
    guide: int(b.guide, 200),
    levels: list(b.levels, 30)
      .filter((l) => Array.isArray(l) && Number.isInteger(l[0]) && l[0] > 1 && l[0] <= 30)
      .map(([level, minutes]) => [level, int(minutes, 4_000_000)]),
    did: Object.entries(did)
      .filter(([k, n]) => WHAT.test(k) && int(n, 1) > 0)
      .slice(0, 120)
      .map(([k, n]) => [k, int(n, 4_000_000)]),
    wrong: list(b.wrong, 8)
      .map((w) => [words(w?.text, 400), Math.max(1, int(w?.n, 100_000))])
      .filter(([t]) => t.length > 3),
  };
}
const HITS = ['home', 'form', 'sent'];
/** One visit of the website: which step, and from which other website somebody has come. */
export function visit(b) {
  if (typeof b !== 'object' || b === null || !HITS.includes(b.what)) return null;
  const source = words(b.source, 80).toLowerCase();
  return { what: b.what, source: /^[a-z0-9.-]{3,80}$/.test(source) ? source : '' };
}
const print = (t) => createHash('sha256').update(t).digest('hex').slice(0, 16);

export const stats = ({ run, together }) => ({
  /** A report holds everything since the game was started, so a later one takes the place of the one before. */
  addReport: (r) =>
    together(async (q) => {
      const now = new Date();
      await q(
        `INSERT INTO installs (id, first_at, last_at, version, windows, graphics, memory, screen, minutes, level, orders, guide)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) AS n
         ON DUPLICATE KEY UPDATE last_at = n.last_at, version = n.version, windows = n.windows, graphics = n.graphics,
           memory = n.memory, screen = n.screen, minutes = GREATEST(installs.minutes, n.minutes),
           level = GREATEST(installs.level, n.level), orders = GREATEST(installs.orders, n.orders), guide = GREATEST(installs.guide, n.guide)`,
        [r.id, now, now, r.version, r.windows, r.graphics, r.memory, r.screen, r.total, r.level, r.orders, r.guide],
      );
      // a session belongs to the one who has begun it
      const [old] = await q('SELECT install_id AS id FROM sessions WHERE id = ? FOR UPDATE', [r.session]);
      if (old && old.id !== r.id) return false;
      await q(
        `INSERT INTO sessions (id, install_id, began_at, last_at, minutes, version, mode, preset, fps, low, loading, level, money, friends, together)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) AS n
         ON DUPLICATE KEY UPDATE last_at = n.last_at, minutes = n.minutes, mode = n.mode, preset = n.preset, fps = n.fps, low = n.low,
           loading = n.loading, level = n.level, money = n.money, friends = n.friends, together = n.together`,
        [
          r.session,
          r.id,
          new Date(now - r.minutes * 60_000),
          now,
          r.minutes,
          r.version,
          r.mode,
          r.preset,
          r.fps,
          r.low,
          r.loading,
          r.level,
          r.money,
          r.friends,
          r.together,
        ],
      );
      const uses = [...r.did, ...r.wrong.map(([t, n]) => [`error:${print(t).slice(0, 14)}`, n])];
      if (uses.length) {
        await q(
          `INSERT INTO uses (session_id, what, n) VALUES ${uses.map(() => '(?, ?, ?)').join(', ')} AS n ON DUPLICATE KEY UPDATE n = n.n`,
          uses.flatMap(([k, n]) => [r.session, k, n]),
        );
      }
      if (r.levels.length) {
        await q(
          `INSERT IGNORE INTO levels (install_id, level, minutes) VALUES ${r.levels.map(() => '(?, ?, ?)').join(', ')}`,
          r.levels.flatMap(([l, m]) => [r.id, l, m]),
        );
      }
      for (const [t] of r.wrong) {
        await q(
          `INSERT INTO errors (hash, text, version, first_at, last_at) VALUES (?, ?, ?, ?, ?) AS n
           ON DUPLICATE KEY UPDATE version = n.version, last_at = n.last_at`,
          [print(t).slice(0, 14), t, r.version, now, now],
        );
      }
      return true;
    }),
  forgetReports: async (id) => (await run('DELETE FROM installs WHERE id = ?', [id])).affectedRows,
  addVisit: (v) =>
    run('INSERT INTO hits (day, what, source, n) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE n = n + 1', [
      new Date().toISOString().slice(0, 10),
      v.what,
      v.source,
    ]),
  sweepReports: async (before) => {
    await run('DELETE FROM sessions WHERE last_at < ?', [before]);
    await run('DELETE FROM installs WHERE last_at < ?', [before]);
  },

  /** Everything the panel shows about the game since `since`. */
  statistics: async (since) => {
    const now = Date.now();
    const DAY = 86_400_000;
    const back = (from, to) =>
      run(
        `SELECT COUNT(*) AS n, COALESCE(SUM(EXISTS (SELECT 1 FROM sessions s WHERE s.install_id = i.id
           AND s.began_at >= i.first_at + INTERVAL ${from} HOUR ${to ? `AND s.began_at < i.first_at + INTERVAL ${to} HOUR` : ''})), 0) AS came
         FROM installs i WHERE i.first_at > ? AND i.first_at < ?`,
        [since, new Date(now - (to ?? from) * 3600_000)],
      );
    const [
      [all],
      [playing],
      fresh,
      active,
      [play],
      lengths,
      levels,
      [starts],
      guide,
      uses,
      versions,
      graphics,
      presets,
      windows,
      modes,
      [d1],
      [d7],
      errors,
      hits,
      sources,
    ] = await Promise.all([
      run('SELECT COUNT(*) AS n, COALESCE(SUM(minutes), 0) AS minutes FROM installs'),
      run('SELECT COUNT(*) AS n, COALESCE(SUM(friends > 0), 0) AS together FROM sessions WHERE last_at > ?', [
        new Date(now - 6 * 60_000),
      ]),
      run('SELECT DATE(first_at) AS day, COUNT(*) AS n FROM installs WHERE first_at > ? GROUP BY day', [since]),
      run(
        'SELECT DATE(last_at) AS day, COUNT(DISTINCT install_id) AS n, SUM(minutes) AS minutes FROM sessions WHERE last_at > ? GROUP BY day',
        [since],
      ),
      run(
        `SELECT COUNT(*) AS sessions, COUNT(DISTINCT install_id) AS players, COALESCE(SUM(minutes), 0) AS minutes,
           COALESCE(SUM(friends > 0), 0) AS shared, COALESCE(SUM(together), 0) AS together,
           COUNT(DISTINCT IF(friends > 0, install_id, NULL)) AS friends
         FROM sessions WHERE last_at > ?`,
        [since],
      ),
      run('SELECT minutes FROM sessions WHERE last_at > ? AND minutes > 0 ORDER BY last_at DESC LIMIT 5000', [since]),
      run(
        `SELECT l.level, COUNT(*) AS n, AVG(l.minutes) AS minutes FROM levels l JOIN installs i ON i.id = l.install_id
         WHERE i.last_at > ? GROUP BY l.level ORDER BY l.level`,
        [since],
      ),
      run('SELECT COUNT(*) AS n FROM installs WHERE last_at > ?', [since]),
      run(
        'SELECT guide AS step, COUNT(*) AS n FROM installs WHERE first_at > ? AND orders = 0 GROUP BY guide ORDER BY guide',
        [since],
      ),
      run(
        `SELECT u.what, COUNT(DISTINCT s.install_id) AS players, SUM(u.n) AS n FROM uses u JOIN sessions s ON s.id = u.session_id
         WHERE s.last_at > ? AND u.what NOT LIKE 'error:%' GROUP BY u.what ORDER BY players DESC, n DESC LIMIT 200`,
        [since],
      ),
      run(
        'SELECT version AS name, COUNT(*) AS n FROM installs WHERE last_at > ? GROUP BY version ORDER BY n DESC LIMIT 12',
        [since],
      ),
      run(
        `SELECT i.graphics AS name, COUNT(DISTINCT i.id) AS n, AVG(NULLIF(s.fps, 0)) AS fps, AVG(NULLIF(s.low, 0)) AS low
         FROM installs i JOIN sessions s ON s.install_id = i.id WHERE s.last_at > ? AND i.graphics <> '' GROUP BY i.graphics ORDER BY n DESC LIMIT 20`,
        [since],
      ),
      run(
        `SELECT preset AS name, COUNT(DISTINCT install_id) AS n, AVG(NULLIF(fps, 0)) AS fps, AVG(NULLIF(low, 0)) AS low, AVG(NULLIF(loading, 0)) AS loading
         FROM sessions WHERE last_at > ? AND preset <> '' GROUP BY preset`,
        [since],
      ),
      run(
        "SELECT windows AS name, COUNT(*) AS n FROM installs WHERE last_at > ? AND windows <> '' GROUP BY windows ORDER BY n DESC LIMIT 12",
        [since],
      ),
      run(
        "SELECT mode AS name, COUNT(*) AS n, SUM(minutes) AS minutes FROM sessions WHERE last_at > ? AND mode <> '' GROUP BY mode ORDER BY n DESC",
        [since],
      ),
      back(20, 48),
      back(168, null),
      run(
        `SELECT e.hash, e.text, e.version, e.last_at AS last, COUNT(DISTINCT s.install_id) AS players, COALESCE(SUM(u.n), 0) AS n
         FROM errors e LEFT JOIN uses u ON u.what = CONCAT('error:', e.hash) LEFT JOIN sessions s ON s.id = u.session_id
         WHERE e.last_at > ? GROUP BY e.hash ORDER BY players DESC, n DESC LIMIT 40`,
        [since],
      ),
      run('SELECT day, what, SUM(n) AS n FROM hits WHERE day >= ? GROUP BY day, what ORDER BY day', [
        since.toISOString().slice(0, 10),
      ]),
      run(
        "SELECT source AS name, SUM(n) AS n FROM hits WHERE day >= ? AND what = 'home' GROUP BY source ORDER BY n DESC LIMIT 15",
        [since.toISOString().slice(0, 10)],
      ),
    ]);
    const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d));
    const num = (l) =>
      l.map((r) =>
        Object.fromEntries(
          Object.entries(r).map(([k, v]) => [
            k,
            k === 'day'
              ? day(v)
              : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && k !== 'name' && k !== 'version'
                ? Number(v)
                : v,
          ]),
        ),
      );
    const l = lengths.map((r) => r.minutes).sort((a, b) => a - b);
    return {
      since,
      days: Math.round((now - since) / DAY),
      all: num([all])[0],
      playing: num([playing])[0],
      play: { ...num([play])[0], middle: l.length ? l[Math.floor(l.length / 2)] : 0 },
      starts: starts.n,
      keep: { day: num([d1])[0], week: num([d7])[0] },
      fresh: num(fresh),
      active: num(active),
      levels: num(levels),
      guide: num(guide),
      uses: num(uses),
      versions: num(versions),
      graphics: num(graphics),
      presets: num(presets),
      windows: num(windows),
      modes: num(modes),
      errors: num(errors),
      hits: num(hits),
      sources: num(sources),
    };
  },
});
