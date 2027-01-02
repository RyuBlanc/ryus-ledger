'use strict';
/*
 * Credit cards, loans and other things owned.
 * A card purchase is spending on the day but takes no cash: the card is owed instead, and cash and
 * the bank go down when the bill is paid. A loan is money still owed, paid down by instalments.
 */
const CARD_PAID = 'Card bill paid', EMI_PAID = 'Loan EMI paid';
MODES.push(CARD_PAID, EMI_PAID);
const CARD_KEYS = ['id', 'name', 'limit', 'dueDay', 'owed', 'since', 'ct', 'mt'];
const DEBT_KEYS = ['id', 'name', 'owed', 'rate', 'emi', 'dueDay', 'since', 'ct', 'mt'];
const ASSET_KEYS = ['id', 'name', 'value', 'on', 'ct', 'mt'];

/* ---- What is owed ---- */
const isCardPurchase = r => Boolean(r.cardId) && r.type === 'Spending';
const cardSpend = (rows, id) => sum(rows, r => r.cardId === id && r.type === 'Spending') - sum(rows, r => r.cardId === id && r.mode === CARD_PAID);
/* `owed` is what stood on the card when it was added (or last corrected). */
const cardDue = (data, card) => card.owed + cardSpend(data.records, card.id);
const cardDues = data => (data.cards || []).reduce((n, c) => n + cardDue(data, c), 0);
const debtPaid = (data, id) => sum(data.records, r => r.debtId === id && r.mode === EMI_PAID);
const debtLeft = (data, debt) => debt.owed - debtPaid(data, debt.id);
const debtsLeft = data => (data.debts || []).reduce((n, d) => n + debtLeft(data, d), 0);

/* ---- Cash and budgets ---- */
const balancesOfCash = balances, budgetOfCash = budgetInfo;

balances = rows => balancesOfCash(rows.filter(r => !isCardPurchase(r)));

/* Money already owed on cards when the month began is not free to budget again. */
budgetInfo = function (x, month) {
    const info = budgetOfCash(x, month), first = month + '-01', earlier = x.records.filter(r => r.date < first);
    const owed = (x.cards || []).reduce((n, c) => n + (c.since.slice(0, 7) <= month ? c.owed : 0) + cardSpend(earlier, c.id), 0);
    return {...info, cardOwed: owed, funding: Math.max(0, info.opening + info.inflow - info.saving - info.otherOut - owed)};
};

/* ---- Data rules ---- */
const debtsValidate = validate, debtsClean = clean;

validate = function (x) {
    debtsValidate(x);
    const cards = x.cards || [], debts = x.debts || [], assets = x.assets || [], ids = new Set();
    if (![cards, debts, assets].every(Array.isArray) || cards.length > 50 || debts.length > 200 || assets.length > 200) throw Error('Invalid cards, loans or owned things.');
    const named = item => {
        if (!item || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(item.id) || ids.has(item.id) || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 60) throw Error('Invalid name or ID.');
        ids.add(item.id);
    };
    const amount = n => Number.isSafeInteger(n) && Math.abs(n) <= MAX;
    const day = n => Number.isInteger(n) && n >= 1 && n <= 31;
    for (const c of cards) {
        named(c);
        if (!amount(c.owed) || !amount(c.limit) || c.limit < 0 || !day(c.dueDay) || !dateOK(c.since)) throw Error('Invalid card.');
    }
    for (const d of debts) {
        named(d);
        if (!amount(d.owed) || !amount(d.emi) || d.emi < 0 || !(d.rate >= 0 && d.rate <= 100) || !day(d.dueDay) || !dateOK(d.since)) throw Error('Invalid loan.');
    }
    for (const a of assets) {
        named(a);
        if (!amount(a.value) || a.value < 0 || !dateOK(a.on)) throw Error('Invalid owned item.');
    }
    const has = (list, id) => list.some(item => item.id === id);
    for (const r of x.records) {
        if (r.cardId) {
            if (!has(cards, r.cardId)) throw Error('A transaction references a missing card.');
            if (r.mode !== CARD_PAID && !(r.type === 'Spending' && r.source === 'Cash' && !r.accountId)) throw Error('A card is for spending, paid from cash later. Choose Cash as the source.');
        } else if (r.mode === CARD_PAID) throw Error('Choose which card the bill was for.');
        if (r.debtId) {
            if (!has(debts, r.debtId)) throw Error('A transaction references a missing loan.');
            if (r.mode !== EMI_PAID && r.type !== 'Spending') throw Error('Only instalments and interest belong to a loan.');
        } else if (r.mode === EMI_PAID) throw Error('Choose which loan the instalment was for.');
    }
    return x;
};

clean = function (x) {
    const out = debtsClean(x);
    const pick = (item, keys) => Object.fromEntries(keys.filter(k => item[k] !== undefined).map(k => [k, item[k]]));
    out.cards = (x.cards || []).map(c => pick(c, CARD_KEYS));
    out.debts = (x.debts || []).map(d => pick(d, DEBT_KEYS));
    out.assets = (x.assets || []).map(a => pick(a, ASSET_KEYS));
    return out;
};

/* ---- Where an entry was paid from ---- */
const cardName = id => (db.cards || []).find(c => c.id === id)?.name || '';
const paidFrom = r => isCardPurchase(r) ? cardName(r.cardId) : (db.accounts || []).find(a => a.id === r.accountId)?.name || '';
/* Choices for "paid from": your accounts, then cards as 'card:<id>'. */
const paySources = withCards => [...(db.accounts || []).map(a => [a.id, a.name]), ...(withCards ? (db.cards || []).map(c => ['card:' + c.id, c.name + ' (credit card)']) : [])];

/* ---- Dates ---- */
/* The next time a day of the month comes round; skips this month once it has been paid. */
function nextDay(day, paid) {
    const month = nowMonth(), date = clampDay(month, day);
    return date >= today() && !paid ? date : clampDay(addMonths(month, 1), day);
}
const emiDate = d => nextDay(d.dueDay, db.records.some(r => r.debtId === d.id && r.date.startsWith(nowMonth())));

/* ---- Screen ---- */
const rupees = n => (n / 100).toFixed(2);
const line = (label, value, cls = '') => '<div class="line"><span>' + label + '</span><strong class="' + cls + '">' + value + '</strong></div>';

function payFields(id, suggested) {
    const accounts = (db.accounts || []).map(a => [a.id, a.name]);
    return '<div class="grid">' + input('payAmount', 'Amount (INR)', suggested > 0 ? rupees(suggested) : '', 'number', 'required min="0.01" step="0.01"')
        + (accounts.length ? select('payFrom', 'Paid from', accounts, id, 'Not specified') : '')
        + input('payDate', 'Date', today(), 'date', 'required max="' + today() + '"') + '</div>';
}

const cardFields = c => '<div class="grid">' + input('cardName', 'Card name', c ? c.name : '', 'text', 'required maxlength="60"')
    + input('cardOwed', 'Owed on it now (INR)', c ? rupees(Math.max(0, cardDue(db, c))) : '', 'number', 'required min="0" step="0.01"')
    + input('cardLimit', 'Card limit (optional)', c?.limit ? rupees(c.limit) : '', 'number', 'min="0" step="0.01"')
    + input('cardDay', 'Bill due on day of month', c ? c.dueDay : '', 'number', 'required min="1" max="31" step="1"') + '</div>';

const loanFields = d => '<div class="grid">' + input('loanName', 'Loan name (e.g. Car loan)', d ? d.name : '', 'text', 'required maxlength="60"')
    + input('loanOwed', 'Still owed now (INR)', d ? rupees(Math.max(0, debtLeft(db, d))) : '', 'number', 'required min="0" step="0.01"')
    + input('loanRate', 'Interest % a year', d ? d.rate : '', 'number', 'min="0" max="100" step="0.01"')
    + input('loanEmi', d ? 'Monthly instalment (EMI)' : 'EMI (blank to work it out)', d?.emi ? rupees(d.emi) : '', 'number', 'min="0" step="0.01"')
    + (d ? '' : input('loanMonths', 'Months left (if EMI is blank)', '', 'number', 'min="1" max="600" step="1"'))
    + input('loanDay', 'EMI on day of month', d ? d.dueDay : '', 'number', 'required min="1" max="31" step="1"') + '</div>';

const debtForm = (kind, id, body, save, extra = '') => '<form data-debt="' + kind + '" data-id="' + esc(id) + '">' + body
    + '<div class="actions"><button class="primary">' + save + '</button>' + extra + '</div></form>';

const removeButton = (what, id) => '<button type="button" data-remove="' + what + '" data-id="' + esc(id) + '">Remove</button>';

function debtsView() {
    const cards = db.cards || [], debts = db.debts || [];
    const head = (name, note, amount) => '<span class="what"><b>' + esc(name) + '</b><small>' + esc(note) + '</small></span><span class="amt">' + money(amount) + '</span>';
    return '<section class="panel hero"><div class="label">You owe</div><div class="big">' + money(cardDues(db) + debtsLeft(db)) + '</div>'
        + '<div class="label">Card dues ' + money(cardDues(db)) + ' · Loans ' + money(debtsLeft(db)) + '</div></section>'
        + '<h2>Credit cards</h2>'
        + cards.map(c => {
            const due = cardDue(db, c);
            return fold('card:' + c.id, head(c.name, due > 0 ? 'Next due date ' + shortDay(nextDay(c.dueDay)) : 'Nothing due', due),
                (c.limit ? line('Limit used', money(due) + ' of ' + money(c.limit), due > c.limit ? 'over' : '') + progress(Math.max(0, due), c.limit) : '')
                + '<h3>Pay the bill</h3>' + debtForm('payCard', c.id, payFields('', due), 'Record payment')
                + '<h3>Card details</h3>' + debtForm('editCard', c.id, cardFields(c), 'Save details', removeButton('card', c.id)));
        }).join('')
        + fold('addCard', 'Add a credit card', debtForm('addCard', '', cardFields(), 'Add card'), !cards.length && !debts.length)
        + '<p class="fine">When you add spending, choose the card under “Account or card”. Your cash stays as it is until you pay the bill.</p>'
        + '<h2>Loans</h2>'
        + debts.map(d => {
            const left = debtLeft(db, d);
            return fold('loan:' + d.id, head(d.name, left > 0 ? (d.emi ? money(d.emi) + ' on ' : 'Next on ') + shortDay(emiDate(d)) : 'Paid off', left),
                (left > 0 ? '<h3>Pay an instalment</h3>' + debtForm('payLoan', d.id, payFields('', d.emi), 'Record instalment') : '')
                + '<h3>Loan details</h3>' + debtForm('editLoan', d.id, loanFields(d), 'Save details', removeButton('loan', d.id)));
        }).join('')
        + fold('addLoan', 'Add a loan', debtForm('addLoan', '', loanFields(), 'Add loan')
            + '<p class="fine">Interest is estimated each month and recorded as spending. If the loan money reached you, also record it once: Add → Other → Money received.</p>')
        + '<p class="fine">For money borrowed from or lent to a person, use Add → Other.</p>';
}

/* A short list for Home. */
function owedPanel() {
    const rows = [
        ...(db.cards || []).filter(c => cardDue(db, c) > 0).map(c => [c.name, nextDay(c.dueDay), cardDue(db, c)]),
        ...(db.debts || []).filter(d => debtLeft(db, d) > 0).map(d => [d.name + ' EMI', emiDate(d), d.emi || debtLeft(db, d)])
    ].sort((a, b) => a[1].localeCompare(b[1]));
    if (!rows.length) return '';
    return '<section class="panel"><h2>Bills and EMIs</h2>' + rows.map(([name, date, amount]) => line(esc(name) + ' <small class="muted">' + esc(shortDay(date)) + '</small>', money(amount))).join('')
        + '<div class="actions">' + button('nav', 'Cards & loans', 'data-tab="Debts" class="small"') + '</div></section>';
}

/* ---- Actions ---- */
const amountField = (value, what) => {
    const n = cents(value || '0');
    if (!Number.isSafeInteger(n) || n < 0 || n > MAX) throw Error('Enter ' + what + ' as zero or more, with at most two decimals.');
    return n;
};
const dayField = value => {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 1 || n > 31) throw Error('Enter the day of the month, 1 to 31.');
    return n;
};

/* What a monthly instalment must be to clear an amount in so many months. */
function instalment(owed, rate, months) {
    const r = rate / 1200;
    return r ? Math.round(owed * r * (1 + r) ** months / ((1 + r) ** months - 1)) : Math.ceil(owed / months);
}

function cardFrom(v, card) {
    const due = amountField(v.cardOwed, 'what is owed on the card');
    /* Saving an untouched form must not wipe money paid in advance. */
    const owed = !card ? due : due === Math.max(0, cardDue(db, card)) ? card.owed : due - cardSpend(db.records, card.id);
    return {id: card?.id || uid(), name: v.cardName.trim(), limit: amountField(v.cardLimit, 'the limit'), dueDay: dayField(v.cardDay), owed, since: card?.since || today()};
}

function loanFrom(v, loan) {
    const left = amountField(v.loanOwed, 'what is still owed'), rate = Number(v.loanRate || 0), months = Number(v.loanMonths || 0);
    let emi = amountField(v.loanEmi, 'the instalment');
    if (!emi && !loan) {
        if (!Number.isInteger(months) || months < 1 || months > 600) throw Error('Enter the EMI, or how many months are left.');
        emi = instalment(left, rate, months);
    }
    return {id: loan?.id || uid(), name: v.loanName.trim(), owed: loan ? left + debtPaid(db, loan.id) : left, rate, emi, dueDay: dayField(v.loanDay), since: loan?.since || today()};
}

/* The entries for money paid towards a card or loan. */
function payment(v, fields) {
    const n = cents(v.payAmount);
    if (!amountOK(n) || !dateOK(v.payDate) || v.payDate > today()) throw Error('Enter a positive amount and a date that has happened.');
    return [n, {date: v.payDate, source: 'Cash', goalId: '', loanId: '', accountId: v.payFrom || '', ...fields}];
}

const numbered = entries => entries.map((entry, i) => ({id: uid(), seq: newest() + 1 + i, mode: '', ...entry}));

async function saveDebt(kind, id, v) {
    const cards = db.cards || [], debts = db.debts || [];
    const card = cards.find(c => c.id === id), loan = debts.find(d => d.id === id);
    const replace = (list, item) => list.some(x => x.id === item.id) ? list.map(x => x.id === item.id ? item : x) : [...list, item];
    if (kind === 'addCard' || kind === 'editCard') {
        return commit({...db, cards: replace(cards, cardFrom(v, kind === 'editCard' ? card : null))}, kind === 'addCard' ? 'Card added.' : 'Card updated.');
    }
    if (kind === 'addLoan' || kind === 'editLoan') {
        return commit({...db, debts: replace(debts, loanFrom(v, kind === 'editLoan' ? loan : null))}, kind === 'addLoan' ? 'Loan added.' : 'Loan updated.');
    }
    if (kind === 'payCard') {
        const [n, base] = payment(v, {cardId: card.id, note: card.name});
        return commit({...db, records: [...db.records, ...numbered([{...base, type: 'Other', mode: CARD_PAID, category: 'Card bill', cents: n}])]},
            'Payment recorded. ' + card.name + ' now owes ' + money(cardDue(db, card) - n) + '.');
    }
    const [n, base] = payment(v, {debtId: loan.id, note: loan.name});
    const left = Math.max(0, debtLeft(db, loan));
    const principal = Math.min(n - Math.min(n, Math.round(left * loan.rate / 1200)), left), interest = n - principal;
    const entries = [];
    if (principal) entries.push({...base, type: 'Other', mode: EMI_PAID, category: 'Loan instalment', cents: principal});
    if (interest) entries.push({...base, type: 'Spending', category: 'Loan interest', cents: interest});
    return commit({...db, records: [...db.records, ...numbered(entries)]}, 'Recorded: ' + money(principal) + ' off the loan' + (interest ? ', ' + money(interest) + ' interest.' : '.'));
}

$('#view').addEventListener('submit', async e => {
    const form = e.target, kind = form.dataset.debt;
    if (!kind) return;
    e.preventDefault();
    try {
        const values = Object.fromEntries(new FormData(form));
        if (await saveDebt(kind, form.dataset.id, values)) openFolds.delete(kind);
    } catch (error) {
        status(error.message);
    }
});

$('#view').addEventListener('click', e => {
    const el = e.target.closest('[data-remove]');
    if (!el) return;
    const id = el.dataset.id, what = el.dataset.remove;
    const [list, field, used] = what === 'card' ? ['cards', 'cardId', 'This card has entries, so it is kept for history.']
        : what === 'loan' ? ['debts', 'debtId', 'This loan has payments, so it is kept for history.'] : ['assets', '', ''];
    if (field && db.records.some(r => r[field] === id)) return status(used);
    confirmAction('Remove it?', 'No entries use it.', () => commit({...db, [list]: db[list].filter(x => x.id !== id)}, 'Removed.'));
});

/* The note under Save has to say that a card purchase takes no cash yet. */
function cardNote() {
    const pick = $('#txForm [name="accountId"]'), note = $('#txForm .actions')?.nextElementSibling;
    if (!pick || !note?.matches('p.fine')) return;
    note.dataset.cash ||= note.textContent;
    note.textContent = pick.value.startsWith('card:') ? 'Your cash stays the same until you pay the card bill. The purchase still counts in this month’s budget.' : note.dataset.cash;
}
$('#view').addEventListener('change', e => { if (e.target.name === 'accountId') cardNote(); });

const debtsRender = render;
render = function () {
    debtsRender();
    if (tab === 'Debts') $('#view').innerHTML = debtsView();
    if (tab === 'Transactions') cardNote();
};
