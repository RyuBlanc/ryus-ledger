'use strict';
/*
 * Joins two copies of one ledger. Newest change wins per item, deletions are
 * remembered, and both devices reach the same result. `mine` wins exact ties.
 */
function mergeLedgers(mine, theirs) {
    const lists = ['records', 'goals', 'budgets', 'accounts', 'transfers', 'plans', 'ticks', 'cards', 'debts', 'assets'];
    const deleted = {...(theirs.deleted || {})};
    for (const [id, at] of Object.entries(mine.deleted || {})) deleted[id] = Math.max(at, deleted[id] || 0);
    const out = {deleted}, known = {};
    for (const list of lists) {
        const map = new Map((mine[list] || []).map(o => [o.id, {...o}]));
        for (const o of theirs[list] || []) {
            const have = map.get(o.id);
            if (!have || (o.mt || 0) > (have.mt || 0)) map.set(o.id, {...o});
            /* Same edit, but one copy passed through an older app that dropped fields it did not know. */
            else if ((o.mt || 0) === (have.mt || 0)) map.set(o.id, {...o, ...have});
        }
        known[list] = map;
        out[list] = [...map.values()].filter(o => !(o.id in deleted) || deleted[o.id] < (o.mt || 0));
        out[list].forEach(o => delete deleted[o.id]);
    }

    /* The same monthly budget made on two devices: keep the newer one. */
    const budgets = new Map();
    for (const b of [...out.budgets].sort((a, c) => (c.mt || 0) - (a.mt || 0) || a.id.localeCompare(c.id))) {
        const key = b.month + '|' + b.category.trim().toLowerCase();
        if (budgets.has(key)) deleted[b.id] = (b.mt || 0) + 1;
        else budgets.set(key, b);
    }
    out.budgets = [...budgets.values()];

    /* Something deleted on one device but used on the other is kept. */
    const keep = (list, id) => {
        if (!id || out[list].some(o => o.id === id) || !known[list].has(id)) return false;
        const item = known[list].get(id);
        item.mt = Math.max(item.mt || 0, (deleted[id] || 0) + 1);
        delete deleted[id];
        out[list].push(item);
        return true;
    };
    for (let i = 0; i < out.records.length; i++) {
        const r = out.records[i];
        keep('records', r.loanId);
        keep('goals', r.goalId);
        keep('accounts', r.accountId);
        keep('cards', r.cardId);
        keep('debts', r.debtId);
    }
    for (const t of out.transfers) { keep('accounts', t.from); keep('accounts', t.to); }

    /* Both devices may have used the same entry number. */
    const used = new Set();
    let top = out.records.reduce((n, r) => Math.max(n, r.seq), 0);
    out.records.sort((a, b) => a.seq - b.seq || (a.ct || 0) - (b.ct || 0) || a.id.localeCompare(b.id));
    for (const r of out.records) {
        if (used.has(r.seq)) r.seq = ++top;
        used.add(r.seq);
    }
    return out;
}
if (typeof module !== 'undefined') module.exports = {mergeLedgers};
