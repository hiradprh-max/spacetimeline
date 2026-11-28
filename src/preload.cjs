'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args);
contextBridge.exposeInMainWorld('timeline', {
  state: invoke('timeline:state'), addFolder: invoke('timeline:add-folder'),
  removeFolder: invoke('timeline:remove-folder'), scan: invoke('timeline:scan'),
  cancel: invoke('timeline:cancel'), settings: invoke('timeline:settings'),
  openFolder: invoke('timeline:open-folder'), exportReport: invoke('timeline:export'),
  login: invoke('timeline:login'),
  onUpdate(callback) {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('timeline:update', listener);
    return () => ipcRenderer.removeListener('timeline:update', listener);
  }
});
