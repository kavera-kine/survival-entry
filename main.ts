// Emberfall hand-in entry (Node 22, standard library only). Before the dossier is written, main.ts
// checks the tree a judge will read: game/index.html at the root and under 1 MiB, no more than 993
// entries under game/, and 3 or 4 PNG/JPEG screenshots, each under 256 KiB and no larger than
// 1280x720. It then copies game/ and screenshots/ beside this file to /output and writes
// /output/dossier.json with the vendored make.fun library. A failed check prints every problem and
// exits non-zero, without writing a dossier.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
// The authored hand-in gate: refuse a tree the scorer would reject before a dossier exists, so an
// invalid entry never looks half-accepted. The summary is printed for every run, valid or not.
const handIn = validateHandIn(out, caps);
if (!handIn.ok) {
  console.error(['hand-in: refusing this entry (no dossier.json written):', ...handIn.problems.map((p) => `  ${p}`)].join('\n'));
  process.exit(1);
}
console.error(handIn.summary);

try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, caps),
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one, each path with the cap it is over, and exit 1. The
  // grader keeps a run's output from you, so a local run (above) is where you read this before you submit.
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- hand-in checks ----

/** A failed hand-in check leaves `ok` false; `summary` is one line for every run (files, bytes, screenshots). */
type HandIn = { ok: boolean; problems: string[]; summary: string };

/** Width and height from a PNG's IHDR or a JPEG's start-of-frame, or null when neither can be read. */
function imageSize(bytes: Buffer): { width: number; height: number } | null {
  const isPng = bytes.length >= 24 && bytes[0] === 0x89 && bytes.toString('latin1', 1, 4) === 'PNG';
  if (isPng) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 <= bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      const marker = bytes[i + 1]!;
      // SOF0..SOF15 carry the frame size; DHT, JPG and DAC share the range but are not frames.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
      }
      const length = bytes.readUInt16BE(i + 2);
      if (length < 2) return null;
      i += 2 + length;
    }
  }
  return null;
}

/** Every entry under `dir` (files and directories, as the scorer counts them) and the files' total bytes. */
function treeTotals(dir: string): { entries: number; bytes: number } {
  let entries = 0;
  let bytes = 0;
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop()!;
    for (const e of readdirSync(rel === '' ? dir : join(dir, rel), { withFileTypes: true })) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      entries += 1;
      if (e.isDirectory()) stack.push(path);
      else if (e.isFile()) bytes += statSync(join(dir, path)).size;
    }
  }
  return { entries, bytes };
}

/** Check the copied /output tree: the page, the game/ cap, and 3-4 screenshots at 1280x720 or smaller. */
function validateHandIn(dir: string, caps: DossierCaps): HandIn {
  const problems: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');

  const index = join(dir, 'game', 'index.html');
  if (!existsSync(index) || !statSync(index).isFile()) {
    problems.push(`game/index.html is missing (a browser opens it at game/'s root)`);
  } else {
    const bytes = statSync(index).size;
    if (bytes > INDEX_HTML_MAX_BYTES) problems.push(`game/index.html is ${n(bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  const { entries, bytes } = treeTotals(join(dir, 'game'));
  const maxFiles = caps.game_max_files ?? 993;
  if (entries > maxFiles) problems.push(`game/ has ${n(entries)} files (max ${n(maxFiles)})`);

  const shotsDir = join(dir, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name).sort()
    : [];
  const maxShots = Math.min(caps.screenshots?.max ?? 4, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (shots.length < 3 || shots.length > maxShots) {
    problems.push(`screenshots/ has ${n(shots.length)} files (need 3 or ${n(maxShots)})`);
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    const size = statSync(path).size;
    if (size > maxShotBytes) problems.push(`screenshots/${name} is ${n(size)} bytes (max ${n(maxShotBytes)})`);
    const dim = imageSize(readFileSync(path));
    if (!dim) {
      problems.push(`screenshots/${name} is neither a readable PNG nor JPEG`);
    } else {
      const longSide = Math.max(dim.width, dim.height);
      const shortSide = Math.min(dim.width, dim.height);
      if (longSide > 1280 || shortSide > 720) {
        problems.push(`screenshots/${name} is ${dim.width}x${dim.height} (max 1280x720)`);
      }
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    summary: `hand-in: ${n(entries)} files, ${n(bytes)} bytes, ${n(shots.length)} screenshots`,
  };
}

// ---- dossier refusals: this block is the same in every make.fun game and app kit's main.ts ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier itself stops at the
 * first: a cap (`dossier cap:`) with the path over it and what was measured, a count or bytes, or another rule a file
 * breaks (`dossier:`). `root` is the directory the kit hands in, game or app. It reads only directory listings and
 * each screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined => (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listing = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // The tree, walked as buildDossier walks it: every file, directory and link is an entry, and the files' sizes are summed.
  const treeDir = join(dir, root);
  const maxEntries = cap('max_files') ?? Infinity;
  const maxTreeBytes = cap('max_bytes') ?? Infinity;
  const maxPathBytes = cap('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) found.push(`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`);
  else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // The entries in each directory at the tree's root, at any depth: where a count over the cap comes from.
    const under = new Map<string, number>();
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listing(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
        entries++;
        const top = path.split('/')[0]!;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
        if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
      }
    }
    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);
    if (entries > maxEntries) {
      const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
      found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > maxTreeBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
      found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
    else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  else {
    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal dossierRefusals finds, then buildDossier's own words. */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
