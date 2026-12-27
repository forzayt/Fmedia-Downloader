'use strict';
// Builds yt-dlp arguments and safe file names. No Electron imports, so it can be tested directly.

const FORMAT_ID = /^[^\s,/+[\]()]+$/;
const VIDEO_CONTAINERS = new Set(['mp4', 'mkv', 'webm']);
const AUDIO_FORMATS = new Set(['mp3', 'm4a', 'opus', 'flac', 'wav']);

const PRESETS = {
  best: { label: 'Best', container: 'mp4' },
  1080: { label: 'Up to 1080p', container: 'mp4', lines: 1080 },
  720: { label: 'Up to 720p', container: 'mp4', lines: 720 },
  480: { label: 'Up to 480p', container: 'mp4', lines: 480 },
  mp3: { label: 'Audio', container: 'mp3', audio: true },
  m4a: { label: 'Audio', container: 'm4a', audio: true },
};

function isWebUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function formatArgs(task) {
  const { kind, container } = task;

  if (kind === 'preset') {
    const p = PRESETS[task.formatId];
    if (!p) throw new Error('Unknown quality');
    if (p.audio) return ['--format=ba/b', '-x', '--audio-format', p.container, '--audio-quality', '0', '--embed-metadata'];
    const sort = p.lines ? ['-S', `res:${p.lines},vcodec:h264,acodec:aac`] : [];
    return ['--format=bv*+ba/b', ...sort, '--merge-output-format', 'mp4', '--remux-video', 'mp4', '--embed-metadata'];
  }

  if (kind === 'subtitle') {
    const [type, lang] = [task.formatId.slice(0, task.formatId.indexOf(':')), task.formatId.slice(task.formatId.indexOf(':') + 1)];
    if (!/^[\w.-]+$/.test(lang)) throw new Error('Invalid subtitle language');
    return [
      '--skip-download',
      type === 'auto' ? '--write-auto-subs' : '--write-subs',
      '--sub-langs', `^${lang.replace(/[.]/g, '\\.')}$`,
      '--sub-format', `${container}/vtt/best`,
      '--convert-subs', container === 'vtt' ? 'vtt' : 'srt',
    ];
  }

  if (!FORMAT_ID.test(task.formatId || '')) throw new Error('Invalid stream');
  const id = task.formatId;

  if (kind === 'audio') {
    const args = [`--format=${id}`, '--embed-metadata'];
    if (AUDIO_FORMATS.has(container)) args.push('-x', '--audio-format', container, '--audio-quality', '0');
    return args;
  }

  const audio = container === 'webm' ? 'ba[ext=webm]' : container === 'mp4' ? 'ba[ext=m4a]' : 'ba';
  const args = [`--format=${task.needsAudio ? `${id}+${audio}/${id}+ba/${id}` : id}`];
  if (VIDEO_CONTAINERS.has(container)) {
    args.push('--merge-output-format', container === 'webm' ? 'webm/mkv' : container);
    args.push('--remux-video', container === 'webm' ? 'webm>webm/mkv>mkv/webm' : container, '--embed-metadata');
  }
  return args;
}

function safeName(title) {
  let name = String(title || '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  name = Array.from(name).slice(0, 110).join('').replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = `_${name}`;
  return name || 'download';
}

/** First free name. `taken` holds lower-cased existing names in the folder and names reserved by the queue. */
function uniqueName(base, taken) {
  const used = (n) => {
    const l = n.toLowerCase();
    return taken.some((t) => t === l || t.startsWith(`${l}.`));
  };
  if (!used(base)) return base;
  for (let i = 2; ; i++) if (!used(`${base} (${i})`)) return `${base} (${i})`;
}

/** True only for the partial files yt-dlp, ffmpeg or this app leave behind for `base`. */
function isLeftover(file, base, partIds = []) {
  if (!file.startsWith(`${base}.`)) return false;
  const rest = file.slice(base.length + 1);
  // A finished video or audio half waiting to be merged is named Title.f<stream id>.ext
  if (partIds.some((id) => rest.startsWith(`f${id}.`) && !rest.slice(id.length + 2).includes('.'))) return true;
  return /(^|\.)(part|ytdl)$|\.part-Frag\d+(\.part)?$|^temp\.\w+$/.test(rest);
}

module.exports = { PRESETS, isWebUrl, formatArgs, safeName, uniqueName, isLeftover };
