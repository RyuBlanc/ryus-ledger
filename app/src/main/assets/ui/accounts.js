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
const EXTRA = ['accountId', 'method', 'fxCur', 'fxAmount'];

const baseValidate = validate, baseClean = clean, baseRender = render, baseCommit = commit, baseSubmitTx = submitTx, baseResetTx = resetTx;
let txExtra = null;

validate = function (x) {
    baseValidate(x);
    const accounts = x.accounts || [], transfers = x.transfers || [], ids = new Set();
    if (!Array.isArray(accounts) || accounts.length > 100 || !Array.isArray(transfers) || transfers.length > 20000) throw Error('Invalid accounts data.');
    for (const a of accounts) {
        if (!a || typeof a.id !== 'string' || !a.id || ids.has(a.id) || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 60
            || !ACC_KINDS.includes(a.kind) || !Number.isSafeInteger(a.start) || a.start < 0 || a.start > MAX || !dateOK(a.since)
            || !Number.isSafeInteger(a.afterSeq) || !Number.isSafeInteger(a.at)) throw Error('Invalid account.');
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
    out.records.forEach((r, i) => EXTRA.forEach(k => { if (x.records[i][k]) r[k] = x.records[i][k]; }));
    out.accounts = (x.accounts || []).map(a => Object.fromEntries(['id', 'name', 'kind', 'start', 'since', 'afterSeq', 'at'].map(k => [k, a[k]])));
    out.transfers = (x.transfers || []).map(t => Object.fromEntries(['id', 'date', 'cents', 'from', 'to', 'at'].map(k => [k, t[k]])));
    return out;
};

/* Money physically leaving or entering an account, whatever "Pay from" says. */
function accountBalance(data, a) {
    let n = a.start;
    for (const r of data.records) {
        if (r.accountId === a.id && r.seq > a.afterSeq && r.date >= a.since) n += dir(r) === 'In' ? r.cents : -r.cents;
    }
    for (const t of data.transfers || []) {
        if (t.at > a.at && t.date >= a.since) n += (t.to === a.id ? t.cents : 0) - (t.from === a.id ? t.cents : 0);
    }
    return n;
}

commit = async function (next, msg) {
    if (txExtra) {
        const added = next.records.find(r => !db.records.includes(r));
        if (added) Object.assign(added, txExtra);
    }
    return baseCommit(next, msg);
};

submitTx = async function () {
    const f = formData('txForm');
    txExtra = {accountId: f.accountId || '', method: f.method || '', fxCur: f.fxCur || '', fxAmount: f.fxAmount || ''};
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

function accountsView() {
    const accounts = db.accounts || [];
    const names = Object.fromEntries(accounts.map(a => [a.id, a.name]));
    const total = accounts.reduce((n, a) => n + accountBalance(db, a), 0);
    const cash = balances(db.records).cash;
    const untagged = accounts.length ? db.records.filter(r => !r.accountId && r.seq > Math.min(...accounts.map(a => a.afterSeq)) && r.date >= accounts.map(a => a.since).sort()[0]).length : 0;
    const choices = accounts.map(a => [a.id, a.name]);
    return '<section class="panel"><h2>Where your money is</h2>'
        + (accounts.length
            ? stats([...accounts.map(a => [a.name, accountBalance(db, a), a.kind]), ['All accounts', total], ['App available cash', cash], ['Difference', total - cash, 'Accounts minus app']])
              + (untagged ? '<p class="notice warning">' + untagged + ' newer transaction(s) have no account, so these balances do not include them.</p>' : '')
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
            : '');
}

function addTxFields() {
    const form = $('#txForm');
    if (!form) return;
    const t = txDraft, used = [...new Set([...db.records.map(r => r.category), ...CATEGORIES])];
    $('#category').setAttribute('list', 'categoryList');
    form.querySelector('.actions').insertAdjacentHTML('beforebegin',
        '<datalist id="categoryList">' + used.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>'
        + ((db.accounts || []).length ? select('accountId', 'Account', db.accounts.map(a => [a.id, a.name]), t.accountId, 'Not specified') : '')
        + '<details' + (t.fxCur ? ' open' : '') + '><summary>More details (optional)</summary><div class="grid">'
        + select('method', 'Paid / received by', METHODS, t.method, 'Not specified')
        + select('fxCur', 'Foreign currency', CURRENCIES, t.fxCur, 'INR only')
        + input('fxAmount', 'Amount in that currency', t.fxAmount || '', 'number', 'min="0.01" step="0.01"')
        + '</div><p class="fine">For foreign payments, "Amount (INR)" is the rupees actually charged, including fees.</p></details>');
}

render = function () {
    baseRender();
    $('#nav').insertAdjacentHTML('beforeend', button('nav', icon('wallet') + '<span>Accounts</span>', 'data-tab="Accounts" class="' + (tab === 'Accounts' ? 'active' : '') + '"'));
    if (tab === 'Accounts') $('#view').innerHTML = accountsView();
    if (tab === 'Transactions') addTxFields();
};

const newest = () => db.records.reduce((n, r) => Math.max(n, r.seq), 0);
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
        const accounts = db.accounts || [], stamp = {since: today(), afterSeq: newest(), at: Date.now()};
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
    if (el.dataset.accact === 'removeTransfer') {
        confirmAction('Delete transfer?', 'The two account balances will change back.', () => commit({...db, transfers: db.transfers.filter(t => t.id !== id)}, 'Transfer deleted.'));
    } else if (db.records.some(r => r.accountId === id) || (db.transfers || []).some(t => t.from === id || t.to === id)) {
        status('This account has transactions or transfers, so it is kept for history.');
    } else {
        confirmAction('Remove account?', 'No transactions use it.', () => commit({...db, accounts: db.accounts.filter(a => a.id !== id)}, 'Account removed.'));
    }
});
