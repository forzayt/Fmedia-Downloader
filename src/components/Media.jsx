import { useMemo, useState } from 'react';
import { Captions, Download, ExternalLink, Film, Image, Music, Search } from 'lucide-react';
import { bitrate, bytes, clock, language, quality, uploadDate } from '../format.js';
import Thumb from './Thumb.jsx';

const TABS = [
  ['video', 'Video', Film],
  ['audio', 'Audio', Music],
  ['images', 'Images', Image],
  ['subtitles', 'Subtitles', Captions],
];
const CONTAINERS = { original: 'Original', mp4: 'MP4', mkv: 'MKV', webm: 'WebM', srt: 'SRT', vtt: 'VTT', mp3: 'MP3', m4a: 'M4A', opus: 'Opus', flac: 'FLAC', wav: 'WAV', jpg: 'JPG', png: 'PNG' };
const containerName = (c) => CONTAINERS[c] || c.toUpperCase();

const size = (s) => (s.size ? `${s.approx ? '~' : ''}${bytes(s.size)}` : '—');

function hint(s, container) {
  if (s.kind === 'video') {
    if (s.silent) return 'This source has no audio track.';
    const parts = [];
    if (s.needsAudio) parts.push('The best matching audio is merged in.');
    if (container !== s.ext) parts.push(`Repackaged from ${containerName(s.ext)} without re-encoding.`);
    return parts.join(' ') || 'Saved as provided by the source.';
  }
  if (container === 'original') return 'Saved as provided by the source.';
  if (s.kind === 'audio') return ['flac', 'wav'].includes(container) ? 'Converted to a lossless file. This does not add quality.' : `Converted to ${containerName(container)}.`;
  if (s.kind === 'subtitle') return s.auto ? 'Generated automatically by the source.' : 'Provided with the video.';
  return `Converted to ${containerName(container)}.`;
}

export default function Media({ item, onDownload }) {
  const tabs = TABS.filter(([key]) => item[key].length);
  const [tab, setTab] = useState(tabs[0]?.[0]);
  const [picked, setPicked] = useState(null);
  const [formats, setFormats] = useState({}); // preferred container per kind
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState('');
  const [dims, setDims] = useState({}); // measured from previews when the source gives none
  const [broken, setBroken] = useState(() => new Set());

  const streams = item[tab] || [];
  const extra = streams.filter((s) => s.primary === false).length;
  const visible = useMemo(() => {
    if (tab === 'images') return streams.filter((s) => !broken.has(s.id));
    if (tab === 'subtitles') return streams.filter((s) => `${language(s.lang)} ${s.lang}`.toLowerCase().includes(filter.toLowerCase()));
    return showAll ? streams : streams.filter((s) => s.primary !== false);
  }, [streams, tab, showAll, filter, broken]);

  const selected = visible.find((s) => s.id === picked) || visible[0];
  const preferred = selected && formats[selected.kind];
  const container = selected && (selected.containers.includes(preferred) ? preferred : selected.containers[0]);
  const sized = (s) => (s.kind === 'image' && !s.width && dims[s.id] ? { ...s, ...dims[s.id] } : s);

  function download() {
    const s = sized(selected);
    const suffix = container === 'original' ? s.ext : container;
    onDownload([{
      url: item.url,
      mediaUrl: s.kind === 'image' ? s.url : null,
      playlistIndex: item.playlistIndex,
      title: s.kind === 'subtitle' ? `${item.title}.${s.lang}` : item.title,
      thumbnail: s.kind === 'image' ? s.url : item.thumbnail,
      source: item.source,
      kind: s.kind,
      formatId: s.kind === 'image' ? null : s.id,
      needsAudio: s.needsAudio,
      container,
      label: [quality(s), suffix && containerName(suffix)].filter(Boolean).join(' · '),
    }]);
  }

  const facts = [item.author, uploadDate(item.date), item.views != null && `${Intl.NumberFormat('en', { notation: 'compact' }).format(item.views)} views`].filter(Boolean);

  return (
    <div className="media">
      <aside>
        <Thumb src={item.thumbnail} kind={tabs[0]?.[0] === 'audio' ? 'audio' : tabs[0]?.[0] === 'images' ? 'image' : 'video'} className="cover">
          {item.live ? <span className="chip live">Live</span> : item.duration && <span className="chip">{clock(item.duration)}</span>}
        </Thumb>
        <button className="source" onClick={() => window.fd.openPage(item.pageUrl)} title="Open the original page">
          {item.source}<ExternalLink size={12} />
        </button>
        <h2 title={item.title}>{item.title}</h2>
        <p className="facts">{facts.join(' · ')}</p>

        {selected && (
          <div className="action">
            <label htmlFor="container">Save as</label>
            <div className="segments" id="container" role="group" aria-label="File format">
              {selected.containers.map((c) => (
                <button key={c} aria-pressed={c === container} onClick={() => setFormats({ ...formats, [selected.kind]: c })}>
                  {containerName(c)}
                </button>
              ))}
            </div>
            <p className="hint">{hint(selected, container)}</p>
            <button className="btn primary wide" onClick={download}>
              <Download size={17} />Download {quality(sized(selected))}
            </button>
          </div>
        )}
      </aside>

      <section className="streams">
        <div className="tabs" role="tablist">
          {tabs.map(([key, label, Icon]) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPicked(null); }}>
              <Icon size={15} />{label}
            </button>
          ))}
          <span className="grow" />
          {(tab === 'video' || tab === 'audio') && extra > 0 && (
            <button className="link" aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all ${streams.length} streams`}
            </button>
          )}
          {tab === 'subtitles' && streams.length > 12 && (
            <label className="filter"><Search size={14} /><input value={filter} placeholder="Find a language" aria-label="Find a language" onChange={(e) => setFilter(e.target.value)} /></label>
          )}
        </div>

        {!tabs.length && <p className="empty-line">No downloadable streams were found.</p>}

        {tab === 'images' ? (
          <div className="grid" role="radiogroup" aria-label="Images">
            {visible.map((s) => {
              const d = sized(s);
              return (
                <button key={s.id} role="radio" aria-checked={s === selected} className="tile" onClick={() => setPicked(s.id)}>
                  <img
                    src={s.url}
                    alt=""
                    loading="lazy"
                    onLoad={({ target: t }) => !s.width && setDims((m) => ({ ...m, [s.id]: { width: t.naturalWidth, height: t.naturalHeight } }))}
                    onError={() => setBroken((b) => new Set(b).add(s.id))}
                  />
                  <span><b>{quality(d)}</b><em>{[s.ext?.toUpperCase(), bytes(s.size)].filter(Boolean).join(' · ')}</em></span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="rows" role="radiogroup" aria-label={`${tab} streams`}>
            {visible.map((s) => (
              <button key={s.id} role="radio" aria-checked={s === selected} className={`row ${s.kind}`} onClick={() => setPicked(s.id)}>
                <i className="dot" />
                <b>{quality(s)}</b>
                {s.kind === 'subtitle' ? (
                  <><span>{s.lang}</span><span className="end">{s.auto ? 'Auto-generated' : 'Original'}</span></>
                ) : (
                  <>
                    <span className="ext">{containerName(s.ext)}</span>
                    <span>
                      {s.codec || ''}
                      {s.hdr && <u>{s.hdr.startsWith('HDR') ? 'HDR' : s.hdr}</u>}
                      {s.silent && <u>No audio</u>}
                      {s.drc && <u>Even volume</u>}
                      {s.manifest && showAll && <u>Segmented</u>}
                    </span>
                    <span className="rate">{s.kind === 'video' ? bitrate(s.bitrate) : s.language ? language(s.language) : ''}</span>
                    <span className="end">{size(s)}</span>
                  </>
                )}
              </button>
            ))}
            {tab === 'subtitles' && !visible.length && <p className="empty-line">No language matches “{filter}”.</p>}
          </div>
        )}
      </section>
    </div>
  );
}
