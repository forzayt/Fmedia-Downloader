export function bytes(n) {
  if (!n) return null;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), 4);
  const v = n / 1024 ** i;
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
}

export function clock(seconds) {
  if (seconds == null) return null;
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (x) => String(x).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export const bitrate = (kbps) => (!kbps ? null : kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${Math.round(kbps)} kbps`);

export function when(ts) {
  const date = new Date(ts);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 864e5);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

export function uploadDate(d) {
  if (!/^\d{8}$/.test(d || '')) return null;
  return new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6)).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

const names = new Intl.DisplayNames(['en'], { type: 'language' });
export function language(code) {
  try {
    return names.of(code.replace(/-(orig|x-.*)$/, '')) || code;
  } catch {
    return code;
  }
}

export const quality = (s) => {
  if (s.kind === 'video') return s.lines ? `${s.lines}p${s.fps > 30 ? s.fps : ''}` : s.note || 'Video';
  if (s.kind === 'audio') return bitrate(s.bitrate) || 'Audio';
  if (s.kind === 'subtitle') return language(s.lang);
  return s.width ? `${s.width} × ${s.height}` : 'Image';
};

/** Accepts addresses typed without https://. Returns null when it cannot be one. */
export function toUrl(text) {
  const t = text.trim();
  if (!t || /\s/.test(t)) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(t) ? t : `https://${t}`);
    return /^https?:$/.test(u.protocol) && (u.hostname.includes('.') || u.hostname === 'localhost') ? u.href : null;
  } catch {
    return null;
  }
}
