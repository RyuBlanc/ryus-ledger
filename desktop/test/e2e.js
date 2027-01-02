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
/* Copies on one computer cannot broadcast to each other, so a and b are told where the other listens. */
const NEAR = {a: {RYU_SYNC_UDP: '47801', RYU_SYNC_TARGET: '127.0.0.1:47802'}, b: {RYU_SYNC_UDP: '47802', RYU_SYNC_TARGET: '127.0.0.1:47801'}};
async function until(what, check, ms = 60000) {
    for (const end = Date.now() + ms; Date.now() < end;) {
        if (await check()) return;
        await new Promise(done => setTimeout(done, 400));
    }
    throw Error('Timed out waiting for ' + what);
}
async function start(name) {
    const env = {...process.env, ...NEAR[name]};
    const app = await _electron.launch(process.env.RYU_EXE ? {executablePath: process.env.RYU_EXE, args: ['--user-data-dir=' + path.join(tmp, name)], env} : {args: [root, '--user-data-dir=' + path.join(tmp, name), '--no-sandbox'], env});
    const page = await app.firstWindow();
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    await page.waitForSelector('#authCard button');
    const pick = file => app.evaluate(({dialog}, f) => {
        dialog.showOpenDialog = async () => ({canceled: false, filePaths: [f]});
        dialog.showSaveDialog = async () => ({canceled: false, filePath: f});
    }, file);
    await app.evaluate(({shell}) => { shell.showItemInFolder = () => {}; });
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
async function register(d, email, name) {
    if (await d.page.isVisible('#authRegister')) await d.page.click('#authRegister');
    await d.page.fill('#authForm input[name=name]', name);
    await d.page.fill('#authForm input[name=email]', email);
    await d.page.fill('#authForm input[name=password]', PASS);
    await d.page.fill('#authForm input[name=confirmPassword]', PASS);
    await d.page.click('#authForm button.primary');
    await d.page.waitForSelector('#keySaved', {timeout: 30000});
    await d.page.check('#keySaved');
    await d.page.click('#finishRecovery');
    await d.page.waitForSelector('#workspace:not([hidden])');
}
/* Opens a page with all its folded sections showing, then fills and sends one of its forms. */
async function send(d, page, form, values, said) {
    await d.tab(page);
    await d.page.evaluate(() => { status(''); document.querySelectorAll('#view details').forEach(x => { x.open = true; }); });
    for (const [name, value] of Object.entries(values)) {
        const field = d.page.locator(form + ' [name="' + name + '"]');
        if (await field.evaluate(el => el.tagName === 'SELECT')) await field.selectOption({label: value});
        else await field.fill(value);
    }
    await d.page.click(form + ' button.primary');
    await d.said(said);
}
async function addEntry(d, type, values, said = 'Transaction saved') {
    await d.tab('Transactions');
    await d.page.evaluate(() => status(''));
    await d.page.click('[data-design="type"][data-value="' + type + '"]');
    await d.page.evaluate(() => document.querySelectorAll('#view details').forEach(x => { x.open = true; }));
    for (const [id, value] of Object.entries(values)) {
        const field = d.page.locator('#' + id);
        if (await field.evaluate(el => el.tagName === 'SELECT')) await field.selectOption({label: value});
        else await field.fill(value);
    }
    await d.page.click('#txForm button.primary');
    await d.said(said);
}
async function spend(d, rupees, note) {
    await d.tab('Transactions');
    await d.page.click('[data-design="type"][data-value="Spending"]');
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
    await b.tab('History');
    await b.page.click('summary[data-id="' + id + '"]');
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

    /* Automatic sync: switched on, the two copies bring each other up to date with no further steps. */
    const same = async () => await snapshot(a) === await snapshot(b);
    const has = (d, note) => d.page.evaluate(n => db.records.some(r => r.note === n), note);
    /* An exchange that goes unanswered is held for 45 s and tried again 12 s later, so a step can take over
       a minute. If one is slow, say what either side reported, so the cause can be seen in the log. */
    const synced = async (what, check) => {
        const started = Date.now(), troubles = new Set();
        await until(what, async () => {
            for (const d of [a, b]) {
                const problem = await d.page.evaluate(() => autoNow.problem);
                if (problem) troubles.add(d.name + ': ' + problem);
            }
            return check();
        }, 150000).catch(error => { throw Error(error.message + ' ' + JSON.stringify([...troubles])); });
        const seconds = Math.round((Date.now() - started) / 1000);
        if (seconds > 30) console.log('SLOW', what, seconds + ' s', JSON.stringify([...troubles]));
    };
    for (const d of [a, b]) {
        await d.tab('Sync');
        assert.strictEqual(await d.page.textContent('#autoState'), 'Off on this device.');
        await d.page.click('#autoToggle');
    }
    await synced('the first automatic sync', same);
    assert.strictEqual((await a.state()).n, first.n + 3);
    await until('the screen to say so', async () => (await a.page.textContent('#autoState')).startsWith('Up to date with 1 other device.'));
    await spend(a, 5, 'auto from A');
    await synced('a new entry to reach B', () => has(b, 'auto from A'));

    /* What is half typed on B stays while A's entry arrives. */
    await b.tab('Transactions');
    await b.page.click('[data-design="type"][data-value="Spending"]');
    await b.page.fill('#amount', '321');
    await b.page.fill('#note', 'half ty');
    await b.page.focus('#note');
    await spend(a, 6, 'while B types');
    await synced('the entry to arrive while typing', () => has(b, 'while B types'));
    await b.page.keyboard.type('ped');
    assert.deepStrictEqual([await b.page.inputValue('#amount'), await b.page.inputValue('#note')], ['321', 'half typed']);

    await b.tab('History');
    const gone = await b.page.evaluate(() => db.records.find(r => r.note === 'auto from A').id);
    await b.page.click('summary[data-id="' + gone + '"]');
    await b.page.click('[data-action="deleteTx"][data-id="' + gone + '"]');
    await b.page.click('#confirmYes');
    await synced('the deletion to reach A', async () => !await has(a, 'auto from A'));

    await Promise.all([spend(a, 8, 'both at once A'), spend(b, 9, 'both at once B')]);
    await synced('changes made on both at once', same);
    assert(await has(a, 'both at once B') && await has(b, 'both at once A'));
    assert.strictEqual((await a.state()).cash, (await b.state()).cash);

    /* Once in step, nothing more is written. */
    await new Promise(done => setTimeout(done, 7000));
    const quiet = await Promise.all([a, b].map(d => d.page.evaluate(() => revision)));
    await new Promise(done => setTimeout(done, 10000));
    assert.deepStrictEqual(await Promise.all([a, b].map(d => d.page.evaluate(() => revision))), quiet);
    for (const d of [a, b]) {
        await d.tab('Sync');
        await d.page.click('#autoToggle');
        await until('automatic sync to switch off', async () => await d.page.textContent('#autoState') === 'Off on this device.');
    }
    console.log('PASS automatic sync: new, deleted and simultaneous changes, typing kept, then quiet');

    /* Quick add from a category chip, then search for it and change the amount. */
    await c.tab('Transactions');
    await c.page.click('[data-design="type"][data-value="Spending"]');
    await c.page.click('[data-design="category"][data-value="Food"]');
    await c.page.fill('#amount', '12');
    await c.page.fill('#note', 'chip entry');
    await c.page.click('#txForm button.primary');
    await c.said('Transaction saved');
    const chipId = await c.page.evaluate(() => db.records.find(r => r.note === 'chip entry').id);
    await c.tab('History');
    await c.page.fill('#searchForm input[name=query]', 'chip entry');
    await c.page.click('#searchForm button.primary');
    assert.strictEqual(await c.page.locator('details.entry').count(), 1);
    await c.page.click('summary[data-id="' + chipId + '"]');
    await c.page.click('[data-action="editTx"][data-id="' + chipId + '"]');
    await c.page.waitForSelector('#txForm');
    await c.page.fill('#amount', '15');
    await c.page.click('#txForm button.primary');
    await c.said('Transaction saved');
    assert.strictEqual(await c.page.textContent('#title'), 'History');
    assert.strictEqual(await c.page.evaluate(i => db.records.find(r => r.id === i).cents, chipId), 1500);
    console.log('PASS quick add, history search and edit');

    /* Planner: a reminder to tick, and a repeating payment recorded from the list. */
    await c.tab('Planner');
    await c.page.fill('#planName', 'Call the bank');
    await c.page.selectOption('#planFreq', 'month');
    await c.page.click('#planForm button.primary');
    await c.said('Added to the list');
    await c.page.fill('#planName', 'Rent');
    await c.page.fill('#planAmount', '100');
    await c.page.selectOption('#planType', 'Spending');
    await c.page.fill('#planCategory', 'Home');
    await c.page.click('#planForm button.primary');
    await c.said('Added to the list');
    const before = await c.state();
    await c.page.click('.check[aria-label="Call the bank done"]');
    await c.said('marked done');
    assert.deepStrictEqual([(await c.state()).n, (await c.state()).cash], [before.n, before.cash]);
    await c.page.click('[data-plan="record"]');
    await c.page.waitForSelector('#txForm');
    assert.strictEqual(await c.page.inputValue('#amount'), '100.00');
    await c.page.click('#txForm button.primary');
    await c.said('Recorded and ticked off');
    assert.strictEqual((await c.state()).n, before.n + 1);
    assert.strictEqual((await c.state()).cash, before.cash - 10000);
    assert.strictEqual(await c.page.locator('.task.done').count(), 2);
    assert.strictEqual(await c.page.locator('[data-plan="record"]').count(), 0);
    /* Next month starts unticked; unticking keeps the entry. */
    await c.page.click('[data-plan="step"][data-value="1"]');
    assert.strictEqual(await c.page.locator('.task').count(), 2);
    assert.strictEqual(await c.page.locator('.task.done').count(), 0);
    await c.page.click('[data-plan="step"][data-value="-1"]');
    await c.page.click('.check[aria-label="Rent done"]');
    await c.said('stays in History');
    assert.strictEqual((await c.state()).n, before.n + 1);
    /* Recording the same period twice is refused. */
    await c.page.click('[data-plan="record"]');
    await c.said('already recorded');
    await c.page.click('.check[aria-label="Rent done"]');
    await c.said('marked done');
    for (const view of ['day', 'year', 'month']) await c.page.click('[data-plan="view"][data-value="' + view + '"]');
    console.log('PASS planner: ticks, repeating entry recorded once, periods separate');

    /* A second account on the same install: add it, switch back and forth, share the file. */
    const SECOND = 'second@example.invalid';
    await c.page.click('#accountBtn');
    const shared = path.join(tmp, 'shared.json');
    await c.pick(shared);
    await c.page.click('#shareBackup');
    await c.said('ready to share');
    assert.strictEqual(JSON.parse(fs.readFileSync(shared, 'utf8')).email, MAIL);
    await c.page.click('[data-design="addAccount"]');
    await c.page.waitForSelector('#authRegister');
    await c.page.click('#authRegister');
    await c.page.fill('#authForm input[name=name]', 'Second');
    await c.page.fill('#authForm input[name=email]', SECOND);
    await c.page.fill('#authForm input[name=password]', PASS);
    await c.page.fill('#authForm input[name=confirmPassword]', PASS);
    await c.page.click('#authForm button.primary');
    await c.page.waitForSelector('#keySaved', {timeout: 30000});
    await c.page.check('#keySaved');
    await c.page.click('#finishRecovery');
    await c.page.waitForSelector('#workspace:not([hidden])');
    assert.strictEqual((await c.state()).n, 0);
    await c.page.click('#accountBtn');
    await c.page.click('[data-design="switch"][data-value="' + MAIL + '"]');
    await c.page.waitForSelector('.who [data-value="' + SECOND + '"]');
    assert.strictEqual(await c.page.inputValue('#authForm input[name=email]'), MAIL);
    await c.page.fill('#authForm input[name=password]', PASS);
    await c.page.click('#authForm button.primary');
    await c.page.waitForSelector('#workspace:not([hidden])');
    assert.strictEqual(await c.page.evaluate(() => accountEmail), MAIL);
    assert((await c.state()).n > first.n);
    assert.deepStrictEqual(await c.page.evaluate(() => [db.plans.length, db.ticks.length]), [2, 2]);
    console.log('PASS second account, switching and sharing');

    await c.page.click('#lockBtn');
    await c.page.waitForSelector('.who');
    assert.strictEqual(await c.page.isVisible('#workspace'), false);
    console.log('PASS lock clears the screen');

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

    for (const t of ['Overview', 'Planner', 'History', 'Transactions', 'Goals', 'Budgets', 'Reports', 'Guide', 'Help', 'Account', 'Accounts', 'Sync', 'Debts', 'Worth', 'Calc']) await b2.tab(t);
    await b2.tab('Guide');
    await b2.page.click('.guide [data-tab="Budgets"]');
    assert.strictEqual(await b2.page.textContent('#title'), 'Budgets');
    if (process.env.RYU_SHOT) { await b2.tab('Accounts'); await b2.page.screenshot({path: process.env.RYU_SHOT}); }

    /* Cards and loans: cash, bank, card and loan figures must agree after every step. */
    const d = await start('d');
    await register(d, MAIL, 'Cards');
    const figures = () => d.page.evaluate(() => ({cash: balances(db.records).cash, bank: accountsTotal(), due: cardDues(db), loan: debtsLeft(db)}));
    const expect = async (cash, due, loan) => assert.deepStrictEqual(await figures(), {cash, bank: cash, due, loan});
    await addEntry(d, 'Other', {mode: 'Opening balance', amount: '10000', category: 'Opening'});
    await send(d, 'Accounts', '#accountForm', {name: 'Main bank', actual: '10000'}, 'Account added');
    await send(d, 'Debts', 'form[data-debt="addCard"]', {cardName: 'Test card', cardOwed: '500', cardLimit: '50000', cardDay: '5'}, 'Card added');
    await expect(1000000, 50000, 0);

    await d.tab('Transactions');
    await d.page.click('[data-design="type"][data-value="Spending"]');
    const note = () => d.page.locator('#txForm .actions + p.fine').textContent();
    await d.page.selectOption('#accountId', {label: 'Test card (credit card)'});
    assert.match(await note(), /until you pay the card bill/);
    await d.page.selectOption('#accountId', {label: 'Not specified'});
    assert.match(await note(), /Available cash decreases/);
    await addEntry(d, 'Spending', {amount: '1200', category: 'Shopping', accountId: 'Test card (credit card)'});
    await expect(1000000, 170000, 0);
    const month = await d.page.evaluate(() => { const i = budgetInfo(db, nowMonth()); return [i.funding, i.actual]; });
    assert.deepStrictEqual(month, [950000, 120000]);
    await addEntry(d, 'Spending', {amount: '40', category: 'Food', accountId: 'Not specified', method: 'Credit card'}, 'Choose which card');
    await expect(1000000, 170000, 0);

    await send(d, 'Debts', 'form[data-debt="payCard"]', {payAmount: '1000', payFrom: 'Main bank'}, 'Payment recorded');
    await expect(900000, 70000, 0);
    assert.strictEqual(await d.page.evaluate(() => sum(db.records, r => r.type === 'Other' && dir(r) === 'Out') + sum(db.records, r => r.type === 'Spending') - 120000), 0);
    await send(d, 'Debts', 'form[data-debt="payCard"]', {payAmount: '20000', payFrom: 'Main bank'}, 'Not saved');
    await expect(900000, 70000, 0);

    await send(d, 'Debts', 'form[data-debt="addLoan"]', {loanName: 'Test loan', loanOwed: '100000', loanRate: '12', loanMonths: '12', loanDay: '10'}, 'Loan added');
    assert.strictEqual(await d.page.evaluate(() => db.debts[0].emi), 888488);
    await expect(900000, 70000, 10000000);
    await send(d, 'Debts', 'form[data-debt="payLoan"]', {payFrom: 'Main bank'}, 'off the loan');
    await expect(11512, 70000, 9211512);
    assert.strictEqual(await d.page.evaluate(() => db.records.find(r => r.category === 'Loan interest').cents), 100000);

    /* A card entry opened from History stays on the card. */
    await d.tab('History');
    const bought = await d.page.evaluate(() => db.records.find(r => r.category === 'Shopping').id);
    await d.page.click('summary[data-id="' + bought + '"]');
    await d.page.click('[data-action="editTx"][data-id="' + bought + '"]');
    await d.page.waitForSelector('#txForm');
    assert((await d.page.inputValue('#accountId')).startsWith('card:'));
    await d.page.fill('#amount', '1300');
    await d.page.click('#txForm button.primary');
    await d.said('Transaction saved');
    await expect(11512, 80000, 9211512);

    await d.tab('Debts');
    await d.page.evaluate(() => document.querySelectorAll('#view details').forEach(x => { x.open = true; }));
    await d.page.click('[data-remove="card"]');
    await d.said('kept for history');
    await d.tab('Accounts');
    assert((await d.page.textContent('#view')).includes('The app and your accounts balance.'));
    await d.tab('Overview');
    assert((await d.page.textContent('#view')).includes('Card dues'));
    console.log('PASS cards and loans: cash, bank, dues and loan agree');

    /* Net worth: 115.12 cash, plus gold 50000, less 800 on the card and 92115.12 on the loan. */
    await send(d, 'Worth', 'form[data-asset=""]', {assetName: 'Gold', assetValue: '50000'}, 'Added');
    assert.strictEqual(await d.page.evaluate(() => netWorth().net), 11512 + 5000000 - 80000 - 9211512);
    await d.tab('Calc');
    const result = async () => d.page.textContent('#calcResult');
    assert((await result()).includes('10,623.52'), 'EMI: ' + await result());
    await d.page.fill('#calc_months', '');
    assert((await result()).includes('Fill in all three'));
    await d.page.click('[data-calc="sip"]');
    assert((await result()).includes('11,61,695.38'), 'SIP: ' + await result());
    await d.page.click('[data-calc="fd"]');
    assert((await result()).includes('1,23,143.93'), 'FD: ' + await result());
    await d.page.click('[data-calc="rd"]');
    assert((await result()).includes('48,000.00'), 'RD: ' + await result());
    console.log('PASS net worth and calculators');

    /* A device on the older app cannot strip or overwrite what it does not know. */
    const refused = await d.page.evaluate(() => { try { fromPeer({records: []}); return ''; } catch (e) { return e.message; } });
    assert(/older version/.test(refused));
    await d.page.evaluate(() => { fromPeer(forPeer(db)); });
    const kept = await d.page.evaluate(() => {
        const older = {...db, records: db.records.map(({cardId, debtId, ...r}) => r), cards: [], debts: []};
        const merged = mergeLedgers(older, db);
        return [merged.records.filter(r => r.cardId).length, merged.records.filter(r => r.debtId).length, merged.cards.length, merged.debts.length];
    });
    assert.deepStrictEqual(kept, [2, 2, 1, 1]);
    const moved = path.join(tmp, 'cards.json');
    await d.pick(moved);
    await d.page.click('#accountBtn');
    await d.page.click('#encryptedBackup');
    await d.said('backup saved');
    const e = await start('e');
    await importAndLogin(e, moved);
    assert.deepStrictEqual(await e.page.evaluate(() => [balances(db.records).cash, accountsTotal(), cardDues(db), debtsLeft(db)]), [11512, 11512, 80000, 9211512]);
    console.log('PASS older app is refused, and a backup carries cards and loans');

    await Promise.all([a.app.close(), b2.app.close(), c.app.close(), d.app.close(), e.app.close()]);
    assert.deepStrictEqual(errors, []);
    console.log('PASS no page errors');
    fs.rmSync(tmp, {recursive: true, force: true});
})().catch(async e => { console.error('FAIL', e.message, errors); process.exit(1); });
