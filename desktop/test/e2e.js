'use strict';
/* Drives real copies of the PC app: old-backup import, entry, sync, export and merge. */
const {_electron} = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const {Vault} = require('../vault');

const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ryu-'));
const PASS = 'correct horse battery staple', MAIL = 'test@example.invalid';
const rec = (id, seq, type, cents, extra = {}) => ({id, seq, date: '2026-09-07', type, mode: '', source: 'Cash', goalId: '', loanId: '', category: 'Test', note: '', cents, ...extra});
/* A 5.2.0-shaped ledger. Set RYU_LEDGER to test with a private one that is never committed. */
const old = process.env.RYU_LEDGER ? JSON.parse(fs.readFileSync(process.env.RYU_LEDGER))
    : {records: [rec('a', 1, 'Income', 5000000), rec('b', 2, 'Saving', 1000000), rec('c', 3, 'Spending', 250050),
        rec('d', 4, 'Other', 300000, {mode: 'Money paid', category: 'Invested in stocks'})], goals: [], budgets: []};

function oldBackup() {
    const v = new Vault(path.join(tmp, 'old'));
    const r = v.register({email: MAIL, password: PASS, name: 'Test'});
    v.save({data: old, revision: r.revision});
    const file = path.join(tmp, 'old-backup.json');
    fs.writeFileSync(file, v.backup());
    return file;
}

const errors = [];
async function start(name) {
    const app = await _electron.launch(process.env.RYU_EXE ? {executablePath: process.env.RYU_EXE, args: ['--user-data-dir=' + path.join(tmp, name)]} : {args: [root, '--user-data-dir=' + path.join(tmp, name), '--no-sandbox']});
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.waitForSelector('#authCard button');
    const pick = file => app.evaluate(({dialog}, f) => {
        dialog.showOpenDialog = async () => ({canceled: false, filePaths: [f]});
        dialog.showSaveDialog = async () => ({canceled: false, filePath: f});
    }, file);
    const state = () => page.evaluate(() => ({n: db.records.length, cash: balances(db.records).cash, saved: balances(db.records).saved}));
    const tab = async t => { await page.click('#nav [data-tab="' + t + '"]'); };
    const said = text => page.waitForFunction(t => document.querySelector('#status').textContent.includes(t), text, {timeout: 20000});
    return {app, page, pick, state, tab, said, name};
}
async function importAndLogin(d, file) {
    await d.pick(file);
    await d.page.click('#importEncrypted');
    await d.page.waitForSelector('#authForm input[name=email]');
    await d.page.fill('#authForm input[name=email]', MAIL);
    await d.page.fill('#authForm input[name=password]', PASS);
    await d.page.click('#authForm button.primary');
    await d.page.waitForSelector('#workspace:not([hidden])');
}
async function spend(d, rupees, note) {
    await d.tab('Transactions');
    await d.page.selectOption('#type', 'Spending');
    await d.page.fill('#amount', String(rupees));
    await d.page.fill('#category', 'Food');
    await d.page.fill('#note', note);
    await d.page.click('#txForm button.primary');
    await d.said('Transaction saved');
}
async function sync(host, guest) {
    await host.tab('Sync');
    await host.page.click('[data-accact="wait"]');
    await host.page.waitForSelector('[data-accact="stopSync"]');
    await guest.tab('Sync');
    await guest.page.fill('#address', '127.0.0.1');
    await guest.page.click('#syncForm button');
    await guest.said('Sync complete');
    await host.said('Sync complete');
}
const snapshot = d => d.page.evaluate(() => JSON.stringify(['records', 'goals', 'budgets', 'accounts', 'transfers']
    .map(k => db[k].map(o => JSON.stringify(Object.entries(o).sort())).sort())));

(async () => {
    const backup = oldBackup();
    const a = await start('a'), b = await start('b');
    await importAndLogin(a, backup);
    await importAndLogin(b, backup);
    const first = await a.state();
    assert.strictEqual(first.n, old.records.length);
    console.log('PASS old backup imports: ', first.n, 'entries, cash', first.cash / 100, 'saved', first.saved / 100);

    await a.tab('Accounts');
    for (const [name, kind, amount] of [['Main bank', 'Bank account', first.cash / 100 - 500], ['Pocket', 'Cash in hand', 300]]) {
        await a.page.fill('#accountForm input[name=name]', name);
        await a.page.selectOption('#accountKind', kind);
        await a.page.fill('#accountForm input[name=actual]', String(amount.toFixed(2)));
        await a.page.click('#accountForm button');
        await a.said('Account added');
        await a.page.evaluate(() => status(''));
    }
    await a.page.click('[data-accact="balance"]');
    await a.page.click('#confirmYes');
    await a.said('Balanced');
    assert.strictEqual(await a.page.evaluate(() => accountsTotal() - balances(db.records).cash), 0);
    console.log('PASS accounts and app balance');

    await spend(a, 70, 'from A');
    await spend(b, 45, 'from B');
    await sync(a, b);
    assert.strictEqual(await snapshot(a), await snapshot(b));
    let s = await a.state();
    assert.strictEqual(s.n, first.n + 3);
    console.log('PASS two-way sync: both have', s.n, 'entries, cash', s.cash / 100);

    /* Delete on one device, edit accounts on neither: the deletion must travel. */
    await b.tab('Transactions');
    const id = await b.page.evaluate(() => db.records.find(r => r.note === 'from A').id);
    await b.page.click('[data-action="deleteTx"][data-id="' + id + '"]');
    await b.page.click('#confirmYes');
    await b.said('deleted');
    await sync(b, a);
    assert.strictEqual(await snapshot(a), await snapshot(b));
    assert.strictEqual((await a.state()).n, first.n + 2);
    console.log('PASS deletion syncs and does not come back');
    await sync(a, b);
    assert.strictEqual((await a.state()).n, first.n + 2);

    const exported = path.join(tmp, 'export.json');
    await a.pick(exported);
    await a.page.click('#accountBtn');
    await a.page.click('#encryptedBackup');
    await a.said('backup saved');
    const c = await start('c');
    await importAndLogin(c, exported);
    assert.strictEqual(await snapshot(c), await snapshot(a));
    console.log('PASS encrypted export then import on a new install');

    await spend(c, 10, 'from C');
    const fromC = path.join(tmp, 'c.json');
    await c.pick(fromC);
    await c.page.click('#accountBtn');
    await c.page.click('#encryptedBackup');
    await c.said('backup saved');
    await b.pick(fromC);
    await b.tab('Sync');
    await b.page.click('[data-accact="mergeFile"]');
    await b.said('Sync complete');
    assert.strictEqual((await b.state()).n, first.n + 3);
    console.log('PASS merging an encrypted backup file');

    /* Survives a restart, and Excel export works. */
    const total = await b.state();
    await b.app.close();
    const b2 = await start('b');
    await b2.page.fill('#authForm input[name=email]', MAIL).catch(async () => { await b2.page.click('#authCard button.primary'); await b2.page.fill('#authForm input[name=email]', MAIL); });
    await b2.page.fill('#authForm input[name=password]', PASS);
    await b2.page.click('#authForm button.primary');
    await b2.page.waitForSelector('#workspace:not([hidden])');
    assert.deepStrictEqual(await b2.state(), total);
    const xlsx = path.join(tmp, 'report.xlsx');
    await b2.pick(xlsx);
    await b2.tab('Export / Backup');
    await b2.page.click('[data-action="excel"]');
    await b2.said('File saved');
    assert(fs.statSync(xlsx).size > 5000);
    console.log('PASS reopen and Excel export');

    for (const t of ['Overview', 'Goals', 'Budgets', 'Help', 'Accounts', 'Sync']) await b2.tab(t);
    if (process.env.RYU_SHOT) { await b2.tab('Accounts'); await b2.page.screenshot({path: process.env.RYU_SHOT}); }
    await Promise.all([a.app.close(), b2.app.close(), c.app.close()]);
    assert.deepStrictEqual(errors, []);
    console.log('PASS no page errors');
    fs.rmSync(tmp, {recursive: true, force: true});
})().catch(async e => { console.error('FAIL', e.message, errors); process.exit(1); });
