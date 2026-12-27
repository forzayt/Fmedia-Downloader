import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CircleAlert, Settings as Gear } from 'lucide-react';
import Home from './components/Home.jsx';
import Queue from './components/Queue.jsx';
import History from './components/History.jsx';
import Folder from './components/Folder.jsx';
import Settings from './components/Settings.jsx';

export default function App() {
  const [view, setView] = useState('home');
  const [tasks, setTasks] = useState([]);
  const [toast, setToast] = useState(null);
  const timer = useRef();

  useEffect(() => {
    window.fd.tasks().then(setTasks);
    return window.fd.onTasks(setTasks);
  }, []);

  const notify = useCallback((text, options = {}) => {
    clearTimeout(timer.current);
    setToast({ text, ...options });
    timer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const download = useCallback(
    async (requests) => {
      const { added, error } = await window.fd.download(requests);
      if (error) notify(error, { bad: true });
      else if (added) notify(added === 1 ? 'Added to queue' : `${added} items added to queue`, { action: 'View queue', go: 'queue' });
      return added;
    },
    [notify],
  );

  const pending = tasks.filter((t) => t.status !== 'done');
  const done = tasks.filter((t) => t.status === 'done');
  const active = pending.filter((t) => ['running', 'queued'].includes(t.status)).length;

  const tab = (id, label, badge) => (
    <button className="nav-tab" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
      {label}
      {badge > 0 && <span className="badge">{badge}</span>}
    </button>
  );

  return (
    <div className={`app ${window.fd.platform}`}>
      <header className="titlebar">
        <span className="wordmark"><i />FDOWNLOADER</span>
        <nav aria-label="Main">
          {tab('home', 'Download')}
          {tab('queue', 'Queue', active)}
          {tab('history', 'History')}
          {tab('folder', 'Folder')}
        </nav>
        <button className="icon-btn" aria-label="Settings" title="Settings" aria-current={view === 'settings' ? 'page' : undefined} onClick={() => setView('settings')}>
          <Gear size={17} />
        </button>
      </header>
      {/* Home stays mounted so an analyzed link survives a visit to the queue. */}
      <main hidden={view !== 'home'}><Home onDownload={download} active={view === 'home'} /></main>
      {view === 'queue' && <main><Queue tasks={pending} notify={notify} onHome={() => setView('home')} /></main>}
      {view === 'history' && <main><History tasks={done} notify={notify} onHome={() => setView('home')} /></main>}
      {view === 'folder' && <main><Folder notify={notify} /></main>}
      {view === 'settings' && <main><Settings notify={notify} /></main>}
      <div className="toast-region" role="status">
        {toast && (
          <div className={`toast ${toast.bad ? 'bad' : ''}`}>
            {toast.bad ? <CircleAlert size={16} /> : <Check size={16} />}
            <span>{toast.text}</span>
            {toast.action && view !== toast.go && <button onClick={() => { setView(toast.go); setToast(null); }}>{toast.action}</button>}
          </div>
        )}
      </div>
    </div>
  );
}
