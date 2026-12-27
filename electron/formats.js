'use strict';
// Pure helpers that turn yt-dlp's info JSON into the shape the interface uses.

const present = (codec) => Boolean(codec) && codec !== 'none';

function codecName(codec) {
  if (!present(codec)) return null;
  const c = codec.toLowerCase();
  if (/^(avc|h264)/.test(c)) return 'H.264';
  if (/^(hev|hvc|h265)/.test(c)) return 'H.265';
  if (/^(vp09|vp9)/.test(c)) return 'VP9';
  if (/^(vp08|vp8)/.test(c)) return 'VP8';
  if (/^av01/.test(c)) return 'AV1';
  if (/^mp4a\.(6b|69|40\.34)/.test(c) || c === 'mp3') return 'MP3';
  if (/^(mp4a|aac)/.test(c)) return 'AAC';
  if (/^(opus|vorbis|flac|alac)/.test(c)) return c[0].toUpperCase() + c.slice(1);
  if (/^ec-3/.test(c)) return 'E-AC-3';
  if (/^ac-3/.test(c)) return 'AC-3';
  return codec.split('.')[0].toUpperCase();
}

const IMAGE_EXT = /^(jpe?g|png|webp|gif|avif|bmp|svg)$/;

function kindOf(f) {
  if (f.has_drm === true || !f.format_id) return null;
  if (f.ext === 'mhtml' || f.format_note === 'storyboard') return null;
  if (IMAGE_EXT.test(f.ext || '')) return 'image';
  if (f.vcodec === 'none') {
    // Some HLS audio tracks do not declare a codec, only "audio only".
    return present(f.acodec) || f.resolution === 'audio only' ? 'audio' : null;
  }
  if (!f.vcodec && !f.height && (f.resolution === 'audio only' || /^(mp3|m4a|aac|opus|ogg|oga|flac|wav|weba)$/.test(f.ext || ''))) {
    return 'audio';
  }
  return 'video';
}

function sizeOf(f, duration) {
  const exact = f.filesize || null;
  const approx = f.filesize_approx || (f.tbr && duration ? (f.tbr * 1000 * duration) / 8 : null);
  return { size: Math.round(exact || approx || 0) || null, approx: !exact };
}

function videoContainers(ext, codec) {
  const out = [ext];
  const webmOk = ['VP8', 'VP9', 'AV1'].includes(codec);
  for (const c of ['mp4', 'mkv', 'webm']) {
    if (c === ext || (c === 'webm' && !webmOk)) continue;
    out.push(c);
  }
  return out;
}

const isManifest = (f) => /m3u8|dash|ism/.test(f.protocol || '');
const CODEC_ORDER = ['H.264', 'H.265', 'VP9', 'AV1'];
const codecRank = (c) => (CODEC_ORDER.indexOf(c) + 1 || 9);

/** Flags the most useful stream of each group; the others only show under "all streams". */
function markPrimary(streams, keyOf) {
  const best = new Map();
  for (const s of streams) {
    const key = keyOf(s);
    const cur = best.get(key);
    const score = (s.manifest ? 0 : 4) + (s.size ? 2 : 0) + (s.drc ? 0 : 1);
    if (!cur || score > cur.score || (score === cur.score && (s.bitrate || 0) > (cur.s.bitrate || 0))) {
      best.set(key, { s, score });
    }
  }
  const chosen = new Set([...best.values()].map((b) => b.s));
  for (const s of streams) s.primary = chosen.has(s);
}

function normalizeStreams(info) {
  const video = [];
  const audio = [];
  const images = [];
  // Direct links sometimes have no format list, only the info itself.
  const formats = info.formats?.length ? info.formats : info.url && info.format_id ? [info] : [];

  for (const f of formats) {
    const kind = kindOf(f);
    if (!kind) continue;
    const ext = f.ext || 'mp4';
    if (kind === 'image') {
      images.push({ url: f.url, width: f.width || null, height: f.height || null, ext });
      continue;
    }
    const base = {
      id: f.format_id,
      kind,
      ext,
      bitrate: f.tbr || f.abr || f.vbr || null,
      manifest: isManifest(f),
      drc: /drc/i.test(`${f.format_id} ${f.format_note || ''}`),
      language: f.language || null,
      ...sizeOf(f, info.duration),
    };
    if (kind === 'audio') {
      audio.push({
        ...base,
        codec: codecName(f.acodec),
        sampleRate: f.asr || null,
        channels: f.audio_channels || null,
        containers: ['original', 'mp3', 'm4a', 'opus', 'flac', 'wav'],
      });
    } else {
      const codec = codecName(f.vcodec);
      const portrait = f.width && f.height && f.height > f.width;
      const lines = portrait ? f.width : f.height;
      video.push({
        ...base,
        codec,
        width: f.width || null,
        height: f.height || null,
        lines: lines || null,
        fps: f.fps ? Math.round(f.fps) : null,
        hdr: f.dynamic_range && f.dynamic_range !== 'SDR' ? f.dynamic_range : null,
        needsAudio: f.acodec === 'none',
        note: lines ? null : f.format_note || f.format_id,
        containers: videoContainers(ext, codec),
      });
    }
  }

  audio.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
  const track = audio.find((a) => a.size && !a.drc);
  for (const v of video) {
    if (v.needsAudio && !audio.length) v.silent = true;
    if (v.needsAudio && v.size && track) {
      v.size += track.size;
      v.approx = true;
    }
  }
  video.sort(
    (a, b) =>
      (b.lines || 0) - (a.lines || 0) ||
      (b.fps || 0) - (a.fps || 0) ||
      Number(Boolean(b.hdr)) - Number(Boolean(a.hdr)) ||
      codecRank(a.codec) - codecRank(b.codec) ||
      (b.bitrate || 0) - (a.bitrate || 0),
  );
  markPrimary(video, (s) => (s.lines ? [s.lines, s.fps > 30 ? 60 : 30, s.codec, s.hdr].join('|') : s.id));
  markPrimary(audio, (s) => [s.codec || s.id, s.language, Math.round((s.bitrate || 0) / 12)].join('|'));
  return { video, audio, images };
}

function normalizeSubtitles(info) {
  const out = [];
  for (const [auto, group] of [[false, info.subtitles], [true, info.automatic_captions]]) {
    for (const [lang, tracks] of Object.entries(group || {})) {
      if (lang === 'live_chat' || !tracks?.length) continue;
      out.push({ id: `${auto ? 'auto' : 'sub'}:${lang}`, kind: 'subtitle', lang, auto, name: tracks[0].name || lang, containers: ['srt', 'vtt'] });
    }
  }
  return out;
}

const extFromUrl = (url) => {
  try {
    const m = new URL(url).pathname.match(/\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i);
    return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : null;
  } catch {
    return null;
  }
};

function normalizeImages(info, extra = []) {
  const seen = new Set();
  const out = [];
  const all = [...extra, ...(info.thumbnails || [])];
  if (info.thumbnail) all.push({ url: info.thumbnail });
  for (const t of all) {
    if (!/^https?:/i.test(t.url || '')) continue;
    const key = t.url.split('?')[0] + (t.width || '');
    if (seen.has(key) || seen.has(t.url)) continue;
    seen.add(key).add(t.url);
    out.push(imageEntry(t.url, t));
  }
  return out.sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0));
}

function imageEntry(url, t = {}) {
  const ext = t.ext || extFromUrl(url);
  return { id: `img:${url}`, kind: 'image', url, width: t.width || null, height: t.height || null, ext, size: null, containers: ['original', 'jpg', 'png'] };
}

const secureThumb = (info) => info.thumbnail || info.thumbnails?.[info.thumbnails.length - 1]?.url || null;

function normalizeItem(info, { url, playlistIndex = null } = {}) {
  const { video, audio, images } = normalizeStreams(info);
  return {
    type: 'item',
    url,
    playlistIndex,
    title: info.title || info.id || 'Untitled',
    author: info.uploader || info.channel || info.creator || info.artist || null,
    duration: info.duration || null,
    live: Boolean(info.is_live),
    views: info.view_count ?? null,
    date: info.upload_date || null,
    source: sourceName(info),
    pageUrl: info.webpage_url || url,
    thumbnail: secureThumb(info),
    video,
    audio,
    images: normalizeImages(info, images),
    subtitles: normalizeSubtitles(info),
  };
}

function sourceName(info) {
  const key = (info.extractor_key || info.extractor || '').replace(/(Tab|Playlist|IE)$/, '');
  if (key && !/^generic$/i.test(key)) return key;
  return info.webpage_url_domain || 'Web page';
}

function flattenEntries(entries) {
  return (entries || []).filter(Boolean).flatMap((e) => (e.entries ? flattenEntries(e.entries) : [e]));
}

function normalizeResult(info, url) {
  if (info._type !== 'playlist' && !info.entries) return normalizeItem(info, { url });
  const nested = (info.entries || []).some((e) => e?.entries);
  const entries = flattenEntries(info.entries);
  const mapped = entries.map((e, i) => {
    const own = e._type === 'url' || e._type === 'url_transparent' ? e.url : null;
    return {
      id: String(i),
      title: e.title || e.id || `Item ${i + 1}`,
      duration: e.duration || null,
      author: e.uploader || e.channel || null,
      thumbnail: secureThumb(e),
      // Entries without a page of their own are addressed by position.
      url: own || url,
      playlistIndex: own || nested ? null : i + 1,
      item: e.formats?.length ? normalizeItem(e, { url, playlistIndex: i + 1 }) : null,
    };
  });
  if (mapped.length === 1 && mapped[0].item) return mapped[0].item;
  return {
    type: 'playlist',
    url,
    title: info.title || info.id || 'Playlist',
    author: info.uploader || info.channel || null,
    source: sourceName(info),
    total: info.playlist_count || mapped.length,
    entries: mapped,
  };
}

const LOGIN = 'This source needs you to be signed in. In Settings, choose a browser where you are signed in, then try again.';

function friendlyError(raw) {
  const lines = String(raw || '').split(/\r?\n/).filter(Boolean);
  const line = [...lines].reverse().find((l) => l.startsWith('ERROR:')) || lines[lines.length - 1] || '';
  const text = line.replace(/^ERROR:\s*/, '').replace(/^\[[^\]]+\]\s*(?:[^\s:]+:\s)?/, '');
  const rules = [
    [/could not copy .*cookie|failed to decrypt|DPAPI|could not find .*cookies/i, 'Could not read cookies from that browser. Close it and try again, or choose Firefox in Settings.'],
    [/CERTIFICATE_VERIFY_FAILED|SSL certificate/i, 'The secure connection could not be verified. Antivirus HTTPS scanning or a proxy may be interfering.'],
    [/DRM/i, 'This media is DRM protected and cannot be downloaded.'],
    [/unsupported url/i, 'No downloadable media was found at this address.'],
    [/logged.?in|log in|login|sign in|cookies|authentication|private video|members.only/i, LOGIN],
    [/not available in your (country|location)|geo.?restrict/i, 'This media is not available in your region.'],
    [/getaddrinfo|name resolution|resolve host|timed out|connection (refused|reset|aborted)|unreachable/i, 'Could not reach this site. Check the address and your connection.'],
    [/HTTP Error 404/i, 'Nothing was found at this address (404).'],
    [/HTTP Error 403/i, 'The site refused the request (403). Updating yt-dlp in Settings often fixes this.'],
    [/no space left/i, 'There is not enough free space in that folder.'],
    [/permission denied|access is denied/i, 'That folder cannot be written to. Choose another one.'],
    [/requested format is not available/i, 'This stream is no longer offered. Analyze the link again and pick another.'],
  ];
  for (const [re, message] of rules) if (re.test(line)) return message;
  return text.split(/; please report|\(caused by/)[0].trim().slice(0, 300) || 'Something went wrong while reading this link.';
}

module.exports = { codecName, normalizeStreams, normalizeResult, normalizeItem, imageEntry, extFromUrl, friendlyError };
