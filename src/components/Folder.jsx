import { useEffect, useState } from 'react';
import { Folder as FolderIcon, FolderOpen } from 'lucide-react';

export default function Folder({ notify }) {
  const [folder, setFolder] = useState(null); // { path, missing }

  useEffect(() => {
    window.fd.folder().then(setFolder);
  }, []);
  if (!folder) return null;

  async function choose() {
    const next = await window.fd.chooseFolder();
    if (!next) return; // picker was cancelled
    setFolder(next);
    notify('Download folder saved');
  }

  async function open() {
    const problem = await window.fd.openFolder();
    if (problem) notify(problem, { bad: true });
  }

  return (
    <div className="page narrow">
      <div className="page-head"><h1>Folder</h1></div>
      <div className="folder-card">
        <FolderIcon size={22} strokeWidth={1.6} />
        <div>
          <h2>{folder.path || 'No folder chosen'}</h2>
          <p className={folder.missing ? 'bad' : undefined}>
            {folder.missing
              ? 'This folder is missing or its drive is disconnected. You will be asked where to save until it is back.'
              : folder.path
                ? 'Every download is saved here automatically.'
                : 'You are asked where to save before each download.'}
          </p>
        </div>
      </div>
      <div className="folder-actions">
        <button className="btn primary" onClick={choose}>{folder.path ? 'Change folder' : 'Choose folder'}</button>
        {folder.path && !folder.missing && <button className="btn" onClick={open}><FolderOpen size={15} />Open</button>}
        {folder.path && <button className="btn" onClick={async () => setFolder(await window.fd.clearFolder())}>Ask every time</button>}
      </div>
    </div>
  );
}
