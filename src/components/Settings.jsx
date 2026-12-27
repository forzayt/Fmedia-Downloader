import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

const BROWSERS = [['', 'Off'], ['firefox', 'Firefox'], ['chrome', 'Chrome'], ['edge', 'Edge'], ['brave', 'Brave'], ['opera', 'Opera'], ['vivaldi', 'Vivaldi']];

export default function Settings({ notify }) {
  const [settings, setSettings] = useState(null);
  const [version, setVersion] = useState();
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    window.fd.settings().then(setSettings);
    window.fd.engineVersion().then(setVersion);
  }, []);
  if (!settings) return null;

  const change = async (patch) => setSettings(await window.fd.setSettings(patch));

  async function update() {
    setUpdating(true);
    const r = await window.fd.updateEngine();
    setUpdating(false);
    if (r.error) return notify(r.error, { bad: true });
    setVersion(r.version);
    notify(r.version === r.before ? 'yt-dlp is already up to date' : `yt-dlp updated to ${r.version}`);
  }

  return (
    <div className="page narrow">
      <div className="page-head"><h1>Settings</h1></div>
      <div className="setting">
        <div><h2>Simultaneous downloads</h2><p>Others wait in the queue.</p></div>
        <div className="segments" role="group" aria-label="Simultaneous downloads">
          {[1, 2, 3, 4, 6].map((n) => <button key={n} aria-pressed={settings.concurrency === n} onClick={() => change({ concurrency: n })}>{n}</button>)}
        </div>
      </div>
      <div className="setting">
        <div>
          <h2><label htmlFor="cookies">Use sign-in from browser</label></h2>
          <p>For media only your account can see. yt-dlp reads that browser’s cookies on this computer and sends them only to the site you download from. Firefox is the most reliable; Chrome and Edge often block this on Windows.</p>
        </div>
        <select id="cookies" value={settings.cookies} onChange={(e) => change({ cookies: e.target.value })}>
          {BROWSERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div className="setting">
        <div>
          <h2>yt-dlp {version && <span className="version">{version}</span>}</h2>
          <p>{version === null ? 'Could not be started. It may be missing or blocked by antivirus software.' : 'Sites change often. If links stop working, update this first.'}</p>
        </div>
        <button className="btn" disabled={updating} onClick={update}><RefreshCw size={14} className={updating ? 'spin' : ''} />{updating ? 'Updating…' : 'Update'}</button>
      </div>
      <p className="fine">Links, history and settings stay on this computer. Download only media you have the right to save.</p>
    </div>
  );
}
