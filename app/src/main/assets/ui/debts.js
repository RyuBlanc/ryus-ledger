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
