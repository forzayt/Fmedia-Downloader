'use strict';
const { app, net } = require('electron');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const engine = require('./engine');
const { formatArgs, safeName, uniqueName, isLeftover, isWebUrl } = require('./args');
const { friendlyError } = require('./formats');

const HISTORY_LIMIT = 1000;
const num = (v) => (v && v !== 'NA' && v !== 'None' && Number.isFinite(Number(v)) ? Number(v) : null);
const IDLE = { speed: null, eta: null, stage: null };

class Downloads {
  constructor(store, settings, emit) {
    this.store = store;
    this.settings = settings;
    this.emit = emit;
    this.jobs = new Map();
    // Anything unfinished when the app last closed can be resumed.
    for (const t of this.tasks) if (['running', 'queued'].includes(t.status)) Object.assign(t, IDLE, { status: 'paused' });
  }

  get tasks() {
    return this.store.data.tasks;
  }

  changed(persist = true) {
    if (persist) this.store.save();
    this.emitTimer ??= setTimeout(() => {
      this.emitTimer = undefined;
      this.emit(this.tasks);
    }, 120);
  }

  add(requests, dir) {
    const taken = fs.readdirSync(dir).map((f) => f.toLowerCase());
    for (const t of this.tasks) if (t.dir === dir && t.status !== 'done') taken.push(t.base.toLowerCase());
    for (const r of requests) {
      if (!isWebUrl(r.url) || (r.kind === 'image' && !isWebUrl(r.mediaUrl))) throw new Error('Invalid address');
      if (r.kind !== 'image') formatArgs(r); // rejects malformed requests before they are queued
      const base = uniqueName(safeName(r.title), taken);
      taken.push(base.toLowerCase());
      this.tasks.push({
        id: randomUUID(),
        url: r.url,
        mediaUrl: r.mediaUrl || null,
        playlistIndex: Number.isInteger(r.playlistIndex) ? r.playlistIndex : null,
        title: String(r.title),
        thumbnail: r.thumbnail || null,
        source: r.source || null,
        kind: r.kind,
        formatId: r.formatId || null,
        needsAudio: Boolean(r.needsAudio),
        container: r.container,
        label: r.label || '',
        dir,
        base,
        partIds: [],
        status: 'queued',
        progress: null,
        received: 0,
        total: null,
        ...IDLE,
        file: null,
        error: null,
        addedAt: Date.now(),
        finishedAt: null,
      });
    }
    this.changed();
    this.pump();
  }

  pump() {
    for (const task of this.tasks) {
      if (this.jobs.size >= this.settings.data.concurrency) return;
      if (task.status === 'queued' && !this.jobs.has(task.id)) this.run(task);
    }
  }

  async run(task) {
    const job = { child: null, abort: new AbortController(), stopped: false };
    job.done = new Promise((r) => (job.finish = r));
    this.jobs.set(task.id, job);
    Object.assign(task, IDLE, { status: 'running', error: null, stage: 'Reading link' });
    this.changed();
    try {
      await fsp.access(task.dir).catch(() => {
        throw new Error('The destination folder no longer exists.');
      });
      const file =
        task.kind === 'image' ? await this.fetchImage(task, job)
        : task.kind === 'subtitle' ? await this.fetchSubtitle(task, job)
        : await this.fetchMedia(task, job);
      if (!job.stopped) {
        const size = (await fsp.stat(file)).size;
        Object.assign(task, IDLE, { status: 'done', progress: 1, file, received: size, total: size, finishedAt: Date.now() });
        this.trimHistory();
      }
    } catch (e) {
      if (!job.stopped) Object.assign(task, IDLE, { status: 'failed', error: friendlyError(e.message) });
    } finally {
      this.jobs.delete(task.id);
      job.finish();
      this.changed();
      this.pump();
    }
  }

  /** Runs yt-dlp and feeds each output line to `onLine`. */
  async ytdlp(task, job, args, onLine) {
    const position = task.playlistIndex ? ['--playlist-items', String(task.playlistIndex)] : [];
    const child = await engine.start([...position, ...args, '--', task.url], this.settings.data);
    job.child = child;
    if (job.stopped) engine.killTree(child);
    await new Promise((resolve, reject) => {
      let err = '';
      let rest = '';
      child.stdout.setEncoding('utf8').on('data', (d) => {
        const lines = (rest + d).split(/\r?\n|\r/);
        rest = lines.pop();
        lines.forEach(onLine);
      });
      child.stderr.setEncoding('utf8').on('data', (d) => (err = (err + d).slice(-8000)));
      child.on('error', reject);
      child.on('close', (code) => {
        if (rest) onLine(rest);
        if (code === 0 || job.stopped) resolve();
        else reject(new Error(err || `yt-dlp stopped with code ${code}`));
      });
    });
  }

  async fetchMedia(task, job) {
    let file = null;
    let parts = [];
    let current = null;
    let finished = [];
    const args = [
      ...formatArgs(task),
      '--no-quiet', '--progress', '--newline', '--progress-delta', '0.25',
      // Media servers sometimes accept a connection and then send nothing. Drop it quickly and try again.
      '--socket-timeout', '10', '--retries', '20', '--fragment-retries', '20',
      '--concurrent-fragments', '4', '--no-mtime', '--continue', '--no-overwrites',
      '-P', task.dir,
      '-o', `${task.base.replace(/%/g, '%%')}.%(ext)s`,
      '--print', 'before_dl:FDPARTS %(requested_formats.:.{format_id,filesize,filesize_approx})j',
      '--print', 'after_move:FDFILE %(filepath)s',
      '--progress-template',
      'download:FDPROG %(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s|%(info.format_id)s',
      '--progress-template', 'postprocess:FDPOST %(progress.postprocessor)s',
    ];
    await this.ytdlp(task, job, args, (line) => {
      if (job.stopped) return;
      if (line.startsWith('FDPARTS ')) {
        try {
          const list = JSON.parse(line.slice(8));
          if (Array.isArray(list)) parts = list.map((p) => ({ id: p.format_id, size: p.filesize || p.filesize_approx || null }));
          task.partIds = parts.map((p) => p.id);
          this.store.save();
        } catch { /* single stream: no list */ }
        task.stage = 'Connecting';
        this.changed(false);
      } else if (/^\[download\] Got error/.test(line)) {
        const attempt = line.match(/Retrying (?:fragment \d+ )?\((\d+)\//)?.[1];
        Object.assign(task, IDLE, { stage: `No response from the server. Retrying${attempt ? `, attempt ${attempt}` : ''}` });
        this.changed(false);
      } else if (line.startsWith('FDFILE ')) {
        file = line.slice(7).trim();
      } else if (line.startsWith('FDPOST ')) {
        const pp = line.slice(7);
        const stage = /Merger/.test(pp) ? 'Merging' : /ExtractAudio|Convert|Remux|Recode/.test(pp) ? 'Converting' : 'Finishing';
        Object.assign(task, IDLE, { stage });
        this.changed(false);
      } else if (line.startsWith('FDPROG ')) {
        const [status, got, total, estimate, speed, eta, id] = line.slice(7).split('|');
        if (id !== current) {
          if (current) finished.push({ id: current, bytes: task.partBytes || 0 });
          current = id;
        }
        const bytes = num(got) || 0;
        const size = num(total) || num(estimate);
        task.partBytes = bytes;
        const before = finished.reduce((n, p) => n + p.bytes, 0);
        const later = parts.filter((p) => p.id !== id && !finished.some((f) => f.id === p.id));
        const fraction = status === 'finished' ? 1 : size ? Math.min(bytes / size, 1) : null;
        task.stage = 'Downloading';
        task.received = before + bytes;
        task.speed = num(speed);
        if (size && later.every((p) => p.size)) {
          task.total = before + size + later.reduce((n, p) => n + p.size, 0);
          task.progress = Math.min(task.received / task.total, 1);
          task.eta = task.speed ? (task.total - task.received) / task.speed : num(eta);
        } else {
          task.total = null;
          const count = finished.length + 1 + later.length;
          task.progress = fraction === null ? null : (finished.length + fraction) / count;
          task.eta = num(eta);
        }
        this.changed(false);
      }
    });
    delete task.partBytes;
    if (!file && !job.stopped) throw new Error('The download ended without producing a file.');
    return file;
  }

  /** yt-dlp picks subtitle file names itself, so work in a private folder and move the result. */
  async fetchSubtitle(task, job) {
    task.stage = 'Downloading';
    const tmp = await fsp.mkdtemp(path.join(app.getPath('temp'), 'fdownloader-'));
    try {
      await this.ytdlp(task, job, [...formatArgs(task), '-P', tmp, '-o', 'subtitle.%(ext)s'], () => {});
      if (job.stopped) return null;
      const files = await fsp.readdir(tmp);
      const name = files.find((f) => f.endsWith(`.${task.container}`)) || files[0];
      if (!name) throw new Error('The source did not return this subtitle track.');
      const dest = path.join(task.dir, `${task.base}${path.extname(name)}`);
      await fsp.copyFile(path.join(tmp, name), dest, fs.constants.COPYFILE_EXCL);
      return dest;
    } finally {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
    }
  }

  async fetchImage(task, job) {
    const res = await net.fetch(task.mediaUrl, { signal: job.abort.signal });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const type = res.headers.get('content-type') || '';
    if (!type.startsWith('image/')) throw new Error('This address no longer returns an image.');
    const ext = engine.imageExt(type);
    task.total = Number(res.headers.get('content-length')) || null;
    task.stage = 'Downloading';
    const part = path.join(task.dir, `${task.base}.${ext}.part`);
    let got = 0;
    const count = new Transform({
      transform: (chunk, _enc, cb) => {
        got += chunk.length;
        task.received = got;
        task.progress = task.total ? Math.min(got / task.total, 1) : null;
        this.changed(false);
        cb(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), count, fs.createWriteStream(part), { signal: job.abort.signal });

    const convert = ['jpg', 'png'].includes(task.container) && task.container !== ext;
    const dest = path.join(task.dir, `${task.base}.${convert ? task.container : ext}`);
    if (!convert) {
      await fsp.rename(part, dest);
      return dest;
    }
    task.stage = 'Converting';
    this.changed(false);
    await new Promise((resolve, reject) => {
      const p = spawn(engine.binary('ffmpeg'), ['-hide_banner', '-loglevel', 'error', '-n', '-i', part, '-frames:v', '1', '-q:v', '2', '-update', '1', dest], { windowsHide: true });
      job.child = p;
      let err = '';
      p.stderr.on('data', (d) => (err += d));
      p.on('error', reject);
      p.on('close', (code) => (code === 0 || job.stopped ? resolve() : reject(new Error(err || 'The image could not be converted.'))));
    });
    await fsp.rm(part, { force: true });
    return dest;
  }

  async stop(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.stopped = true;
    job.abort.abort();
    engine.killTree(job.child);
    await job.done;
  }

  find(id) {
    return this.tasks.find((t) => t.id === id);
  }

  async pause(id) {
    const task = this.find(id);
    if (!task || !['running', 'queued'].includes(task.status)) return;
    Object.assign(task, IDLE, { status: 'paused' });
    this.changed();
    await this.stop(id);
  }

  async resume(id) {
    const task = this.find(id);
    if (!task || !['paused', 'failed'].includes(task.status)) return;
    await this.jobs.get(id)?.done; // a pause may still be winding down
    if (!['paused', 'failed'].includes(task.status)) return;
    Object.assign(task, IDLE, { status: 'queued', error: null });
    this.changed();
    this.pump();
  }

  /** Cancels an unfinished download and its partial files, or forgets a finished one (the file stays). */
  async remove(id) {
    const task = this.find(id);
    if (!task) return;
    const finished = task.status === 'done';
    if (!finished) task.status = 'paused';
    await this.stop(id);
    this.store.data.tasks = this.tasks.filter((t) => t.id !== id);
    this.changed();
    if (!finished) await this.cleanLeftovers(task);
  }

  async cleanLeftovers(task) {
    const files = await fsp.readdir(task.dir).catch(() => []);
    for (const f of files.filter((name) => isLeftover(name, task.base, task.partIds))) {
      await fsp.rm(path.join(task.dir, f), { force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  }

  move(id, direction) {
    const queued = this.tasks.filter((t) => t.status === 'queued');
    const from = queued.findIndex((t) => t.id === id);
    const other = queued[from + direction];
    if (from < 0 || !other) return;
    const [a, b] = [this.tasks.indexOf(queued[from]), this.tasks.indexOf(other)];
    [this.tasks[a], this.tasks[b]] = [this.tasks[b], this.tasks[a]];
    this.changed();
  }

  pauseAll() {
    // Waiting items first, so stopping a running one does not start the next.
    const active = this.tasks.filter((t) => ['queued', 'running'].includes(t.status));
    return Promise.all(active.sort((a) => (a.status === 'queued' ? -1 : 1)).map((t) => this.pause(t.id)));
  }

  resumeAll() {
    return Promise.all(this.tasks.filter((t) => t.status === 'paused').map((t) => this.resume(t.id)));
  }

  clearHistory() {
    this.store.data.tasks = this.tasks.filter((t) => t.status !== 'done');
    this.changed();
  }

  trimHistory() {
    const done = this.tasks.filter((t) => t.status === 'done').sort((a, b) => b.finishedAt - a.finishedAt);
    const drop = new Set(done.slice(HISTORY_LIMIT));
    if (drop.size) this.store.data.tasks = this.tasks.filter((t) => !drop.has(t));
  }

  shutdown() {
    for (const [id, job] of this.jobs) {
      Object.assign(this.find(id) || {}, IDLE, { status: 'paused' });
      job.stopped = true;
      job.abort.abort();
      engine.killTree(job.child, true);
    }
    this.store.flush();
  }
}

module.exports = { Downloads };
