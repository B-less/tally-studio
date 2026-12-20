// Gives the screen picker page its list of screens and windows, and sends back the choice.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('picker', {
  list: () => ipcRenderer.invoke('picker:list'),
  choose: id => ipcRenderer.send('picker:choose', id)
});
