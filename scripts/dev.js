'use strict';
// Waits for the Vite dev server, then opens the app against it.
const { spawn } = require('node:child_process');
const electron = require('electron');
const url = 'http://localhost:5178';

(async () => {
  while (!(await fetch(url).then((r) => r.ok, () => false))) await new Promise((r) => setTimeout(r, 200));
  spawn(electron, ['.'], { stdio: 'inherit', env: { ...process.env, FD_DEV_URL: url } }).on('close', (code) => process.exit(code ?? 0));
})();
