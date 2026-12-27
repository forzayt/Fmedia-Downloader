import { useState } from 'react';
import { ChevronRight, Download } from 'lucide-react';
import { clock } from '../format.js';
import Thumb from './Thumb.jsx';

const PRESETS = [
  ['best', 'Best', 'mp4'],
  ['1080', '1080p', 'mp4'],
  ['720', '720p', 'mp4'],
  ['480', '480p', 'mp4'],
  ['mp3', 'MP3', 'mp3'],
  ['m4a', 'M4A', 'm4a'],
];

export default function Playlist({ list, onDownload, onOpen }) {
  const [chosen, setChosen] = useState(() => new Set(list.entries.map((e) => e.id)));
  const [preset, setPreset] = useState('1080');
  const all = chosen.size === list.entries.length;

  function toggle(id) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  }

  function download() {
    const [id, name, container] = PRESETS.find((p) => p[0] === preset);
    const audio = container !== 'mp4';
    onDownload(list.entries.filter((e) => chosen.has(e.id)).map((e) => ({
      url: e.url,
      playlistIndex: e.playlistIndex,
      title: e.title,
      thumbnail: e.thumbnail,
      source: list.source,
      kind: 'preset',
      formatId: id,
      container,
      label: audio ? `Audio · ${name}` : `${id === 'best' ? 'Best' : `Up to ${name}`} · MP4`,
    })));
  }

  return (
    <div className="playlist">
      <div className="playlist-head">
        <div>
          <span className="source plain">{list.source}</span>
          <h2>{list.title}</h2>
          <p className="facts">
            {[list.author, `${list.entries.length} items`].filter(Boolean).join(' · ')}
            {list.total > list.entries.length && ` · showing the first ${list.entries.length} of ${list.total}`}
          </p>
        </div>
        <div className="playlist-actions">
          <div className="segments" role="group" aria-label="Quality">
            {PRESETS.map(([id, name]) => <button key={id} aria-pressed={preset === id} onClick={() => setPreset(id)}>{name}</button>)}
          </div>
          <button className="btn primary" disabled={!chosen.size} onClick={download}><Download size={16} />Download {chosen.size || ''}</button>
        </div>
      </div>
      <label className="check-all">
        <input type="checkbox" checked={all} ref={(el) => { if (el) el.indeterminate = !all && chosen.size > 0; }} onChange={() => setChosen(all ? new Set() : new Set(list.entries.map((e) => e.id)))} />
        Select all
      </label>
      <ul className="entries">
        {list.entries.map((e) => (
          <li key={e.id}>
            <input type="checkbox" aria-label={`Select ${e.title}`} checked={chosen.has(e.id)} onChange={() => toggle(e.id)} />
            <button onClick={() => onOpen(e)} title="See all streams" disabled={!e.item && Boolean(e.playlistIndex)}>
              <Thumb src={e.thumbnail} />
              <span className="name">{e.title}</span>
              <span className="time">{clock(e.duration)}</span>
              <ChevronRight size={16} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
