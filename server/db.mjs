/** The database: MySQL 8 through a small pool of connections. All times are UTC. */
import { setTimeout as wait } from 'node:timers/promises';
import mysql from 'mysql2/promise';
import { SCHEMA as STATS, stats } from './stats.mjs';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS players (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(80) NOT NULL,
    email VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
    phone VARCHAR(32) NOT NULL DEFAULT '',
    pay VARCHAR(8) NOT NULL,
    amount INT UNSIGNED NULL,
    currency CHAR(3) NOT NULL,
    news TINYINT UNSIGNED NOT NULL DEFAULT 0,
    downloads INT UNSIGNED NOT NULL DEFAULT 0,
    agreed_at DATETIME(3) NOT NULL,
    last_download_at DATETIME(3) NULL,
    UNIQUE KEY players_email (email)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS links (
    hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    player_id INT UNSIGNED NOT NULL,
    uses_left SMALLINT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    KEY links_player (player_id, created_at),
    KEY links_expires (expires_at),
    CONSTRAINT links_player_fk FOREIGN KEY (player_id) REFERENCES players (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS feedback (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    kind VARCHAR(16) NOT NULL,
    rating TINYINT UNSIGNED NULL,
    title VARCHAR(200) NOT NULL DEFAULT '',
    body MEDIUMTEXT NOT NULL,
    email VARCHAR(190) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '',
    version VARCHAR(80) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    KEY feedback_email (email)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  `CREATE TABLE IF NOT EXISTS downloads (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    player_id INT UNSIGNED NOT NULL,
    file VARCHAR(80) NOT NULL,
    version VARCHAR(40) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    KEY downloads_player (player_id),
    KEY downloads_created (created_at),
    CONSTRAINT downloads_player_fk FOREIGN KEY (player_id) REFERENCES players (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  // factories that friends have together. `data` is what `factories.mjs` knows about one: people, questions, who is in it. `save` is the newest version
  `CREATE TABLE IF NOT EXISTS factories (
    id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
    code VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    data JSON NOT NULL,
    save MEDIUMBLOB NOT NULL,
    used_at DATETIME(3) NOT NULL,
    UNIQUE KEY factories_code (code),
    KEY factories_used (used_at)
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  // who belongs to which, by the checksum of their secret
  `CREATE TABLE IF NOT EXISTS factory_people (
    hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    factory_id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (hash, factory_id),
    KEY factory_people_factory (factory_id),
    CONSTRAINT factory_people_fk FOREIGN KEY (factory_id) REFERENCES factories (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
  // older versions. The nightly backup leaves this table out, see Dockerfile
  `CREATE TABLE IF NOT EXISTS factory_saves (
    factory_id CHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    rev BIGINT UNSIGNED NOT NULL,
    at BIGINT UNSIGNED NOT NULL,
    by_hash VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    summary JSON NOT NULL,
    save MEDIUMBLOB NOT NULL,
    PRIMARY KEY (factory_id, rev),
    CONSTRAINT factory_saves_fk FOREIGN KEY (factory_id) REFERENCES factories (id) ON DELETE CASCADE
  ) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4`,
];
/** Columns that came later: table, column, what it is. They are added once, and what is stored stays. */
const LATER = [
  ['feedback', 'done', 'TINYINT UNSIGNED NOT NULL DEFAULT 0'],
  // what somebody has ticked in the short questions
  ['feedback', 'answers', 'JSON NULL'],
];
/** Waiting does not help against these. */
const HOPELESS = new Set(['ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR']);

/** The factories of friends, as `factories.mjs` wants to have them. The same in memory stands in `tests/factory-server.ts` of the game. */
function shared({ run, together }) {
  const join = (q, id, hash) => q('INSERT INTO factory_people (hash, factory_id) VALUES (?, ?)', [hash, id]);
  return {
    size: async () => (await run('SELECT COUNT(*) AS n FROM factories'))[0].n,
    taken: async (code) => (await run('SELECT 1 FROM factories WHERE code = ?', [code])).length > 0,
    of: async (hash) =>
      (
        await run('SELECT f.data FROM factory_people p JOIN factories f ON f.id = p.factory_id WHERE p.hash = ?', [
          hash,
        ])
      ).map((r) => r.data),
    count: async (hash) => (await run('SELECT COUNT(*) AS n FROM factory_people WHERE hash = ?', [hash]))[0].n,
    create: (f, save) =>
      together(async (q) => {
        await q('INSERT INTO factories (id, code, data, save, used_at) VALUES (?, ?, ?, ?, ?)', [
          f.id,
          f.code,
          JSON.stringify(f),
          save,
          new Date(f.used),
        ]);
        for (const m of f.members) await join(q, f.id, m.hash);
        return true;
      }).catch((e) => {
        if (e.code === 'ER_DUP_ENTRY') return false;
        throw e;
      }),
    change: (code, work) =>
      together(async (q) => {
        // locked until everything is written: of two who come in the same moment, one waits here
        const [row] = await q('SELECT id, data FROM factories WHERE code = ? FOR UPDATE', [code]);
        if (!row) return work(null, null);
        const { id, data: f } = row;
        const was = JSON.stringify(f);
        const people = f.members.map((m) => m.hash);
        const put = (sql, v, rest = []) =>
          q(`REPLACE INTO factory_saves (factory_id, rev, at, by_hash, summary, save) ${sql}`, [
            id,
            v.rev,
            v.at,
            v.by,
            JSON.stringify(v.sum),
            ...rest,
          ]);
        const answer = await work(f, {
          read: async () => (await q('SELECT save FROM factories WHERE id = ?', [id]))[0].save,
          write: (save) => q('UPDATE factories SET save = ? WHERE id = ?', [save, id]),
          archive: async (v) =>
            put('VALUES (?, ?, ?, ?, ?, ?)', v, [(await q('SELECT save FROM factories WHERE id = ?', [id]))[0].save]),
          add: (v, save) => put('VALUES (?, ?, ?, ?, ?, ?)', v, [save]),
          list: () =>
            q('SELECT rev, at, by_hash AS `by`, summary AS `sum` FROM factory_saves WHERE factory_id = ?', [id]),
          get: async (rev) =>
            (await q('SELECT save FROM factory_saves WHERE factory_id = ? AND rev = ?', [id, rev]))[0].save,
          drop: (revs) =>
            q(`DELETE FROM factory_saves WHERE factory_id = ? AND rev IN (${revs.map(() => '?')})`, [id, ...revs]),
          unname: (hash) => q("UPDATE factory_saves SET by_hash = '' WHERE factory_id = ? AND by_hash = ?", [id, hash]),
        });
        if (f.gone) await q('DELETE FROM factories WHERE id = ?', [id]);
        else if (JSON.stringify(f) !== was) {
          await q('UPDATE factories SET code = ?, data = ?, used_at = ? WHERE id = ?', [
            f.code,
            JSON.stringify(f),
            new Date(f.used),
            id,
          ]);
          const now = f.members.map((m) => m.hash);
          for (const h of now) if (!people.includes(h)) await join(q, id, h);
          for (const h of people)
            if (!now.includes(h)) await q('DELETE FROM factory_people WHERE hash = ? AND factory_id = ?', [h, id]);
        }
        return answer;
      }),
    /** Factories that nobody has opened since. */
    sweep: (before) => run('DELETE FROM factories WHERE used_at < ?', [before]),
  };
}

export async function connect(env) {
  const pool = mysql.createPool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT) || 3306,
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    // encrypted with the certificate that MySQL makes for itself. Nobody has signed it, so it cannot be verified: both ends are in a network of their own
    ssl: { rejectUnauthorized: false },
    charset: 'utf8mb4',
    timezone: 'Z',
    connectionLimit: 10,
    connectTimeout: 10_000,
    enableKeepAlive: true,
  });
  for (let i = 1; ; i++) {
    try {
      for (const sql of [...SCHEMA, ...STATS]) await pool.query(sql);
      for (const [table, column, type] of LATER) {
        const [[{ n }]] = await pool.query(
          'SELECT COUNT(*) AS n FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
          [table, column],
        );
        if (!n) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      }
      break;
    } catch (e) {
      if (i >= 30 || HOPELESS.has(e.code)) {
        await pool.end().catch(() => {});
        throw new Error(`MySQL at ${env.DB_HOST}: ${e.code ?? e.message}`, { cause: e });
      }
      console.log(`waiting for MySQL at ${env.DB_HOST}: ${e.code ?? e.message}`);
      await wait(2000);
    }
  }
  const run = async (sql, values = []) => (await pool.execute(sql, values))[0];
  /** Everything or nothing. When two of them get in each other's way, MySQL sends one back to try again. */
  const together = async (work, tries = 5) => {
    const c = await pool.getConnection();
    try {
      await c.beginTransaction();
      const r = await work(async (sql, values = []) => (await c.execute(sql, values))[0]);
      await c.commit();
      return r;
    } catch (e) {
      await c.rollback().catch(() => {});
      if (e.code !== 'ER_LOCK_DEADLOCK' || tries <= 1) throw e;
    } finally {
      c.release();
    }
    return together(work, tries - 1);
  };

  const addLink = (q, player, link) =>
    q('INSERT INTO links (hash, player_id, uses_left, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
      link.hash,
      player,
      link.uses,
      link.created,
      link.expires,
    ]);

  return {
    ...stats({ run, together }),
    factories: shared({ run, together }),
    alive: () => run('SELECT 1'),
    close: () => pool.end(),

    /** Adds a player, or finds the one with this address, whose first entry stays. Then stores a link, unless there were enough since `since`. Returns the player, or null for no more links. */
    signUp: (e, link, most, since) =>
      together(async (q) => {
        await q(
          `INSERT INTO players (name, email, phone, pay, amount, currency, news, agreed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id`,
          [e.name, e.email, e.phone, e.pay, e.amount, e.currency, e.news, link.created],
        );
        // locked, so that two requests at the same moment cannot both take the last link of the day
        const [player] = await q('SELECT id, name, email FROM players WHERE email = ? FOR UPDATE', [e.email]);
        const [{ n }] = await q('SELECT COUNT(*) AS n FROM links WHERE player_id = ? AND created_at > ?', [
          player.id,
          since,
        ]);
        if (n >= most) return null;
        await addLink(q, player.id, link);
        return player;
      }),
    /** One more link for somebody who is there already. */
    newLink: (id, link) =>
      together(async (q) => {
        const [player] = await q('SELECT id, name, email FROM players WHERE id = ? FOR UPDATE', [id]);
        if (player) await addLink(q, player.id, link);
        return player ?? null;
      }),
    link: async (hash) =>
      (
        await run(
          `SELECT l.player_id AS player, l.uses_left AS uses, l.expires_at AS expires, p.name
           FROM links l JOIN players p ON p.id = l.player_id
           WHERE l.hash = ? AND l.expires_at > ? AND l.uses_left > 0`,
          [hash, new Date()],
        )
      )[0] ?? null,
    /** Takes one download from a link. False if there was none left. */
    download: (hash, player, file, version) =>
      together(async (q) => {
        const { affectedRows } = await q(
          'UPDATE links SET uses_left = uses_left - 1 WHERE hash = ? AND uses_left > 0',
          [hash],
        );
        if (!affectedRows) return false;
        const now = new Date();
        await q('UPDATE players SET downloads = downloads + 1, last_download_at = ? WHERE id = ?', [now, player]);
        await q('INSERT INTO downloads (player_id, file, version, created_at) VALUES (?, ?, ?, ?)', [
          player,
          file,
          version,
          now,
        ]);
        return true;
      }),
    players: () =>
      run(
        `SELECT id, name, email, phone, pay, amount, currency, news, agreed_at AS agreed, downloads, last_download_at AS last
         FROM players ORDER BY id DESC`,
      ),
    /** Everything about one player: the entry, the links, and what they have written with the same address. */
    forget: (id) =>
      together(async (q) => {
        const [p] = await q('SELECT email FROM players WHERE id = ?', [id]);
        if (!p) return 0;
        await q('DELETE FROM feedback WHERE email = ?', [p.email]);
        return (await q('DELETE FROM players WHERE id = ?', [id])).affectedRows;
      }),

    addFeedback: (f) =>
      run(
        'INSERT INTO feedback (kind, rating, title, body, email, version, created_at, answers) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          f.kind,
          f.rating,
          f.title,
          f.text,
          f.email,
          f.version,
          new Date(),
          f.answers ? JSON.stringify(f.answers) : null,
        ],
      ),
    feedback: () =>
      run(
        'SELECT id, created_at AS at, kind, rating, title, body AS text, email, version, done, answers FROM feedback ORDER BY id DESC',
      ),
    removeFeedback: async (id) => (await run('DELETE FROM feedback WHERE id = ?', [id])).affectedRows,

    markFeedback: async (id, done) =>
      (await run('UPDATE feedback SET done = ? WHERE id = ?', [done ? 1 : 0, id])).affectedRows,

    /** What happened since `since`, for the first page of the admin panel. */
    overview: async (since) => {
      const [signups, downloads, latest, [{ links }], [{ bytes }]] = await Promise.all([
        run('SELECT agreed_at AS at FROM players WHERE agreed_at > ? ORDER BY agreed_at', [since]),
        run('SELECT created_at AS at FROM downloads WHERE created_at > ? ORDER BY created_at', [since]),
        run(
          `SELECT d.created_at AS at, d.file, d.version, p.id, p.name
           FROM downloads d JOIN players p ON p.id = d.player_id ORDER BY d.id DESC LIMIT 30`,
        ),
        run('SELECT COUNT(*) AS links FROM links WHERE expires_at > ? AND uses_left > 0', [new Date()]),
        run(
          'SELECT CAST(COALESCE(SUM(data_length + index_length), 0) AS UNSIGNED) AS bytes FROM information_schema.tables WHERE table_schema = DATABASE()',
        ),
      ]);
      return { signups: signups.map((r) => r.at), downloads: downloads.map((r) => r.at), latest, links, bytes };
    },

    /** Links that nobody can use any more. */
    sweep: (before) => run('DELETE FROM links WHERE expires_at < ?', [before]),
  };
}
