import { ArrowDown, ArrowUp, Pause, Play, RotateCw, X } from 'lucide-react';
import { bytes, clock } from '../format.js';
import Empty from './Empty.jsx';
import Thumb from './Thumb.jsx';

function status(t) {
  if (t.status === 'failed') return t.error;
  if (t.status === 'queued') return 'Waiting';
  if (t.status === 'paused') return t.received ? `Paused · ${bytes(t.received)} downloaded` : 'Paused';
  if (t.stage !== 'Downloading') return `${t.stage || 'Starting'}…`;
  const amount = t.total ? `${bytes(t.received) || '0 B'} of ${bytes(t.total)}` : bytes(t.received);
  return [amount, t.speed && `${bytes(t.speed)}/s`, t.eta != null && `${clock(t.eta)} left`].filter(Boolean).join(' · ') || 'Downloading…';
}

export default function Queue({ tasks, onHome }) {
  const fd = window.fd;
  const count = (s) => tasks.filter((t) => t.status === s).length;
  const waiting = tasks.filter((t) => t.status === 'queued');
  // Working items first, then what is waiting, then what needs attention.
  const rank = { running: 0, queued: 1, paused: 2, failed: 3 };
  const ordered = [...tasks].sort((a, b) => rank[a.status] - rank[b.status]);

  if (!tasks.length) return <Empty title="Nothing in the queue" text="Downloads appear here while they are in progress." onHome={onHome} />;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Queue</h1>
        {count('running') + count('queued') > 0 && <button className="btn" onClick={() => fd.pauseAll()}><Pause size={14} />Pause all</button>}
        {count('paused') > 0 && <button className="btn" onClick={() => fd.resumeAll()}><Play size={14} />Resume all</button>}
      </div>
      <ul className="tasks">
        {ordered.map((t) => {
          const place = waiting.indexOf(t);
          const busy = t.status === 'running' && (t.progress == null || t.stage !== 'Downloading');
          return (
            <li key={t.id} className={`task ${t.status}`}>
              <Thumb src={t.thumbnail} kind={t.kind} />
              <div className="task-body">
                <div className="task-title">
                  <span title={t.title}>{t.title}</span>
                  {t.status === 'running' && t.progress != null && t.stage === 'Downloading' && <b>{Math.floor(t.progress * 100)}%</b>}
                </div>
                <div className={`bar ${busy ? 'busy' : ''}`} role="progressbar" aria-label={t.title} aria-valuenow={t.progress == null ? undefined : Math.floor(t.progress * 100)}>
                  <i style={{ transform: `scaleX(${busy ? 1 : t.progress || 0})` }} />
                </div>
                <div className="task-meta"><span>{status(t)}</span><span>{t.label}</span></div>
              </div>
              <div className="task-actions">
                {place > 0 && <button className="icon-btn" aria-label="Move up" title="Move up" onClick={() => fd.move(t.id, -1)}><ArrowUp size={16} /></button>}
                {place >= 0 && place < waiting.length - 1 && <button className="icon-btn" aria-label="Move down" title="Move down" onClick={() => fd.move(t.id, 1)}><ArrowDown size={16} /></button>}
                {['running', 'queued'].includes(t.status) && <button className="icon-btn" aria-label="Pause" title="Pause" onClick={() => fd.pause(t.id)}><Pause size={16} /></button>}
                {t.status === 'paused' && <button className="icon-btn" aria-label="Resume" title="Resume" onClick={() => fd.resume(t.id)}><Play size={16} /></button>}
                {t.status === 'failed' && <button className="icon-btn" aria-label="Try again" title="Try again" onClick={() => fd.resume(t.id)}><RotateCw size={16} /></button>}
                <button className="icon-btn" aria-label="Cancel download" title="Cancel and delete partial files" onClick={() => fd.remove(t.id)}><X size={16} /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
