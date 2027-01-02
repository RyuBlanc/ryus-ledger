'use strict';
const {app, BrowserWindow, dialog, ipcMain, powerMonitor, Menu, session, shell} = require('electron');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const {Vault} = require('./vault'), {Sync} = require('./sync'), {AutoSync} = require('./autosync');

let win, vault, sync, auto, selected = '';

const readPicked = async () => {
    const r = await dialog.showOpenDialog(win, {properties: ['openFile'], filters: [{name: 'Encrypted account', extensions: ['json']}]});
    if (r.canceled || !r.filePaths[0]) return null;
    if (fs.statSync(r.filePaths[0]).size > 25e6) throw Error('File exceeds size limit.');
    return fs.readFileSync(r.filePaths[0], 'utf8');
};
const writePicked = async (name, bytes) => {
    const r = await dialog.showSaveDialog(win, {defaultPath: name});
    if (r.canceled || !r.filePath) return '';
    fs.writeFileSync(r.filePath, bytes);
    return r.filePath;
};
const opened = result => { selected = result.email; return result; };

/* Automatic sync is switched on per account, and this install has a random name of its own. */
const autoFile = () => path.join(app.getPath('userData'), 'auto-sync.json');
const autoPrefs = () => { try { return JSON.parse(fs.readFileSync(autoFile(), 'utf8')); } catch { return {}; } };
const autoOn = () => Boolean(vault.session && autoPrefs().on?.[vault.session.email]);

const actions = {
    register: a => opened(vault.register(a)), login: a => opened(vault.login(a)), recover: a => vault.recover(a),
    change: a => vault.change(a), rotate: a => vault.rotate(a), save: a => vault.save(a),
    lock: () => { sync.stop(); auto.stop(); vault.lock(); return true; },
    encryptedBackup: async () => Boolean(await writePicked('Ryus_Ledger_Encrypted_Account.json', vault.backup())),
    /* A PC has no share sheet: save the locked file and show it in its folder. */
    shareBackup: async () => { const file = await writePicked('Ryus_Ledger_Encrypted_Account.json', vault.backup()); if (file) shell.showItemInFolder(file); return Boolean(file); },
    listAccounts: () => ({accounts: vault.list().map(a => ({...a, quick: false})), selected}),
    switchAccount: a => { actions.lock(); selected = String(a?.email ?? '').slice(0, 254); return true; },
    firstRun: () => { const mark = path.join(app.getPath('userData'), 'guide-shown'); if (fs.existsSync(mark)) return false; fs.writeFileSync(mark, '1'); return true; },
    importAccount: async () => { const t = await readPicked(); return t === null ? false : vault.restore(t); },
    mergeBackup: async () => { const t = await readPicked(); return t === null ? false : vault.mergeSource(t); },
    saveFile: async a => Boolean(await writePicked(String(a.name).replace(/[^A-Za-z0-9._-]/g, '_'), Buffer.from(a.bytes))),
    syncInfo: () => Sync.addresses(), syncWait: () => sync.wait(), syncReply: a => sync.reply(a.data),
    syncConnect: a => sync.connect(a.address, a.data), syncStop: () => { sync.stop(); return true; },
    autoSet: a => {
        vault.need();
        const prefs = autoPrefs();
        prefs.on = {...prefs.on, [vault.session.email]: Boolean(a?.on)};
        fs.writeFileSync(autoFile(), JSON.stringify(prefs));
        if (!a?.on) auto.stop();
        return true;
    },
    autoPoll: async a => autoOn() ? {on: true, ...await auto.poll(String(a?.state))} : {on: false},
    autoConnect: a => auto.connect(a.address, a.data),
    autoReply: a => auto.reply(a.data)
};

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
    vault = new Vault(path.join(app.getPath('userData'), 'accounts'));
    sync = new Sync(vault);
    const prefs = autoPrefs();
    if (!prefs.device) fs.writeFileSync(autoFile(), JSON.stringify({...prefs, device: crypto.randomBytes(8).toString('hex')}));
    /* The two variables are for the tests, which run two copies on one computer. */
    auto = new AutoSync(vault, autoPrefs().device, {port: Number(process.env.RYU_SYNC_UDP) || undefined, targets: process.env.RYU_SYNC_TARGET?.split(',')});
    ipcMain.handle('ledger', async (event, method, args) => {
        if (event.senderFrame !== win.webContents.mainFrame || !Object.hasOwn(actions, method)) return {ok: false, error: 'Unsupported operation.'};
        try { return {ok: true, value: await actions[method](args)}; }
        catch (error) { return {ok: false, error: error.message}; }
    });
    Menu.setApplicationMenu(null);
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setSpellCheckerDictionaryDownloadURL('file:///nowhere/');
    win = new BrowserWindow({width: 1280, height: 860, backgroundColor: '#0b101b', title: 'Ryu’s Ledger',
        webPreferences: {preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false}});
    win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
    /* Reloading the same screen is how Sign out and account switching clear it; nothing else may load. */
    win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); });
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));

    /* Lock on screen lock, sleep or 15 idle minutes. */
    const lock = () => { if (vault.session) { actions.lock(); win.reload(); } };
    powerMonitor.on('lock-screen', lock);
    powerMonitor.on('suspend', lock);
    setInterval(() => { if (powerMonitor.getSystemIdleTime() > 900) lock(); }, 30000);
});
app.on('second-instance', () => { win?.restore(); win?.focus(); });
app.on('window-all-closed', () => app.quit());
