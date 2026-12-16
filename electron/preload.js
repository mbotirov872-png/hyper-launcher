const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  // Window controls
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close'),

  // State & System
  getState: () => ipcRenderer.invoke('state:get'),
  saveState: (nextState) => ipcRenderer.invoke('state:save', nextState),
  getSystemInfo: () => ipcRenderer.invoke('system:info'),

  // File pickers & Explorer
  pickFile: (options) => ipcRenderer.invoke('dialog:pickFile', options),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  syncPortal: (payload) => ipcRenderer.invoke('portal:sync', payload),
  spendPortalCoins: (payload) => ipcRenderer.invoke('portal:spend', payload),
  redeemPortalPromo: (payload) => ipcRenderer.invoke('portal:promo', payload),

  // Minecraft Versions & Launch
  getVersions: () => ipcRenderer.invoke('mc:versions'),
  detectJava: () => ipcRenderer.invoke('mc:detectJava'),
  launchGame: (payload) => ipcRenderer.invoke('mc:launch', payload),
  killGame: () => ipcRenderer.invoke('mc:kill'),

  // Mods & Profile folders
  searchMods: (params) => ipcRenderer.invoke('mods:search', params),
  installMod: (params) => ipcRenderer.invoke('mods:install', params),
  listProfileMods: (params) => ipcRenderer.invoke('mods:list', params),
  toggleMod: (params) => ipcRenderer.invoke('mods:toggle', params),
  deleteMod: (params) => ipcRenderer.invoke('mods:delete', params),
  openProfileFolder: (params) => ipcRenderer.invoke('mods:openFolder', params),
  inspectMod: (params) => ipcRenderer.invoke('mods:inspect', params),
  importJarMod: (params) => ipcRenderer.invoke('mods:importJar', params),
  importDotMinecraft: (params) => ipcRenderer.invoke('mods:importDotMinecraft', params),

  // PvP HUD Config
  savePvpConfig: (params) => ipcRenderer.invoke('pvp:saveConfig', params),
  getPvpConfig: (params) => ipcRenderer.invoke('pvp:getConfig', params),

  // Server Pinger & Skins & Cosmetics Sync
  pingServer: (host, port) => ipcRenderer.invoke('server:ping', { host, port }),
  importSkinInput: (input) => ipcRenderer.invoke('skins:import', { input }),
  fetchCachedSkin: (params) => ipcRenderer.invoke('skins:fetchCached', params),
  syncCosmeticsToGame: () => ipcRenderer.invoke('cosmetics:syncToGame'),

  // Event listeners
  onProgress: (cb) => {
    const handler = (_, data) => cb(data);
    ipcRenderer.on('mc:progress', handler);
    return () => ipcRenderer.removeListener('mc:progress', handler);
  },
  onLog: (cb) => {
    const handler = (_, line) => cb(line);
    ipcRenderer.on('mc:log', handler);
    return () => ipcRenderer.removeListener('mc:log', handler);
  },
  onStatus: (cb) => {
    const handler = (_, status) => cb(status);
    ipcRenderer.on('mc:status', handler);
    return () => ipcRenderer.removeListener('mc:status', handler);
  },
  onClose: (cb) => {
    const handler = (_, code) => cb(code);
    ipcRenderer.on('mc:close', handler);
    return () => ipcRenderer.removeListener('mc:close', handler);
  }
});
