'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('fd', {
  platform: process.platform,
  probe: call('probe'),
  cancelProbe: call('probe:cancel'),
  readClipboard: call('clipboard:read'),
  download: call('download'),
  tasks: call('tasks'),
  onTasks: (fn) => {
    const listener = (_e, tasks) => fn(tasks);
    ipcRenderer.on('tasks', listener);
    return () => ipcRenderer.removeListener('tasks', listener);
  },
  pause: call('tasks:pause'),
  resume: call('tasks:resume'),
  remove: call('tasks:remove'),
  move: call('tasks:move'),
  pauseAll: call('tasks:pauseAll'),
  resumeAll: call('tasks:resumeAll'),
  clearHistory: call('tasks:clearHistory'),
  openFile: call('file:open'),
  revealFile: call('file:reveal'),
  openPage: call('page:open'),
  folder: call('folder'),
  chooseFolder: call('folder:choose'),
  clearFolder: call('folder:clear'),
  openFolder: call('folder:open'),
  settings: call('settings'),
  setSettings: call('settings:set'),
  engineVersion: call('engine:version'),
  updateEngine: call('engine:update'),
});
