'use strict';
/*
 * Accounts, transfers and optional payment details.
 * This is a layer over app.js: existing records and cash/saving rules are unchanged.
 * An account starts from the balance actually held on the day it is set; only entries
 * made after that move it, so older history never has to be re-tagged.
 */
const ACC_KINDS = ['Bank account', 'Cash in hand', 'Wallet'];
const METHODS = ['UPI', 'Cash', 'Debit card', 'Credit card', 'Net banking', 'Auto-debit', 'Cheque', 'Other'];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'AED', 'SGD', 'MYR', 'THB', 'JPY', 'AUD', 'CAD', 'CHF', 'CNY', 'LKR', 'SAR', 'QAR'];
const CATEGORIES = ['Food', 'Snacks', 'Groceries', 'Travel', 'Fuel', 'Bills', 'Recharge', 'Shopping', 'Health', 'Entertainment', 'Family', 'Gift', 'Salary', 'Refund', 'Interest', 'Bank charges', 'SIP', 'RD', 'Stocks', 'Pension'];
const EXTRA = ['accountId', 'method', 'fxCur', 'fxAmount', 'budget', 'cardId', 'debtId', 'ct', 'mt'];
const LISTS = ['records', 'goals', 'budgets', 'accounts', 'transfers', 'plans', 'ticks', 'cards', 'debts', 'assets'];
let unchecked = false;

const baseValidate = validate, baseClean = clean, baseRender = render, baseCommit = commit, baseSubmitTx = submitTx, baseResetTx = resetTx;
let txExtra = null;

validate = function (x) {
    baseValidate(x);
    const accounts = x.accounts || [], transfers = x.transfers || [], ids = new Set();
    if (!Array.isArray(accounts) || accounts.length > 100 || !Array.isArray(transfers) || transfers.length > 20000) throw Error('Invalid accounts data.');
    for (const a of accounts) {
        if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id) || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 60
            || !ACC_KINDS.includes(a.kind) || !Number.isSafeInteger(a.start) || a.start < 0 || a.start > MAX || !dateOK(a.since)
            || !Number.isSafeInteger(a.at)) throw Error('Invalid account.');
        ids.add(a.id);
    }
    for (const t of transfers) {
        if (!t || typeof t.id !== 'string' || !dateOK(t.date) || !amountOK(t.cents) || !ids.has(t.from) || !ids.has(t.to) || t.from === t.to || !Number.isSafeInteger(t.at)) throw Error('Invalid transfer.');
    }
    for (const r of x.records) {
        if (r.accountId && !ids.has(r.accountId)) throw Error('A transaction references a missing account.');
        if (r.method && !METHODS.includes(r.method)) throw Error('Invalid payment method.');
        if (r.fxCur || r.fxAmount) {
            if (!CURRENCIES.includes(r.fxCur) || !(Number(r.fxAmount) > 0)) throw Error('For a foreign payment, choose the currency and enter the foreign amount.');
        }
    }
    return x;
};

clean = function (x) {
    const out = baseClean(x);
    const pick = (item, keys) => Object.fromEntries(keys.filter(k => item[k] !== undefined).map(k => [k, item[k]]));
    out.records.forEach((r, i) => EXTRA.forEach(k => { if (x.records[i][k]) r[k] = x.records[i][k]; }));
    for (const list of ['goals', 'budgets']) out[list].forEach((item, i) => Object.assign(item, pick(x[list][i], ['ct', 'mt'])));
    out.accounts = (x.accounts || []).map(a => pick(a, ['id', 'name', 'kind', 'start', 'since', 'at', 'ct', 'mt']));
    out.transfers = (x.transfers || []).map(t => pick(t, ['id', 'date', 'cents', 'from', 'to', 'at', 'ct', 'mt']));
    out.deleted = {...(x.deleted || {})};
    return out;
};

/* Records when each item was made or changed, and what was deleted, so devices can merge. */
function stamp(prev, next) {
    const now = Date.now(), deleted = {...(next.deleted || prev.deleted || {})}, out = {...next, deleted};
    const plain = o => JSON.stringify(Object.keys(o).filter(k => !['ct', 'mt'].includes(k) && o[k] !== '').sort().map(k => [k, o[k]]));
    for (const list of LISTS) {
        const before = new Map((prev[list] || []).map(o => [o.id, o]));
        out[list] = (next[list] || []).map(o => {
            const old = before.get(o.id);
            before.delete(o.id);
            if (!old) { delete deleted[o.id]; return {...o, ct: now, mt: now}; }
            return plain(old) === plain(o) ? old : {...o, ct: old.ct, mt: now};
        });
        for (const id of before.keys()) deleted[id] = now;
    }
    return out;
}

/* Money physically leaving or entering an account, whatever "Pay from" says. */
function accountBalance(data, a) {
    let n = a.start;
    for (const r of data.records) {
        if (r.accountId === a.id && (r.ct || 0) > a.at && r.date >= a.since) n += dir(r) === 'In' ? r.cents : -r.cents;
    }
    for (const t of data.transfers || []) {
        if (t.at > a.at && t.date >= a.since) n += (t.to === a.id ? t.cents : 0) - (t.from === a.id ? t.cents : 0);
    }
    return n;
}

commit = async function (next, msg) {
    if (txExtra && !unchecked) {
        const added = next.records.find(r => !db.records.includes(r));
        if (added) Object.assign(added, txExtra);
    }
    if (!unchecked) {
        try {
            const after = balances(next.records);
            if (after.short > balances(db.records).short) throw Error(after.problem);
        } catch (error) {
            status('Not saved: ' + error.message);
            return false;
        }
        next = stamp(db, next);
    }
    return baseCommit(next, msg);
};

submitTx = async function () {
    const f = formData('txForm'), old = db.records.find(r => r.id === editTx);
    const picked = f.accountId || '', card = picked.startsWith('card:') ? picked.slice(5) : '';
    if (!old && !card && f.type === 'Spending' && f.method === 'Credit card' && (db.cards || []).length) {
        throw Error('Choose which card under “Account or card”, so your cash is not lowered yet.');
    }
    txExtra = {accountId: card ? '' : picked, method: card ? 'Credit card' : f.method || '', fxCur: f.fxCur || '', fxAmount: f.fxAmount || '', budget: f.budgetCategory || '',
        cardId: card || f.cardPick || '', debtId: f.debtPick || (old?.debtId && (f.type === 'Spending' || f.mode === EMI_PAID) ? old.debtId : '')};
    try { await baseSubmitTx(); } finally { txExtra = null; }
};

resetTx = function () {
    const last = txDraft;
    baseResetTx();
    txDraft.type = 'Spending';
    txDraft.accountId = last.accountId || '';
    txDraft.method = last.method || '';
};
txDraft.type = 'Spending';

const ADJUST = 'Balance adjustment';

function investmentsView() {
    const b = balances(db.records), held = new Map();
    for (const r of db.records) {
        if (r.type !== 'Saving' && r.mode !== 'Savings withdrawn') continue;
        const name = (r.note || r.category).trim(), key = norm(name), row = held.get(key) || [name, 0];
        row[1] += r.type === 'Saving' ? r.cents : -r.cents;
        held.set(key, row);
    }
    const old = db.records.filter(r => r.mode === 'Money paid' && /invest|stock|share market|mutual/i.test(r.category + ' ' + r.note));
    return '<section class="panel"><h2>Savings and investments</h2>' + stats([['Saved and invested', b.saved, 'Amount put in, less withdrawals']])
        + [...held.values()].sort((x, y) => y[1] - x[1]).map(([name, n]) => '<div class="row"><span>' + esc(name) + '</span><strong>' + money(n) + '</strong></div>').join('')
        + '<p class="fine">To buy stocks or funds: Transactions → Saving, with the name in the note. To sell or mature: Other → Savings withdrawn for the amount you put in, and Income for any profit. Market prices are not tracked.</p>'
        + old.map(r => '<p class="fine">' + r.date + ' · ' + esc(r.category) + ' · ' + money(r.cents) + ' <button type="button" class="small" data-accact="invest" data-id="' + esc(r.id) + '">Count as investment</button></p>').join('')
        + '</section>';
}

function accountsView() {
    const accounts = db.accounts || [];
    const names = Object.fromEntries(accounts.map(a => [a.id, a.name]));
    const total = accounts.reduce((n, a) => n + accountBalance(db, a), 0);
    const cash = balances(db.records).cash;
    const untagged = accounts.length ? db.records.filter(r => !r.accountId && r.category !== ADJUST && (r.ct || 0) > Math.min(...accounts.map(a => a.at)) && r.date >= accounts.map(a => a.since).sort()[0]).length : 0;
    const choices = accounts.map(a => [a.id, a.name]);
    return '<section class="panel"><h2>Where your money is</h2>'
        + (accounts.length
            ? stats([...accounts.map(a => [a.name, accountBalance(db, a), a.kind]), ['All accounts', total], ['App available cash', cash], ['Difference', total - cash, 'Accounts minus app']])
              + (untagged ? '<p class="notice warning">' + untagged + ' newer transaction(s) have no account, so these balances do not include them.</p>' : '')
              + (total !== cash && untagged ? '<p class="fine">To balance, first type each account’s real balance under “Check and correct”.</p>' : total !== cash ? '<p class="fine">Once every account and your pocket cash are added, you can record the difference so the app matches your real money.</p><div class="actions"><button type="button" class="primary" data-accact="balance">Make the app match my accounts</button></div>' : '<p class="notice">The app and your accounts balance.</p>')
              + accounts.map(a => '<form class="setBalance" data-id="' + esc(a.id) + '"><div class="grid">' + input('actual', a.name + ': actual balance now (INR)', '', 'number', 'required min="0" step="0.01"') + '</div><div class="actions"><button>Check and correct</button><button type="button" data-accact="remove" data-id="' + esc(a.id) + '">Remove</button></div></form>').join('')
            : '<div class="empty">Add each bank account and the cash in your pocket, with what they hold right now. Your old entries stay as they are.</div>')
        + '</section><section class="panel"><h2>Add an account</h2><form id="accountForm"><div class="grid">'
        + input('name', 'Name (e.g. Main bank, Pocket)', '', 'text', 'required maxlength="60"')
        + select('accountKind', 'Kind', ACC_KINDS, 'Bank account')
        + input('actual', 'Actual balance now (INR)', '', 'number', 'required min="0" step="0.01"')
        + '</div><div class="actions"><button class="primary">Add account</button></div></form></section>'
        + (accounts.length > 1
            ? '<section class="panel"><h2>Move money between accounts</h2><p class="fine">ATM withdrawal, bank to bank or wallet top-up. It is not income or spending.</p><form id="transferForm"><div class="grid">'
              + select('moveFrom', 'From', choices, accounts[0].id) + select('moveTo', 'To', choices, accounts[1].id)
              + input('amount', 'Amount (INR)', '', 'number', 'required min="0.01" step="0.01"')
              + input('date', 'Date', today(), 'date', 'required max="' + today() + '"')
              + '</div><div class="actions"><button class="primary">Record transfer</button></div></form>'
              + (db.transfers || []).slice().reverse().slice(0, 10).map(t => '<p class="fine">' + t.date + ' · ' + esc(names[t.from]) + ' → ' + esc(names[t.to]) + ' · ' + money(t.cents) + ' <button type="button" class="small" data-accact="removeTransfer" data-id="' + esc(t.id) + '">Delete</button></p>').join('')
              + '</section>'
            : '') + investmentsView();
}

function addTxFields() {
    const form = $('#txForm');
    if (!form) return;
    const t = txDraft;
    if (t.type === 'Other' && t.mode === 'Savings withdrawn') {
        form.querySelector('.actions').insertAdjacentHTML('beforebegin', select('goalId', 'Taken from goal', db.goals.map(g => [g.id, g.name]), t.goalId, 'General savings and investments'));
    }
    const used = [...new Set([...db.records.map(r => r.category), ...CATEGORIES])];
    const spending = t.type === 'Spending', cardBill = t.type === 'Other' && t.mode === CARD_PAID, loanPaid = t.type === 'Other' && t.mode === EMI_PAID;
    /* An entry opened for editing names its card here, in the same list as the accounts. */
    if (spending && t.cardId) { t.accountId = 'card:' + t.cardId; t.cardId = ''; }
    const sources = paySources(spending), cards = db.cards || [], debts = db.debts || [];
    if ((cardBill || loanPaid) && !$('#category').value) $('#category').value = cardBill ? 'Card bill' : 'Loan instalment';
    $('#category').setAttribute('list', 'categoryList');
    form.querySelector('.actions').insertAdjacentHTML('beforebegin',
        '<datalist id="categoryList">' + used.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>'
        + (sources.length ? select('accountId', spending && cards.length ? 'Account or card' : 'Account', sources, t.accountId, 'Not specified') : '')
        + (cardBill ? select('cardPick', 'Which card', cards.map(c => [c.id, c.name]), t.cardPick || t.cardId, cards.length ? 'Choose a card' : 'Add a card first, under Cards & loans') : '')
        + (loanPaid ? select('debtPick', 'Which loan', debts.map(d => [d.id, d.name]), t.debtPick || t.debtId, debts.length ? 'Choose a loan' : 'Add a loan first, under Cards & loans') : '')
        + '<details' + (t.fxCur ? ' open' : '') + '><summary>More details (optional)</summary><div class="grid">'
        + select('method', 'Paid / received by', METHODS, t.method, 'Not specified')
        + select('fxCur', 'Foreign currency', CURRENCIES, t.fxCur, 'INR only')
        + input('fxAmount', 'Amount in that currency', t.fxAmount || '', 'number', 'min="0.01" step="0.01"')
        + '</div><p class="fine">For foreign payments, "Amount (INR)" is the rupees actually charged, including fees.</p></details>');
}

render = function () {
    baseRender();
    $('#nav').insertAdjacentHTML('beforeend', button('nav', icon('wallet') + '<span>Accounts</span>', 'data-tab="Accounts" class="' + (tab === 'Accounts' ? 'active' : '') + '"')
        + button('nav', icon('transactions') + '<span>Sync</span>', 'data-tab="Sync" class="' + (tab === 'Sync' ? 'active' : '') + '"'));
    if (tab === 'Sync') $('#view').innerHTML = syncView();
    if (tab === 'Accounts') $('#view').innerHTML = accountsView();
    if (tab === 'Transactions') addTxFields();
    if (signedIn) storageWarning(balances(db.records).short ? 'Some entries spend more than was available. ' + balances(db.records).problem : '');
};

const newest = () => db.records.reduce((n, r) => Math.max(n, r.seq), 0);
const accountsTotal = () => (db.accounts || []).reduce((n, a) => n + accountBalance(db, a), 0);
const balanceInput = value => {
    const n = cents(value);
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX) throw Error('Enter a balance of zero or more, with at most two decimals.');
    return n;
};

$('#view').addEventListener('submit', async e => {
    const form = e.target;
    if (!['accountForm', 'transferForm'].includes(form.id) && !form.classList.contains('setBalance')) return;
    e.preventDefault();
    try {
        const v = Object.fromEntries(new FormData(form));
        const accounts = db.accounts || [], stamp = {since: today(), at: Date.now()};
        let next, msg;
        if (form.id === 'accountForm') {
            next = {...db, accounts: [...accounts, {id: uid(), name: v.name.trim(), kind: v.accountKind, start: balanceInput(v.actual), ...stamp}]};
            msg = 'Account added.';
        } else if (form.id === 'transferForm') {
            if (v.moveFrom === v.moveTo) throw Error('Choose two different accounts.');
            next = {...db, transfers: [...(db.transfers || []), {id: uid(), date: v.date, cents: cents(v.amount), from: v.moveFrom, to: v.moveTo, at: Date.now()}]};
            msg = 'Transfer recorded.';
        } else {
            const a = accounts.find(x => x.id === form.dataset.id), actual = balanceInput(v.actual), gap = actual - accountBalance(db, a);
            next = {...db, accounts: accounts.map(x => x === a ? {...a, start: actual, ...stamp} : x)};
            msg = gap === 0 ? a.name + ' matches the app.' : a.name + ' was ' + money(Math.abs(gap)) + (gap > 0 ? ' higher' : ' lower') + ' than the app expected. Balance corrected; check for a missing entry.';
        }
        await commit(next, msg);
    } catch (error) {
        status(error.message);
    }
});

$('#view').addEventListener('click', e => {
    const el = e.target.closest('[data-accact]');
    if (!el) return;
    const id = el.dataset.id;
    if (el.dataset.accact === 'balance') {
        const gap = accountsTotal() - balances(db.records).cash;
        confirmAction('Make the app match your accounts?', 'A "' + ADJUST + '" entry of ' + money(Math.abs(gap)) + ' (money ' + (gap > 0 ? 'in' : 'out') + ') will be added. Check for missing entries first; you can delete the adjustment later.',
            () => commit({...db, records: [...db.records, {id: uid(), seq: newest() + 1, date: today(), type: 'Other', mode: gap > 0 ? 'Opening balance' : 'Money paid', source: 'Cash', goalId: '', loanId: '', category: ADJUST, note: 'Matched to actual account balances', cents: Math.abs(gap)}]}, 'Balanced.'));
    } else if (el.dataset.accact === 'invest') {
        confirmAction('Count this as an investment?', 'It moves from "Other paid" to Saving. Your available cash stays the same.',
            () => commit({...db, records: db.records.map(r => r.id === id ? {...r, type: 'Saving', mode: ''} : r)}, 'Now counted as an investment.'));
    } else if (el.dataset.accact === 'removeTransfer') {
        confirmAction('Delete transfer?', 'The two account balances will change back.', () => commit({...db, transfers: db.transfers.filter(t => t.id !== id)}, 'Transfer deleted.'));
    } else if (db.records.some(r => r.accountId === id) || (db.transfers || []).some(t => t.from === id || t.to === id)) {
        status('This account has transactions or transfers, so it is kept for history.');
    } else {
        confirmAction('Remove account?', 'No transactions use it.', () => commit({...db, accounts: db.accounts.filter(a => a.id !== id)}, 'Account removed.'));
    }
});

/* ---- Sync between devices ---- */
let syncAddresses = [], syncBusy = false;

/* A device still on an older version would drop cards and loans, so its ledger is not taken once you use them. */
const MODEL = 3;
const forPeer = data => ({...data, model: MODEL});
function fromPeer(data) {
    if (!(data?.model >= MODEL) && ['cards', 'debts', 'assets'].some(list => (db[list] || []).length)) throw Error('Your other device has an older version of the app. Update it first, so cards and loans are not lost.');
    return data;
}

async function saveMerged(mine, theirs) {
    const before = db.records.length, next = mergeLedgers(mine, theirs);
    unchecked = true;
    try {
        if (!await commit(next, 'Merged.')) throw Error($('#status').textContent);
    } finally { unchecked = false; }
    const added = db.records.length - before;
    status('Sync complete: ' + (added >= 0 ? added + ' transaction(s) added.' : -added + ' transaction(s) removed.'));
}

function syncView() {
    return '<section class="panel"><h2>Sync once by hand</h2><p class="fine">Use this if automatic sync does not find your other device. Both must be on the same Wi-Fi and signed in to the same account. A new device first imports your encrypted account backup once.</p>'
        + '<h3>1. On one device</h3><div class="actions"><button type="button" class="primary" data-accact="wait"' + (syncBusy ? ' disabled' : '') + '>' + (syncBusy ? 'Waiting…' : 'Wait for the other device') + '</button>'
        + (syncBusy ? '<button type="button" data-accact="stopSync">Stop</button>' : '') + '</div>'
        + (syncBusy ? '<p class="notice">On the other device, enter: <strong>' + esc(syncAddresses.join('  or  ') || 'this device’s IP address') + '</strong></p>' : '')
        + '<h3>2. On the other device</h3><form id="syncForm">' + input('address', 'Address shown on the first device', localStorageGet('syncAddress'), 'text', 'required placeholder="192.168.1.5" inputmode="decimal"')
        + '<div class="actions"><button class="primary">Sync now</button></div></form></section>'
        + '<section class="panel"><h2>Sync with a file</h2><p class="fine">No Wi-Fi? Save an encrypted backup on one device (Account), copy it across, and merge it here. It adds to what you have; nothing is replaced.</p>'
        + '<button type="button" data-accact="mergeFile">Merge an encrypted backup</button></section>';
}

/* Remembering the last address is a convenience only. */
function localStorageGet(key) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }

async function waitForPeer() {
    if (syncBusy) return;
    syncBusy = true;
    try {
        syncAddresses = await window.desktop.syncInfo();
        render();
        const peer = await window.desktop.syncWait();
        if (peer) {
            try {
                await saveMerged(db, fromPeer(peer.data));
                await window.desktop.syncReply({data: forPeer(db)});
            } catch (error) {
                await window.desktop.syncStop();
                throw error;
            }
        }
    } catch (error) {
        status(error.message);
    } finally {
        syncBusy = false;
        const message = $('#status').textContent;
        render();
        status(message);
    }
}

$('#view').addEventListener('submit', async e => {
    if (e.target.id !== 'syncForm') return;
    e.preventDefault();
    const address = formData('syncForm').address.trim();
    try {
        try { localStorage.setItem('syncAddress', address); } catch { /* optional */ }
        status('Connecting…');
        const peer = await window.desktop.syncConnect({address, data: forPeer(db)});
        await saveMerged(fromPeer(peer.data), db);
    } catch (error) {
        status(error.message);
    }
});

$('#view').addEventListener('click', async e => {
    const el = e.target.closest('[data-accact]');
    if (!el) return;
    try {
        if (el.dataset.accact === 'wait') await waitForPeer();
        if (el.dataset.accact === 'stopSync') await window.desktop.syncStop();
        if (el.dataset.accact === 'mergeFile') {
            const file = await window.desktop.mergeBackup();
            if (file) await saveMerged(db, file.data);
        }
    } catch (error) {
        status(error.message);
    }
});
