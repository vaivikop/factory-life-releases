/** The files of the game on this server. It fetches the newest ones by itself, checks them, and gives them out, so that players download from here. */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** The two files somebody can choose. */
export const FILES = ['FACTORY-LIFE-Setup.exe', 'FACTORY-LIFE-Portable.exe'];
/** Nothing of the game is larger than this. */
const MOST = 1024 ** 3;

/** The part of a file that a browser asks for when it goes on with a download: first and last byte, `null` for all of it, `false` if there is no such part. */
export function part(range, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from <= to && from < size ? [from, to] : false;
}

export async function shelf(dir, source) {
  await mkdir(dir, { recursive: true });
  const note = join(dir, 'files.json');
  const state = { version: null, checked: null, error: null, files: {} };
  try {
    const old = JSON.parse(await readFile(note, 'utf8'));
    for (const name of FILES) {
      const f = old.files?.[name];
      const there = f && (await stat(join(dir, name)).catch(() => null));
      if (there?.size === f?.size && f) state.files[name] = f;
    }
    if (Object.keys(state.files).length) state.version = old.version ?? null;
  } catch {
    // the first start
  }
  const get = async (name) => {
    const r = await fetch(source + name, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000) });
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r;
  };
  async function look() {
    const sums = Object.fromEntries(
      (await (await get('SHA256SUMS.txt')).text())
        .split('\n')
        .map((l) => /^([0-9a-f]{64}) [ *](\S+)\s*$/.exec(l))
        .filter(Boolean)
        .map((m) => [m[2], m[1]]),
    );
    const version = /^version: (\S+)$/m.exec(await (await get('latest.yml')).text())?.[1] ?? null;
    const files = {};
    for (const name of FILES) {
      const sha = sums[name];
      if (!sha) throw new Error(`${name} has no checksum`);
      if (state.files[name]?.sha === sha) {
        files[name] = state.files[name];
        continue;
      }
      const next = join(dir, `${name}.part`);
      const h = createHash('sha256');
      let size = 0;
      const count = new Transform({
        transform(chunk, _, done) {
          size += chunk.length;
          h.update(chunk);
          done(size > MOST ? new Error(`${name} is too large`) : null, chunk);
        },
      });
      try {
        await pipeline(Readable.fromWeb((await get(name)).body), count, createWriteStream(next));
        // half a file, or one that somebody has changed, never gets on the shelf
        if (h.digest('hex') !== sha) throw new Error(`${name} does not have the right checksum`);
        await rename(next, join(dir, name));
      } finally {
        await rm(next, { force: true });
      }
      files[name] = state.files[name] = { sha, size };
    }
    Object.assign(state, { version, files });
    await writeFile(note, JSON.stringify({ version, files }));
  }
  let busy = null;
  return {
    state,
    /** Looks for a newer version. Two at the same time are one. */
    refresh: () =>
      (busy ??= look()
        .then(
          () => (state.error = null),
          (e) => (state.error = e.message),
        )
        .finally(() => {
          state.checked = new Date();
          busy = null;
        })),
    busy: () => !!busy,
    has: (name) => Object.hasOwn(state.files, name),
    /** Sends a file, or the rest of one after a break. */
    async send(req, res, name, head) {
      const { sha, size } = state.files[name];
      const tag = `"${sha.slice(0, 32)}"`;
      const range = req.headers['if-range'] && req.headers['if-range'] !== tag ? null : part(req.headers.range, size);
      const h = {
        ...head,
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Accept-Ranges': 'bytes',
        ETag: tag,
      };
      if (range === false) {
        res.writeHead(416, { ...h, 'Content-Range': `bytes */${size}` });
        return res.end();
      }
      const [from, to] = range ?? [0, size - 1];
      res.writeHead(range ? 206 : 200, {
        ...h,
        'Content-Length': to - from + 1,
        ...(range ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}),
      });
      if (req.method === 'HEAD') return res.end();
      // whoever closes the browser ends it, and that is nothing to write into the log
      await pipeline(createReadStream(join(dir, name), { start: from, end: to }), res).catch(() => {});
    },
  };
}
