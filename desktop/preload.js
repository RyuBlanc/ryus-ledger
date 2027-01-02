'use strict';
const {contextBridge, ipcRenderer} = require('electron');

const call = async (method, args) => {
    const r = await ipcRenderer.invoke('ledger', method, args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
};
const api = Object.fromEntries(['register', 'login', 'recover', 'change', 'rotate', 'save', 'lock', 'encryptedBackup',
    'importAccount', 'mergeBackup', 'saveFile', 'syncInfo', 'syncWait', 'syncReply', 'syncConnect', 'syncStop',
    'listAccounts', 'switchAccount', 'shareBackup', 'firstRun', 'autoSet', 'autoPoll', 'autoConnect', 'autoReply'].map(m => [m, a => call(m, a)]));
api.lockKeepQuick = api.forgetDevice = () => call('lock');
api.quickStatus = async () => ({enabled: false, available: false, email: ''});
api.touch = async () => undefined;
contextBridge.exposeInMainWorld('desktop', api);
