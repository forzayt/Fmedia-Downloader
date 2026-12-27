'use strict';
const { app, net } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');
const { normalizeResult, normalizeItem, imageEntry, extFromUrl, friendlyError } = require('./formats');

const exe = (name) => (process.platform === 'win32' ? `${name}.exe` : name);
const bundledDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(__dirname, '..'));
const updatedPath = () => path.join(app.getPath('userData'), 'bin', exe('yt-dlp'));

/** Bundled binary if there is one, otherwise whatever is on PATH. */
function binary(name) {
  const p = path.join(bundledDir(), exe(name));
  return fs.existsSync(p) ? p : name;
}

// yt-dlp and curl only trust their own certificate list, which fails behind antivirus
// HTTPS scanning and company proxies. Give them the system's trusted roots as well.
let caFile;
function childEnv() {
  if (caFile === undefined) {
    try {
      const certs = new Set([...tls.getCACertificates('bundled'), ...tls.getCACertificates('system')]);
      caFile = path.join(app.getPath('userData'), 'trusted-roots.pem');
      fs.writeFileSync(caFile, [...certs].join('\n'));
    } catch {
      caFile = null;
    }
  }
  const ca = caFile ? { CURL_CA_BUNDLE: caFile, SSL_CERT_FILE: caFile, REQUESTS_CA_BUNDLE: caFile } : {};
  // ELECTRON_RUN_AS_NODE lets yt-dlp use this app's own executable as its JavaScript runtime.
  return { ...process.env, ...ca, ELECTRON_RUN_AS_NODE: '1', PYTHONIOENCODING: 'utf-8' };
}

function readVersion(file) {
  return new Promise((resolve) => {
    const p = spawn(file, ['--ignore-config', '--version'], { windowsHide: true, env: childEnv() });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', () => resolve(null));
    p.on('close', (code) => resolve(code === 0 ? out.trim() : null));
  });
}

let resolved;
/** Uses the newer of the bundled and the self-updated yt-dlp. */
function ytDlp() {
  resolved ??= (async () => {
    const files = [binary('yt-dlp')];
    if (fs.existsSync(updatedPath())) files.push(updatedPath());
    const found = (await Promise.all(files.map(async (file) => ({ file, version: await readVersion(file) })))).filter((f) => f.version);
    if (!found.length) {
      resolved = undefined;
      throw new Error('yt-dlp could not be started. It may be missing or blocked by antivirus software.');
    }
    return found.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }))[0];
  })();
  return resolved;
}

function commonArgs(settings) {
  const args = [
    '--ignore-config', '--no-playlist', '--encoding', 'utf-8', '--color', 'never',
    '--compat-options', 'no-certifi',
    '--js-runtimes', `node:${process.execPath}`,
    '--socket-timeout', '20',
  ];
  const ffmpeg = binary('ffmpeg');
  if (path.isAbsolute(ffmpeg)) args.push('--ffmpeg-location', path.dirname(ffmpeg));
  if (settings.cookies) args.push('--cookies-from-browser', settings.cookies);
  return args;
}

async function start(args, settings) {
  const { file } = await ytDlp();
  return spawn(file, [...commonArgs(settings), ...args], {
    windowsHide: true,
    env: childEnv(),
    detached: process.platform !== 'win32',
  });
}

/** Ends a child and everything it started (yt-dlp runs ffmpeg and a second copy of itself). */
function killTree(child, sync = false) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    const args = ['/pid', String(child.pid), '/T', '/F'];
    if (sync) spawnSync('taskkill', args, { windowsHide: true });
    else spawn('taskkill', args, { windowsHide: true }).on('error', () => child.kill());
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill();
    }
  }
}

const PLAYLIST_LIMIT = 500;
let probing = null;

function cancelProbe() {
  if (!probing) return;
  probing.cancelled = true;
  probing.abort.abort();
  killTree(probing.child);
  probing = null;
}

async function probe(url, settings) {
  cancelProbe();
  const job = { cancelled: false, abort: new AbortController(), child: null };
  probing = job;
  try {
    let result = extFromUrl(url) ? await scanPage(url, job.abort.signal).catch(() => null) : null;
    if (!result) {
      const { json, error } = await dumpJson(url, settings, job);
      if (job.cancelled) return { cancelled: true };
      if (json) result = normalizeResult(json, url);
      const empty = result?.type === 'item' && !result.video.length && !result.audio.length;
      if (!result || empty || (result.type === 'playlist' && !result.entries.length)) {
        // Not a video page: offer the images it contains instead.
        const page = await scanPage(url, job.abort.signal).catch(() => null);
        if (page?.images.length) result = page;
        else if (!result || result.type === 'playlist' || !result.images.length) return { error: error ? friendlyError(error) : 'No downloadable media was found at this address.' };
      }
    }
    if (result.type === 'item') result.images = await checkImages(result.images, job.abort.signal);
    return job.cancelled ? { cancelled: true } : { result };
  } catch (e) {
    return job.cancelled ? { cancelled: true } : { error: friendlyError(e.message) };
  } finally {
    if (probing === job) probing = null;
  }
}

async function dumpJson(url, settings, job) {
  const child = await start(['-J', '--flat-playlist', '--playlist-end', String(PLAYLIST_LIMIT), '--', url], settings);
  job.child = child;
  if (job.cancelled) killTree(child);
  return new Promise((resolve, reject) => {
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err = (err + d).slice(-20000)));
    child.on('error', reject);
    child.on('close', () => {
      try {
        const json = JSON.parse(Buffer.concat(out).toString('utf8'));
        resolve({ json: json || null, error: err });
      } catch {
        resolve({ json: null, error: err });
      }
    });
  });
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** Finds images on an ordinary web page, or wraps a direct image link. */
async function scanPage(url, signal) {
  const res = await net.fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
  const type = res.headers.get('content-type') || '';
  const finalUrl = res.url || url;
  const host = new URL(finalUrl).hostname.replace(/^www\./, '');
  if (!res.ok) return null;
  const make = (title, images) => ({
    ...normalizeItem({ title, webpage_url: finalUrl, webpage_url_domain: host, thumbnail: images[0]?.url }, { url }),
    images,
  });

  if (type.startsWith('image/')) {
    res.body?.cancel();
    const name = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() || 'image').replace(/\.\w+$/, '');
    return make(name, [imageEntry(finalUrl)]);
  }
  if (!/html/.test(type)) return void res.body?.cancel();

  const html = (await res.text()).slice(0, 4_000_000);
  const found = new Set();
  const add = (raw) => {
    try {
      const u = new URL(decode(raw.trim()), finalUrl);
      if (/^https?:$/.test(u.protocol)) found.add(u.href);
    } catch { /* not a usable address */ }
  };
  const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find(Boolean);
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/i.test(attr(tag, 'property') || attr(tag, 'name') || '')) add(attr(tag, 'content') || '');
  }
  for (const [tag] of html.matchAll(/<(?:img|source)\b[^>]*>/gi)) {
    const set = attr(tag, 'srcset') || attr(tag, 'data-srcset');
    // The last candidate of a srcset is conventionally the largest.
    if (set) add(set.split(/,\s+/).pop().trim().split(/\s+/)[0]);
    const src = attr(tag, 'data-src') || attr(tag, 'src');
    if (src && (/^<img/i.test(tag) || extFromUrl(new URL(decode(src), finalUrl).href))) add(src);
  }
  const title = decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] || host).replace(/\s+/g, ' ').trim();
  return make(title || host, [...found].slice(0, 80).map((u) => imageEntry(u)));
}

/** Drops images that do not exist (sites list guesses) and fills in type and size. */
async function checkImages(images, signal) {
  const checked = await Promise.all(
    images.slice(0, 80).map(async (img) => {
      try {
        const res = await net.fetch(img.url, { method: 'HEAD', signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) });
        if (res.status === 404 || res.status === 410) return null;
        if (!res.ok) return img;
        const type = res.headers.get('content-type') || '';
        const ext = type.startsWith('image/') ? imageExt(type) : img.ext;
        const size = Number(res.headers.get('content-length')) || null;
        if (size && size < 200) return null; // tracking pixels
        return { ...img, ext, size, containers: ext === 'svg' ? ['original'] : img.containers };
      } catch {
        return img;
      }
    }),
  );
  return checked.filter(Boolean).sort((a, b) => (b.width || 0) - (a.width || 0) || (b.size || 0) - (a.size || 0));
}

const imageExt = (type) => type.split(/[/;+]/)[1].trim().replace('jpeg', 'jpg').replace(/^x-|^vnd\..*/, '') || 'jpg';

/** Updates a private copy, because the installed one may be read-only. */
async function update() {
  const target = updatedPath();
  const current = await ytDlp();
  if (current.file !== target) {
    if (!path.isAbsolute(current.file)) throw new Error('This copy of yt-dlp is managed by your system. Update it there.');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(current.file, target);
  }
  await new Promise((resolve, reject) => {
    const p = spawn(target, ['--ignore-config', '--compat-options', 'no-certifi', '-U'], { windowsHide: true, env: childEnv() });
    let err = '';
    p.stdout.resume();
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(friendlyError(err)))));
  });
  // yt-dlp swaps its own file just after it exits.
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(target) && (await readVersion(target))) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  resolved = undefined;
  return { before: current.version, version: (await ytDlp()).version };
}

module.exports = { probe, cancelProbe, start, killTree, binary, ytDlp, update, childEnv, imageExt };
