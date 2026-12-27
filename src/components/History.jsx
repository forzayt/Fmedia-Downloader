import { useState } from 'react';
import { FolderOpen, Play, Search, X } from 'lucide-react';
import { bytes, when } from '../format.js';
import Empty from './Empty.jsx';
import Thumb from './Thumb.jsx';

export default function History({ tasks, notify, onHome }) {
  const [filter, setFilter] = useState('');
  const [confirming, setConfirming] = useState(false);
  if (!tasks.length) return <Empty title="No downloads yet" text="Finished downloads are listed here." onHome={onHome} />;

  const attempt = async (promise) => {
    const problem = await promise;
    if (problem) notify(problem, { bad: true });
  };
  const shown = tasks
    .filter((t) => `${t.title} ${t.source}`.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => b.finishedAt - a.finishedAt);

  return (
    <div className="page">
      <div className="page-head">
        <h1>History</h1>
        <label className="filter"><Search size={14} /><input value={filter} placeholder="Search" aria-label="Search history" onChange={(e) => setFilter(e.target.value)} /></label>
        <button
          className={`btn ${confirming ? 'danger' : ''}`}
          title="Your downloaded files are kept"
          onBlur={() => setConfirming(false)}
          onClick={() => (confirming ? window.fd.clearHistory() : setConfirming(true))}
        >
          {confirming ? 'Clear list, keep files?' : 'Clear'}
        </button>
      </div>
      <ul className="tasks">
        {shown.map((t) => (
          <li key={t.id} className="task done">
            <Thumb src={t.thumbnail} kind={t.kind} />
            <button className="task-body" onClick={() => attempt(window.fd.openFile(t.id))} title="Open file">
              <div className="task-title"><span>{t.title}</span></div>
              <div className="task-meta"><span>{[t.label, bytes(t.size || t.total), t.source].filter(Boolean).join(' · ')}</span><span>{when(t.finishedAt)}</span></div>
            </button>
            <div className="task-actions">
              <button className="icon-btn" aria-label="Open file" title="Open" onClick={() => attempt(window.fd.openFile(t.id))}><Play size={16} /></button>
              <button className="icon-btn" aria-label="Show in folder" title="Show in folder" onClick={() => attempt(window.fd.revealFile(t.id))}><FolderOpen size={16} /></button>
              <button className="icon-btn" aria-label="Remove from history" title="Remove from history" onClick={() => window.fd.remove(t.id)}><X size={16} /></button>
            </div>
          </li>
        ))}
      </ul>
      {!shown.length && <p className="empty-line">Nothing matches “{filter}”.</p>}
    </div>
  );
}
