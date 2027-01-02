'use strict';
/*
 * Net worth, and four calculators. Net worth only reads the ledger, apart from the list of other
 * things owned. Nothing a calculator is given is saved.
 */
function netWorth() {
    const b = balances(db.records);
    const have = [
        ['Available cash', b.cash],
        ['Saved and invested (amount put in)', b.saved],
        ['Lent to others, not yet returned', b.receivable],
        ...(db.assets || []).map(a => [a.name, a.value])
    ];
    const owe = [['Credit card dues', cardDues(db)], ['Loans', debtsLeft(db)], ['Borrowed from people', b.payable]];
    const total = list => list.reduce((n, [, v]) => n + v, 0);
    return {have, owe, owned: total(have), owed: total(owe), net: total(have) - total(owe)};
}

function worthView() {
    const w = netWorth(), assets = db.assets || [];
    const rows = (list, empty) => list.filter(([, v]) => v).map(([name, v]) => line(esc(name), money(v))).join('') || '<p class="fine">' + empty + '</p>';
    const fields = a => '<div class="grid">' + input('assetName', 'What it is (e.g. Gold, Two-wheeler)', a ? a.name : '', 'text', 'required maxlength="60"')
        + input('assetValue', 'Worth today (INR)', a ? rupees(a.value) : '', 'number', 'required min="0" step="0.01"') + '</div>';
    return '<section class="panel hero"><div class="label">Net worth</div><div class="big">' + money(w.net) + '</div><div class="label">What you have, less what you owe</div></section>'
        + '<section class="panel"><h2>What you have</h2>' + rows(w.have, 'Nothing recorded yet.') + line('<b>Total</b>', money(w.owned), 'in') + '</section>'
        + '<section class="panel"><h2>What you owe</h2>' + rows(w.owe, 'Nothing owed.') + line('<b>Total</b>', money(w.owed), w.owed ? 'over' : '') + '</section>'
        + '<h2>Other things you own</h2>'
        + assets.map(a => fold('asset:' + a.id, '<span class="what"><b>' + esc(a.name) + '</b><small>Updated ' + esc(shortDay(a.on)) + '</small></span><span class="amt">' + money(a.value) + '</span>',
            '<form data-asset="' + esc(a.id) + '">' + fields(a) + '<div class="actions"><button class="primary">Save value</button>' + removeButton('asset', a.id) + '</div></form>')).join('')
        + fold('addAsset', 'Add something you own', '<form data-asset="">' + fields() + '<div class="actions"><button class="primary">Add</button></div></form>')
        + '<p class="fine">Savings and investments show what you put in, not today’s market value. Cards and loans are under Cards & loans.</p>';
}

/* ---- Calculators ---- */
const CALCS = {
    emi: {name: 'Loan EMI', fields: [['amount', 'Loan amount (INR)', 500000], ['rate', 'Interest % a year', 10], ['months', 'Months', 60]],
        work: v => {
            const emi = instalment(v.amount, v.rate, v.months);
            return [['Monthly instalment', emi], ['Total interest', Math.max(0, emi * v.months - v.amount)], ['Total to pay', emi * v.months]];
        }},
    sip: {name: 'SIP', fields: [['amount', 'Put in every month (INR)', 5000], ['rate', 'Expected return % a year', 12], ['years', 'Years', 10]],
        work: v => {
            const n = v.years * 12, r = v.rate / 1200, put = v.amount * n;
            const value = Math.round(r ? v.amount * ((1 + r) ** n - 1) / r * (1 + r) : put);
            return [['Value at the end', value], ['You put in', put], ['Growth', value - put]];
        }},
    fd: {name: 'Fixed deposit', fields: [['amount', 'Deposit (INR)', 100000], ['rate', 'Interest % a year', 7], ['years', 'Years', 3]],
        work: v => {
            const value = Math.round(v.amount * (1 + v.rate / 400) ** (v.years * 4));
            return [['Value at maturity', value], ['Interest earned', value - v.amount]];
        }},
    rd: {name: 'Recurring deposit', fields: [['amount', 'Put in every month (INR)', 2000], ['rate', 'Interest % a year', 7], ['months', 'Months', 24]],
        work: v => {
            /* Each instalment earns quarterly compounded interest for the months it stays in. */
            let value = 0;
            for (let m = v.months; m >= 1; m--) value += v.amount * (1 + v.rate / 400) ** (m / 3);
            value = Math.round(value);
            return [['Value at maturity', value], ['You put in', v.amount * v.months], ['Interest earned', value - v.amount * v.months]];
        }}
};
let calcShown = 'emi';
const calcTyped = {};

/* Amounts are worked in paise. Returns null until every box holds a sensible number. */
function calculate(kind, typed) {
    const v = {};
    for (const [key] of CALCS[kind].fields) {
        const n = Number(typed[key]);
        if (typed[key] === '' || !Number.isFinite(n) || n < 0) return null;
        v[key] = n;
    }
    if (!(v.amount > 0 && v.amount <= 1e9) || v.rate > 100 || v.months !== undefined && !(Number.isInteger(v.months) && v.months >= 1 && v.months <= 600)
        || v.years !== undefined && !(v.years > 0 && v.years <= 50)) return null;
    v.amount = Math.round(v.amount * 100);
    return CALCS[kind].work(v);
}

function calcResult() {
    const result = calculate(calcShown, calcTyped[calcShown]);
    return result ? result.map(([name, n]) => line(name, money(n))).join('') : '<p class="fine">Fill in all three boxes. Months are whole numbers, up to 600.</p>';
}

function calcView() {
    const calc = CALCS[calcShown];
    calcTyped[calcShown] ||= Object.fromEntries(calc.fields.map(([key, , start]) => [key, String(start)]));
    return '<div class="chips types">' + Object.entries(CALCS).map(([key, c]) => '<button type="button" data-calc="' + key + '" aria-pressed="' + (key === calcShown) + '">' + c.name + '</button>').join('') + '</div>'
        + '<section class="panel"><form id="calcForm"><div class="grid">'
        + calc.fields.map(([key, label]) => input('calc_' + key, label, calcTyped[calcShown][key], 'number', 'min="0" step="any" inputmode="decimal"')).join('')
        + '</div></form><div id="calcResult">' + calcResult() + '</div></section>'
        + '<p class="fine">Estimates only. A bank may round, charge fees or compound differently.</p>';
}

$('#view').addEventListener('input', e => {
    if (!e.target.closest('#calcForm')) return;
    calcTyped[calcShown][e.target.name.slice(5)] = e.target.value;
    $('#calcResult').innerHTML = calcResult();
});

$('#view').addEventListener('click', e => {
    const el = e.target.closest('[data-calc]');
    if (!el) return;
    calcShown = el.dataset.calc;
    render();
});

$('#view').addEventListener('submit', async e => {
    const form = e.target;
    if (form.dataset.asset === undefined) return;
    e.preventDefault();
    try {
        const v = Object.fromEntries(new FormData(form)), assets = db.assets || [], old = assets.find(a => a.id === form.dataset.asset);
        const item = {id: old?.id || uid(), name: v.assetName.trim(), value: amountField(v.assetValue, 'the value'), on: today()};
        if (await commit({...db, assets: old ? assets.map(a => a === old ? item : a) : [...assets, item]}, old ? 'Value updated.' : 'Added.')) openFolds.delete('addAsset');
    } catch (error) {
        status(error.message);
    }
});

const worthRender = render;
render = function () {
    worthRender();
    if (tab === 'Worth') $('#view').innerHTML = worthView();
    if (tab === 'Calc') $('#view').innerHTML = calcView();
};
