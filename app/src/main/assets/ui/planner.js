'use strict';
/*
 * Planner: a checklist by day, month and year, with repeating entries.
 * A tick never moves money. Money is recorded only when the person saves the
 * entry that "Record" fills in.
 */
const FREQS = [['day', 'Every day'], ['month', 'Every month'], ['year', 'Every year'], ['once', 'Just once']];
const PLAN_TYPES = ['Spending', 'Saving', 'Income'];
const PLAN_KEYS = ['id', 'name', 'freq', 'start', 'cents', 'type', 'category', 'accountId', 'method', 'ct', 'mt'];
const TICK_KEYS = ['id', 'planId', 'key', 'on', 'recordId', 'ct', 'mt'];

/* ---- Data rules ---- */
const plansValidate = validate, plansClean = clean;

validate = function (x) {
    plansValidate(x);
    const plans = x.plans || [], ticks = x.ticks || [], ids = new Set();
    const text = (v, n) => typeof v === 'string' && v.length <= n;
    if (!Array.isArray(plans) || plans.length > 500 || !Array.isArray(ticks) || ticks.length > 20000) throw Error('Invalid planner data.');
    for (const p of plans) {
        if (!p || !text(p.id, 60) || !/^[A-Za-z0-9_-]+$/.test(p.id) || ids.has(p.id) || !text(p.name, 80) || !p.name.trim()
            || !FREQS.some(f => f[0] === p.freq) || !dateOK(p.start) || !Number.isSafeInteger(p.cents) || p.cents < 0 || p.cents > MAX
            || !['', ...PLAN_TYPES].includes(p.type) || !text(p.category, 80) || !text(p.accountId, 100) || !['', ...METHODS].includes(p.method)) throw Error('Invalid planner item.');
        ids.add(p.id);
    }
    for (const t of ticks) {
        if (!t || !text(t.id, 100) || ids.has(t.id) || !text(t.planId, 60) || !text(t.key, 10) || t.id !== t.planId + ':' + t.key || !dateOK(t.on) || !text(t.recordId, 100)) throw Error('Invalid planner mark.');
        ids.add(t.id);
    }
    return x;
};

clean = function (x) {
    const out = plansClean(x);
    const pick = (item, keys) => Object.fromEntries(keys.filter(k => item[k] !== undefined).map(k => [k, item[k]]));
    out.plans = (x.plans || []).map(p => pick(p, PLAN_KEYS));
    out.ticks = (x.ticks || []).map(t => pick(t, TICK_KEYS));
    return out;
};

/* ---- Dates ---- */
const pad = n => String(n).padStart(2, '0');
const addDays = (date, n) => { const d = new Date(date + 'T00:00:00'); d.setDate(d.getDate() + n); return fmtDate(d); };
const addMonths = (month, n) => { const d = new Date(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const clampDay = (month, day) => month + '-' + pad(Math.min(day, new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate()));
const monthName = month => new Date(month + '-01T00:00:00').toLocaleDateString('en-IN', {month: 'long', year: 'numeric'});

/*
 * A period is named by its key: a date for a daily item, YYYY-MM for a monthly one,
 * YYYY for a yearly one and "once" otherwise. Returns the due date, or '' if none.
 */
function dueIn(p, key) {
    if (p.freq === 'once') return key === 'once' ? p.start : '';
    if (p.freq === 'day') return key >= p.start ? key : '';
    if (p.freq === 'month') return key >= p.start.slice(0, 7) ? clampDay(key, +p.start.slice(8)) : '';
    return key >= p.start.slice(0, 4) ? clampDay(key + p.start.slice(4, 7), +p.start.slice(8)) : '';
}

const tickId = (p, key) => p.id + ':' + key;
const tickMap = () => new Map((db.ticks || []).map(t => [t.id, t]));
const recordId = link => 'p-' + link.planId + '-' + link.key;

/* What still needs doing: overdue, due today, or due within the next few days. */
function openItems(days) {
    const now = today(), horizon = addDays(now, days), stale = addDays(now, -45), ticks = tickMap(), out = [];
    for (const p of db.plans || []) {
        const keys = p.freq === 'day' ? [now]
            : p.freq === 'month' ? [addMonths(now.slice(0, 7), -1), now.slice(0, 7), horizon.slice(0, 7)]
            : p.freq === 'year' ? [String(+now.slice(0, 4) - 1), now.slice(0, 4), horizon.slice(0, 4)] : ['once'];
        for (const key of new Set(keys)) {
            const due = dueIn(p, key);
            if (due && due <= horizon && (p.freq === 'once' || due >= stale) && !ticks.has(tickId(p, key))) out.push({p, key, due});
        }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due) || a.p.name.localeCompare(b.p.name));
}

/* ---- Screen ---- */
let planView = 'month', planDay = today(), planMonth = nowMonth(), planYear = today().slice(0, 4), planEdit = '', planDraft = null;
let planLink = null, linking = null;

function taskRow(item, ticks, options = {}) {
    const {p, key, due} = item, tick = ticks.get(tickId(p, key)), late = !tick && due < today();
    const info = [options.noDue ? '' : due === today() ? 'Due today' : (late ? 'Overdue since ' : 'Due ') + shortDay(due),
        p.type ? p.type + ' · ' + (p.category || p.name) : '', tick?.recordId ? 'recorded' : ''].filter(Boolean).join(' · ');
    const done = '<button type="button" class="check" role="checkbox" aria-checked="' + Boolean(tick) + '" aria-label="' + esc(p.name) + ' done" data-plan="toggle" data-id="' + esc(p.id) + '" data-key="' + key + '">' + (tick ? '✓' : '') + '</button>';
    const label = '<span class="what"><b>' + esc(p.name) + '</b><small>' + esc(info) + '</small></span>';
    const body = options.plain ? '<div class="middle">' + label + '</div>'
        : '<details class="middle" data-fold="task:' + esc(p.id) + '"' + (openFolds.has('task:' + p.id) ? ' open' : '') + '><summary>' + label + '</summary><div class="actions">'
          + '<button type="button" class="small" data-plan="edit" data-id="' + esc(p.id) + '">Edit</button><button type="button" class="small danger" data-plan="delete" data-id="' + esc(p.id) + '">Delete</button></div></details>';
    const record = !tick && p.type ? '<button type="button" class="small" data-plan="record" data-id="' + esc(p.id) + '" data-key="' + key + '">Record</button>' : '';
    return '<div class="task' + (tick ? ' done' : '') + (late ? ' late' : '') + '">' + done + body
        + '<div class="side">' + (p.cents ? '<span class="amt">' + money(p.cents) + '</span>' : '') + record + '</div></div>';
}

/* The items belonging to the period on screen. */
function periodItems() {
    const out = [];
    for (const p of db.plans || []) {
        const add = (key, wanted) => { const due = dueIn(p, key); if (due && wanted(due)) out.push({p, key, due}); };
        if (planView === 'day') {
            if (p.freq === 'day') add(planDay, () => true);
            if (p.freq === 'month') add(planDay.slice(0, 7), due => due === planDay);
            if (p.freq === 'year') add(planDay.slice(0, 4), due => due === planDay);
            if (p.freq === 'once') add('once', due => due === planDay);
        } else if (planView === 'month') {
            if (p.freq === 'month') add(planMonth, () => true);
            if (p.freq === 'year') add(planMonth.slice(0, 4), due => due.startsWith(planMonth));
            if (p.freq === 'once') add('once', due => due.startsWith(planMonth));
        } else {
            if (p.freq === 'year') add(planYear, () => true);
            if (p.freq === 'once') add('once', due => due.startsWith(planYear));
        }
    }
    return out.sort((a, b) => a.due.localeCompare(b.due) || a.p.name.localeCompare(b.p.name));
}

function periodSummary(items, ticks) {
    if (!items.length) return '';
    const done = items.filter(i => ticks.has(tickId(i.p, i.key))).length;
    const left = income => items.filter(i => (i.p.type === 'Income') === income && !ticks.has(tickId(i.p, i.key))).reduce((n, i) => n + i.p.cents, 0);
    return '<div class="line"><strong>' + done + ' of ' + items.length + ' done</strong><span class="fine">'
        + [left(false) ? money(left(false)) + ' still to pay' : '', left(true) ? money(left(true)) + ' still to come in' : ''].filter(Boolean).join(' · ') + '</span></div>' + progress(done, items.length);
}

/* In the year view, monthly and daily items are counted rather than listed month by month. */
function yearCounts() {
    const ticks = db.ticks || [];
    const rows = (db.plans || []).filter(p => (p.freq === 'month' || p.freq === 'day') && p.start.slice(0, 4) <= planYear).map(p => {
        const done = ticks.filter(t => t.planId === p.id && t.key.startsWith(planYear + '-')).length;
        const months = 12 - (p.start.startsWith(planYear) ? +p.start.slice(5, 7) - 1 : 0);
        return '<div class="line"><span>' + esc(p.name) + '</span><strong>' + (p.freq === 'month' ? done + ' of ' + months + ' months' : done + (done === 1 ? ' day' : ' days')) + ' done</strong></div>';
    });
    return rows.length ? '<section class="panel"><h2>Through the year</h2>' + rows.join('') + '</section>' : '';
}

function defaultStart() {
    if (planView === 'day') return planDay;
    if (planView === 'month') return planMonth === nowMonth() ? today() : planMonth + '-01';
    return planYear === today().slice(0, 4) ? today() : planYear + '-01-01';
}

function planForm() {
    const old = (db.plans || []).find(p => p.id === planEdit);
    const v = planDraft || (old ? {planName: old.name, planFreq: old.freq, planStart: old.start, planAmount: old.cents ? (old.cents / 100).toFixed(2) : '', planType: old.type, planCategory: old.category, planAccount: old.accountId, planMethod: old.method}
        : {planName: '', planFreq: planView, planStart: defaultStart(), planAmount: '', planType: '', planCategory: '', planAccount: '', planMethod: ''});
    const sources = paySources(true);
    const categories = [...new Set([...db.records.map(r => r.category), ...CATEGORIES])];
    return '<form id="planForm" data-type="' + esc(v.planType) + '"><div class="grid">'
        + input('planName', 'What is it (e.g. Rent, Phone recharge, SIP)', v.planName, 'text', 'required maxlength="80"')
        + select('planFreq', 'Repeats', FREQS, v.planFreq)
        + input('planStart', 'First date', v.planStart, 'date', 'required')
        + input('planAmount', 'Amount in INR (optional)', v.planAmount, 'number', 'min="0.01" step="0.01"')
        + select('planType', 'When it happens, record it as', PLAN_TYPES, v.planType, 'Just a reminder')
        + '</div><div class="grid money">'
        + input('planCategory', 'Category', v.planCategory, 'text', 'maxlength="80" list="planCategories"')
        + (sources.length ? select('planAccount', (db.cards || []).length ? 'Account or card' : 'Account', sources, v.planAccount, 'Not specified') : '')
        + select('planMethod', 'Paid / received by', METHODS, v.planMethod, 'Not specified')
        + '</div><datalist id="planCategories">' + categories.map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>'
        + '<div class="actions"><button class="primary">' + (old ? 'Save changes' : 'Add to the list') + '</button>' + (old ? '<button type="button" data-plan="cancel">Cancel</button>' : '') + '</div></form>';
}

function plannerView() {
    const ticks = tickMap(), items = periodItems();
    const title = planView === 'day' ? (planDay === today() ? 'Today' : shortDay(planDay)) : planView === 'month' ? monthName(planMonth) : planYear;
    const carried = planView === 'day' && planDay === today() ? openItems(0).filter(i => i.due < planDay) : [];
    const empty = {day: 'Nothing due on this day.', month: 'Nothing on the list for this month.', year: 'Nothing yearly or one-off for this year.'}[planView];
    return '<div class="chips views">' + [['day', 'Day'], ['month', 'Month'], ['year', 'Year']].map(([k, n]) => '<button type="button" data-plan="view" data-value="' + k + '" aria-pressed="' + (planView === k) + '">' + n + '</button>').join('') + '</div>'
        + '<div class="stepper"><button type="button" data-plan="step" data-value="-1" aria-label="Earlier">‹</button><strong>' + esc(title) + '</strong><button type="button" data-plan="step" data-value="1" aria-label="Later">›</button></div>'
        + '<section class="panel">' + periodSummary(items, ticks) + (items.length ? items.map(i => taskRow(i, ticks, {noDue: planView === 'day' && i.p.freq === 'day'})).join('') : '<p class="fine">' + empty + '</p>') + '</section>'
        + (carried.length ? '<section class="panel"><h2>Still open from earlier</h2>' + carried.map(i => taskRow(i, ticks)).join('') + '</section>' : '')
        + (planView === 'year' ? yearCounts() : '')
        + fold('planAdd', planEdit ? 'Change this item' : 'Add to the list', planForm(), planEdit || !(db.plans || []).length)
        + '<p class="fine">Ticking is only a reminder and moves no money. “Record” opens the entry already filled in; saving it ticks the item.</p>';
}

/* A short list for Home. */
function todoPanel() {
    const head = '<section class="panel wide"><h2>To do</h2>';
    if (!(db.plans || []).length) return head + '<p class="fine">Put bills, SIPs and reminders on a checklist.</p><div class="actions">' + button('nav', 'Open the planner', 'data-tab="Planner" class="small"') + '</div></section>';
    const items = openItems(7), ticks = tickMap();
    return head + (items.length ? items.slice(0, 5).map(i => taskRow(i, ticks, {plain: true})).join('') : '<p class="fine">Nothing due in the next seven days.</p>')
        + '<div class="actions">' + button('nav', items.length > 5 ? 'See all ' + items.length : 'Open the planner', 'data-tab="Planner" class="small"') + '</div></section>';
}

/* ---- Actions ---- */
function toggleTick(p, key) {
    const id = tickId(p, key), ticks = db.ticks || [], have = ticks.find(t => t.id === id);
    return commit({...db, ticks: have ? ticks.filter(t => t.id !== id) : [...ticks, {id, planId: p.id, key, on: today(), recordId: ''}]},
        !have ? p.name + ' marked done.' : have.recordId ? p.name + ' unticked. The recorded entry stays in History.' : p.name + ' unticked.');
}

function startRecord(p, key) {
    if (db.records.some(r => r.id === recordId({planId: p.id, key}))) {
        status('This one is already recorded.');
        return;
    }
    const due = dueIn(p, key), now = today();
    /* Back-filling an older period keeps its date; otherwise the entry is for today. */
    const past = p.freq === 'day' ? due < now : due.slice(0, 7) < now.slice(0, 7);
    resetTx();
    txDraft = {date: past ? due : now, type: p.type, mode: 'Money received', source: 'Cash', goalId: '', loanId: '', category: p.category || p.name, note: p.name,
        amount: p.cents ? (p.cents / 100).toFixed(2) : '', accountId: paySources(true).some(([id]) => id === p.accountId) ? p.accountId : '', method: p.method, budget: ''};
    nav('Transactions');
    planLink = {planId: p.id, key, name: p.name};
    render();
}

async function savePlan() {
    const v = formData('planForm'), plans = db.plans || [], old = plans.find(p => p.id === planEdit);
    const amount = v.planAmount ? cents(v.planAmount) : 0, name = v.planName.trim();
    if (!name || !dateOK(v.planStart) || (v.planAmount && !amountOK(amount))) throw Error('Enter a name, a first date and, if you like, a positive amount.');
    const item = {id: old?.id || uid(), name, freq: v.planFreq, start: v.planStart, cents: amount, type: v.planType,
        category: v.planType ? v.planCategory.trim() || name : '', accountId: v.planType ? v.planAccount || '' : '', method: v.planType ? v.planMethod || '' : ''};
    const next = {...db, plans: old ? plans.map(p => p.id === old.id ? item : p) : [...plans, item]};
    const kept = {planEdit, planDraft};
    planEdit = '';
    planDraft = null;
    if (!await commit(next, old ? 'Item updated.' : 'Added to the list.')) ({planEdit, planDraft} = kept);
}

$('#view').addEventListener('submit', async e => {
    if (e.target.id !== 'planForm') return;
    e.preventDefault();
    try { await savePlan(); } catch (error) { status(error.message); }
});
$('#view').addEventListener('input', e => {
    const form = e.target.closest('#planForm');
    if (!form) return;
    planDraft = formData('planForm');
    form.dataset.type = planDraft.planType;
});

document.addEventListener('click', async e => {
    if (e.target.closest('[data-action="editTx"]')) planLink = null;
    const el = e.target.closest('[data-plan]');
    if (!el) return;
    const what = el.dataset.plan, value = el.dataset.value, p = (db.plans || []).find(x => x.id === el.dataset.id);
    try {
        if (what === 'view') planView = value;
        if (what === 'step') {
            if (planView === 'day') planDay = addDays(planDay, +value);
            if (planView === 'month') planMonth = addMonths(planMonth, +value);
            if (planView === 'year') planYear = String(+planYear + +value);
        }
        if (what === 'cancel') { planEdit = ''; planDraft = null; }
        if (what === 'view' || what === 'step' || what === 'cancel') { if (!planEdit) planDraft = planDraft?.planName ? planDraft : null; render(); }
        if (what === 'edit' && p) {
            planEdit = p.id;
            planDraft = null;
            render();
            $('#planForm').scrollIntoView({behavior: 'smooth'});
        }
        if (what === 'toggle' && p) await toggleTick(p, el.dataset.key);
        if (what === 'record' && p) startRecord(p, el.dataset.key);
        if (what === 'delete' && p) {
            confirmAction('Delete from the list?', '“' + p.name + '” and its ticks are removed. Entries already recorded are kept.',
                () => commit({...db, plans: db.plans.filter(x => x.id !== p.id), ticks: (db.ticks || []).filter(t => t.planId !== p.id)}, 'Removed from the list.'));
        }
    } catch (error) {
        status(error.message);
    }
});

/* ---- Join the other screens ---- */
const plansResetTx = resetTx, plansRender = render, plansCommit = commit, plansSubmit = submitTx, plansEnter = enter;

resetTx = function () {
    planLink = null;
    plansResetTx();
};

render = function () {
    if (tab !== 'Transactions') planLink = null;
    plansRender();
    if (tab === 'Planner') $('#view').innerHTML = plannerView();
    if (tab === 'Transactions' && planLink) $('#view').insertAdjacentHTML('afterbegin', '<p class="notice">Recording “' + esc(planLink.name) + '”. Check the amount and date, then Save to tick it off.</p>');
};

/* The entry saved from "Record" gets a fixed number, so two devices cannot both add it. */
commit = function (next, msg) {
    if (linking) {
        const link = linking, added = next.records.find(r => !db.records.includes(r));
        linking = null;
        if (added) {
            added.id = recordId(link);
            const id = link.planId + ':' + link.key;
            next = {...next, ticks: [...(next.ticks || []).filter(t => t.id !== id), {id, planId: link.planId, key: link.key, on: today(), recordId: added.id}]};
        }
    }
    return plansCommit(next, msg);
};

submitTx = async function () {
    const link = !editTx && planLink;
    if (link && db.records.some(r => r.id === recordId(link))) throw Error('This one is already recorded.');
    linking = link || null;
    try { await plansSubmit(); } finally { linking = null; }
    if (link && db.records.some(r => r.id === recordId(link))) {
        planLink = null;
        nav('Planner');
        status('Recorded and ticked off.');
    }
};

enter = function (r) {
    planEdit = '';
    planDraft = null;
    planLink = null;
    planDay = today();
    planMonth = nowMonth();
    planYear = today().slice(0, 4);
    plansEnter(r);
};
