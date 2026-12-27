import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CircleAlert, ClipboardPaste, Link2, X } from 'lucide-react';
import { toUrl } from '../format.js';
import Media from './Media.jsx';
import Playlist from './Playlist.jsx';

export default function Home({ onDownload, active }) {
  const [text, setText] = useState('');
  const [state, setState] = useState({ phase: 'idle' });
  const [list, setList] = useState(null); // the playlist to return to
  const input = useRef();
  const run = useRef(0);

  useEffect(() => {
    if (active) input.current?.focus();
  }, [active]);

  async function load(url, playlistItem) {
    const id = ++run.current;
    setState({ phase: 'loading', url });
    if (!playlistItem) setList(null);
    const { result, error, cancelled } = await window.fd.probe(url);
    if (id !== run.current || cancelled) return;
    setState(result ? { phase: 'ready', result } : { phase: 'error', error });
  }

  function analyze(value) {
    const url = toUrl(value);
    if (url) return load(url);
    if (value.trim()) {
      run.current++;
      window.fd.cancelProbe();
      setState({ phase: 'error', error: 'That does not look like a web address. Paste the full link to a page or file.' });
    }
  }

  function reset() {
    run.current++;
    window.fd.cancelProbe();
    setText('');
    setList(null);
    setState({ phase: 'idle' });
    input.current?.focus();
  }

  async function paste() {
    const clip = await window.fd.readClipboard();
    if (!clip) return input.current?.focus();
    setText(clip);
    analyze(clip);
  }

  function openEntry(entry) {
    setList(state.result);
    if (entry.item) setState({ phase: 'ready', result: entry.item });
    else load(entry.url, true);
  }

  function back() {
    run.current++;
    window.fd.cancelProbe();
    setState({ phase: 'ready', result: list });
    setList(null);
  }

  const { phase, result } = state;
  const compact = phase === 'ready' || list;

  return (
    <div
      className={`home ${compact ? 'compact' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const dropped = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text');
        if (dropped) {
          setText(dropped);
          analyze(dropped);
        }
      }}
    >
      <div className="hero">
        {!compact && <h1>Paste a link. Keep the media.</h1>}
        <form
          className={`url-bar ${phase === 'loading' ? 'busy' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            analyze(text);
          }}
        >
          <Link2 size={18} className="lead" />
          <input
            ref={input}
            value={text}
            spellCheck={false}
            autoComplete="off"
            aria-label="Media link"
            placeholder="Video, playlist, audio or image link"
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            onPaste={(e) => {
              const clip = e.clipboardData.getData('text').trim();
              // A pasted link replaces the old one and is analyzed straight away.
              if (toUrl(clip)) {
                e.preventDefault();
                setText(clip);
                analyze(clip);
              }
            }}
          />
          {text ? (
            <>
              <button type="button" className="icon-btn" aria-label="Clear link" title="Clear" onClick={reset}><X size={16} /></button>
              <button type="submit" className="btn primary square" aria-label="Analyze link" title="Analyze" disabled={phase === 'loading'}><ArrowRight size={18} /></button>
            </>
          ) : (
            <button type="button" className="btn" onClick={paste}><ClipboardPaste size={15} />Paste</button>
          )}
        </form>
        <div className="hero-note" aria-live="polite">
          {phase === 'loading' && (
            <span>
              Reading {new URL(state.url).hostname.replace(/^www\./, '')}…
              <button className="link" onClick={list ? back : reset}>Cancel</button>
            </span>
          )}
          {phase === 'error' && (
            <span className="error">
              <CircleAlert size={15} />
              {state.error}
              {list && <button className="link" onClick={back}>Back to playlist</button>}
            </span>
          )}
          {phase === 'idle' && <span>Works with YouTube, Vimeo, SoundCloud, Reddit and over a thousand other sites.</span>}
        </div>
      </div>

      {phase === 'ready' && list && (
        <button className="back" onClick={back}><ArrowLeft size={15} />{list.title}</button>
      )}
      {phase === 'ready' && result.type === 'item' && <Media key={result.url + result.title} item={result} onDownload={onDownload} />}
      {phase === 'ready' && result.type === 'playlist' && <Playlist key={result.url} list={result} onDownload={onDownload} onOpen={openEntry} />}
    </div>
  );
}
