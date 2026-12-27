'use strict';
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('./engine');
const { Store } = require('./store');
const { Downloads } = require('./downloads');
const { isWebUrl } = require('./args');

const DEV_URL = !app.isPackaged && process.env.FD_DEV_URL;
const BROWSERS = ['', 'firefox', 'chrome', 'edge', 'brave', 'opera', 'vivaldi'];
let win;
let settings;
let downloads;

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 780,
    minHeight: 560,
    show: false,
    backgroundColor: '#121315',
    title: 'FDOWNLOADER',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#121315', symbolColor: '#a3a6ad', height: 48 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  win.once('ready-to-show', () => win.maximize()); // also shows the window
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

function isFolder(dir) {
  try {
    return Boolean(dir) && fs.statSync(dir).isDirectory();
  } catch {
    return false; // deleted, or on a disconnected drive
  }
}

async function pickFolder(title, buttonLabel, start) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title,
    buttonLabel,
    defaultPath: isFolder(start) ? start : app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
  });
  return canceled ? null : filePaths[0] || null;
}

const folderState = () => ({ path: settings.data.downloadDir, missing: Boolean(settings.data.downloadDir) && !isFolder(settings.data.downloadDir) });

function registerIpc() {
  const handle = (channel, fn) => ipcMain.handle(channel, (_e, ...args) => fn(...args));

  handle('probe', (url) => (isWebUrl(url) ? engine.probe(url, settings.data) : { error: 'Enter a full web address, such as https://example.com/video.' }));
  handle('probe:cancel', () => engine.cancelProbe());
  handle('clipboard:read', () => clipboard.readText().trim());

  handle('download', async (requests) => {
    if (!Array.isArray(requests) || !requests.length) return { added: 0 };
    // The saved folder wins; without one, or if it is gone, ask.
    let dir = settings.data.downloadDir;
    if (!isFolder(dir)) {
      dir = await pickFolder('Choose where to save', 'Save here', settings.data.lastDir);
      if (!dir) return { added: 0 };
      settings.data.lastDir = dir;
      settings.save();
    }
    try {
      downloads.add(requests, dir);
      return { added: requests.length };
    } catch (e) {
      return { added: 0, error: e.message };
    }
  });

  handle('tasks', () => downloads.tasks);
  for (const name of ['pause', 'resume', 'remove', 'move', 'pauseAll', 'resumeAll', 'clearHistory']) {
    handle(`tasks:${name}`, async (...args) => void (await downloads[name](...args)));
  }

  // Files are addressed by task, never by a path from the interface.
  handle('file:open', async (id) => {
    const file = downloads.find(id)?.file;
    if (!file || !fs.existsSync(file)) return 'This file was moved or deleted.';
    return (await shell.openPath(file)) || null;
  });
  handle('file:reveal', (id) => {
    const task = downloads.find(id);
    if (task?.file && fs.existsSync(task.file)) shell.showItemInFolder(task.file);
    else if (task && fs.existsSync(task.dir)) shell.openPath(task.dir);
    else return 'This folder was moved or deleted.';
    return null;
  });
  handle('page:open', (url) => void (isWebUrl(url) && shell.openExternal(url)));

  handle('folder', folderState);
  handle('folder:choose', async () => {
    const dir = await pickFolder('Choose your download folder', 'Use this folder', settings.data.downloadDir || settings.data.lastDir);
    if (!dir) return null;
    settings.data.downloadDir = dir;
    settings.flush();
    return folderState();
  });
  handle('folder:clear', () => {
    settings.data.downloadDir = null;
    settings.flush();
    return folderState();
  });
  handle('folder:open', async () => (isFolder(settings.data.downloadDir) ? (await shell.openPath(settings.data.downloadDir)) || null : 'This folder was moved or deleted.'));

  handle('settings', () => settings.data);
  handle('settings:set', (patch) => {
    if (Number.isInteger(patch.concurrency)) settings.data.concurrency = Math.min(Math.max(patch.concurrency, 1), 6);
    if (BROWSERS.includes(patch.cookies)) settings.data.cookies = patch.cookies;
    settings.save();
    downloads.pump();
    return settings.data;
  });
  handle('engine:version', () => engine.ytDlp().then((e) => e.version, () => null));
  handle('engine:update', async () => {
    if (downloads.jobs.size) return { error: 'Wait for active downloads to finish, or pause them first.' };
    return engine.update().catch((e) => ({ error: e.message }));
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('com.fdownloader.app');
    nativeTheme.themeSource = 'dark';
    const file = (name) => path.join(app.getPath('userData'), name);
    settings = new Store(file('settings.json'), { concurrency: 2, cookies: '', lastDir: null, downloadDir: null });
    downloads = new Downloads(new Store(file('downloads.json'), { tasks: [] }), settings, (tasks) => {
      if (win && !win.isDestroyed()) {
        win.webContents.send('tasks', tasks);
        const running = tasks.filter((t) => t.status === 'running');
        const mean = running.reduce((n, t) => n + (t.progress || 0), 0) / running.length;
        win.setProgressBar(running.length ? Math.max(mean, 0.01) : -1);
      }
    });
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    registerIpc();
    createWindow();
    engine.ytDlp().catch(() => {}); // warm up, so the first link is analyzed sooner
    app.on('activate', () => BrowserWindow.getAllWindows().length || createWindow());
  });
  app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit());
  app.on('before-quit', () => {
    engine.cancelProbe();
    downloads?.shutdown();
    settings?.flush();
  });
}
