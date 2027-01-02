'use strict';
/*
 * Screen design: navigation, Home, History, quick add, Accounts, feature guide and account switching.
 * Money rules stay in app.js, accounts.js and merge.js. This file only decides what is shown.
 */
ICONS.more = '<path d="M4 6h16M4 12h16M4 18h16"/>';
ICONS.lock = '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>';
ICONS.history = '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2"/>';
ICONS.sync = '<path d="M20 7h-9a6 6 0 0 0-6 6m-1 4h9a6 6 0 0 0 6-6M17 3l4 4-4 4M7 13l-4 4 4 4"/>';
ICONS.user = '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>';
ICONS.worth = '<path d="M3 20h18M6 20v-7m6 7V4m6 16v-10"/>';
ICONS.calc = '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>';
ICONS.card = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>';
ICONS.planner = '<path d="m9 11 3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9"/>';

const PAGES = {
    Overview: ['Home', 'overview'], History: ['History', 'history'], Transactions: ['Add', 'plus'], Accounts: ['Accounts', 'wallet'],
    Goals: ['Goals', 'goals'], Budgets: ['Budgets', 'budgets'], Reports: ['Reports', 'spending'], Sync: ['Sync', 'sync'],
    'Export / Backup': ['Export & backup', 'export'], Account: ['Account & sharing', 'user'], Guide: ['Feature guide', 'help'],
    Help: ['Help', 'help'], More: ['More', 'more'], Planner: ['Planner', 'planner'], Debts: ['Cards & loans', 'card'], Worth: ['Net worth', 'worth'], Calc: ['Calculators', 'calc']
};
const BAR = ['Overview', 'Planner', 'Transactions', 'Accounts', 'More'];
const MENU = ['Overview', 'Planner', 'Transactions', 'History', 'Accounts', 'Debts', 'Worth', 'Goals', 'Budgets', 'Reports', 'Calc', 'Sync', 'Export / Backup', 'Account', 'Guide', 'Help', 'More'];
const onAndroid = Boolean(window.RyuNative);

let histType = 'All', histLimit = 100;
const openFolds = new Set();

const page = name => button('nav', icon(PAGES[name][1]) + '<span>' + esc(PAGES[name][0]) + '</span>', 'data-tab="' + esc(name) + '"');
const shortDay = date => new Date(date + 'T00:00:00').toLocaleDateString('en-IN', {weekday: 'short', day: 'numeric', month: 'short', year: date.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric'});

function drawNav() {
    const current = BAR.includes(tab) ? tab : 'More';
    $('#nav').innerHTML = MENU.map(name => {
        const classes = [tab === name ? 'active' : '', current === name ? 'here' : '', name === 'More' ? 'bar-only' : BAR.includes(name) ? '' : 'wide-only', name === 'Transactions' ? 'add' : ''];
        return button('nav', icon(PAGES[name][1]) + '<span>' + esc(PAGES[name][0]) + '</span>', 'data-tab="' + esc(name) + '" class="' + classes.join(' ').trim() + '"' + (tab === name ? ' aria-current="page"' : ''));
    }).join('');
}

/* ---- Entries, shared by Home and History ---- */
function entryRow(r, actions) {
    const way = dir(r), sign = way === 'In' ? '+' : way === 'Out' ? '−' : '';
    const detail = [r.note, paidFrom(r), r.method].filter(Boolean).join(' · ');
    const summary = '<span class="mark ' + r.type.toLowerCase() + '">' + icon(r.type.toLowerCase()) + '</span><span class="what"><b>' + esc(r.category) + '</b><small>' + esc(detail || r.type) + '</small></span>'
        + '<span class="amt ' + (way === 'In' ? 'in' : way === 'Transfer' ? 'save' : 'out') + '">' + sign + money(r.cents) + '</span>';
    if (!actions) return '<div class="entry line">' + summary + '</div>';
    const more = [r.type + (r.mode ? ' · ' + r.mode : ''), r.source === 'Cash' ? '' : 'Paid from ' + r.source, r.goalId ? 'Goal: ' + goalName(r.goalId) : '',
        r.budget ? 'Budget: ' + r.budget : '', r.fxCur ? r.fxCur + ' ' + r.fxAmount : ''].filter(Boolean).join(' · ');
    return '<details class="entry"><summary data-id="' + esc(r.id) + '">' + summary + '</summary><div class="body"><p class="fine">' + esc(shortDay(r.date) + ' · ' + more) + '</p><div class="actions">'
        + button('editTx', 'Edit', 'class="small" data-id="' + esc(r.id) + '"') + button('deleteTx', 'Delete', 'class="small danger" data-id="' + esc(r.id) + '"') + '</div></div></details>';
}

function historyView() {
    const words = txSearch.trim().toLowerCase();
    const rows = sorted(db.records).reverse().filter(r => (histType === 'All' || r.type === histType)
        && (!words || [r.category, r.note, r.type, r.mode, r.date, r.method, paidFrom(r), (r.cents / 100).toFixed(2)].join(' ').toLowerCase().includes(words)));
    const days = new Map();
    for (const r of rows.slice(0, histLimit)) days.set(r.date, [...(days.get(r.date) || []), r]);
    return '<form id="searchForm" class="search"><input name="query" aria-label="Search entries" value="' + esc(txSearch) + '" placeholder="Search entries"><button class="primary">Search</button>'
        + (txSearch ? button('clearSearch', 'Clear') : '') + '</form>'
        + '<div class="chips">' + ['All', ...TYPES].map(t => '<button type="button" data-design="filter" data-value="' + t + '" aria-pressed="' + (histType === t) + '">' + t + '</button>').join('') + '</div>'
        + '<p class="fine muted">' + rows.length + ' of ' + db.records.length + ' entries. Tap one to edit or delete it.</p>'
        + [...days].map(([date, list]) => {
            const spent = sum(list, r => r.type === 'Spending');
            return '<div class="day"><span>' + esc(shortDay(date)) + '</span><span>' + (spent ? 'Spent ' + money(spent) : '') + '</span></div>' + list.map(r => entryRow(r, true)).join('');
        }).join('')
        + (rows.length ? '' : '<div class="empty">Nothing here yet.</div>')
        + (rows.length > histLimit ? '<div class="actions"><button type="button" data-design="older">Show older entries</button></div>' : '');
}

/* ---- Home ---- */
function homeView() {
    const b = balances(db.records), month = nowMonth(), rows = db.records.filter(r => r.date.startsWith(month));
    const accounts = db.accounts || [], info = budgetInfo(db, month);
    const budgets = info.plans.map(p => ({...p, used: sum(info.spending, r => norm(r.budget || r.category) === norm(p.category))}))
        .sort((x, y) => y.used / y.limit - x.used / x.limit).slice(0, 4);
    const line = (label, value, extra = '') => '<div class="line"><span>' + label + '</span><strong class="' + extra + '">' + money(value) + '</strong></div>';
    return (db.records.length ? '' : '<p class="notice">Start with the money you already have: tap Add, choose Income, or Other → Opening balance.</p>')
        + '<div class="home"><section class="panel hero"><div class="label">Available cash</div><div class="big">' + money(b.cash) + '</div>'
        + '<div class="label">Saved and invested ' + money(b.saved) + '</div>'
        + (cardDues(db) > 0 ? '<div class="label">Card dues ' + money(cardDues(db)) + ' · ' + money(b.cash - cardDues(db)) + ' left after paying them</div>' : '') + '</section>'
        + '<section class="panel"><h2>' + new Date().toLocaleString('en-IN', {month: 'long'}) + '</h2>'
        + line('Income', sum(rows, r => r.type === 'Income'), 'in') + line('Spending', sum(rows, r => r.type === 'Spending')) + line('Saving', sum(rows, r => r.type === 'Saving'), 'save')
        + '<div class="actions">' + button('nav', 'Full report', 'data-tab="Reports" class="small"') + '</div></section>'
        + todoPanel()
        + owedPanel()
        + '<section class="panel"><h2>Accounts</h2>' + (accounts.length
            ? accounts.map(a => line(esc(a.name), accountBalance(db, a))).join('') + '<div class="actions">' + button('nav', 'Check balances', 'data-tab="Accounts" class="small"') + '</div>'
            : '<p class="fine">Add your bank accounts and cash in hand to see where your money is.</p><div class="actions">' + button('nav', 'Add accounts', 'data-tab="Accounts" class="small"') + '</div>') + '</section>'
        + '<section class="panel"><h2>Budgets this month</h2>' + (budgets.length
            ? budgets.map(p => '<div class="line"><span>' + esc(p.category) + '</span><strong class="' + (p.used > p.limit ? 'over' : '') + '">' + money(p.used) + ' / ' + money(p.limit) + '</strong></div>' + progress(p.used, p.limit)).join('')
            : '<p class="fine">No monthly limits set.</p>')
        + '<div class="actions">' + button('nav', budgets.length ? 'All budgets' : 'Set a budget', 'data-tab="Budgets" class="small"') + '</div></section>'
        + '<section class="panel wide"><h2>Recent entries</h2>' + (db.records.length
            ? sorted(db.records).reverse().slice(0, 6).map(r => entryRow(r, false)).join('') + '<div class="actions">' + button('nav', 'See all', 'data-tab="History" class="small"') + '</div>'
            : '<p class="fine">Your entries will show here.</p>') + '</section></div>';
}

/* ---- Quick add: the same form and field names, arranged for speed ---- */
const STARTERS = {Spending: ['Food', 'Travel', 'Groceries', 'Bills', 'Shopping', 'Fuel'], Income: ['Salary', 'Interest', 'Refund', 'Pension'], Saving: ['SIP', 'RD', 'Stocks'], Other: []};

function quickAdd() {
    const form = $('#txForm');
    if (!form) return;
    const editor = $('#editor'), t = txDraft;
    [...$('#view').children].forEach(child => { if (child !== editor) child.remove(); });
    editor.querySelector('h2')?.remove();
    editor.querySelector(':scope > p.fine')?.remove();
    const label = name => form.querySelector('[name="' + name + '"]')?.closest('label');
    const block = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
    const grids = [...form.querySelectorAll(':scope > .grid')];
    const hints = [...form.querySelectorAll(':scope > p.fine')];

    const types = block('chips types', TYPES.map(x => '<button type="button" data-design="type" data-value="' + x + '" aria-pressed="' + (x === t.type) + '">' + x + '</button>').join(''));
    const used = new Map();
    /* Ranked over recent entries, so old one-off names drop away. */
    for (const r of sorted(db.records).filter(r => r.type === t.type && r.category !== ADJUST).slice(-60)) used.set(r.category, (used.get(r.category) || 0) + 1);
    const common = used.size ? [...used].sort((a, b) => b[1] - a[1]).slice(0, 8).map(x => x[0]) : STARTERS[t.type];
    const chips = block('chips categories', common.map(c => '<button type="button" data-design="category" data-value="' + esc(c) + '" aria-pressed="' + (c === t.category) + '">' + esc(c) + '</button>').join(''));

    const more = form.querySelector(':scope > details'), moreGrid = more.querySelector('.grid');
    const source = label('source'), budget = label('budgetCategory'), goal = label('goalId');
    const spendingGoal = t.type !== 'Saving' && t.mode !== 'Savings withdrawn';
    moreGrid.prepend(...[source, spendingGoal ? goal : null, budget].filter(Boolean));
    if (t.source && t.source !== 'Cash' && source) more.open = true;
    more.querySelector('summary').textContent = 'More details (optional)';

    const when = block('grid when', '');
    when.append(label('date'), label('note'));
    label('type').hidden = true;
    label('amount').classList.add('amount');
    const repayNote = label('loanId') ? hints.shift() : null;
    const parts = [types, label('type'), label('amount'), label('mode'), label('loanId'), label('cardPick'), label('debtPick'), repayNote, chips.childElementCount ? chips : null,
        label('category'), label('accountId'), when, spendingGoal ? null : goal, more, form.querySelector(':scope > .actions'), ...hints, form.querySelector('datalist')];
    form.append(...parts.filter(Boolean));
    grids.forEach(g => g.remove());
    form.querySelector('.actions button.primary').lastChild.textContent = editTx ? 'Save changes' : 'Save';
}

/* ---- Accounts ---- */
const fold = (key, title, body, forced) => '<details class="panel fold" data-fold="' + esc(key) + '"' + (forced || openFolds.has(key) ? ' open' : '') + '><summary>' + title + '</summary>' + body + '</details>';
document.addEventListener('toggle', e => {
    const key = e.target.dataset?.fold;
    if (key) e.target.open ? openFolds.add(key) : openFolds.delete(key);
}, true);

accountsView = function () {
    const accounts = db.accounts || [];
    const names = Object.fromEntries(accounts.map(a => [a.id, a.name]));
    const total = accounts.reduce((n, a) => n + accountBalance(db, a), 0);
    const cash = balances(db.records).cash;
    const untagged = accounts.length ? db.records.filter(r => !r.accountId && !isCardPurchase(r) && r.category !== ADJUST && (r.ct || 0) > Math.min(...accounts.map(a => a.at)) && r.date >= accounts.map(a => a.since).sort()[0]).length : 0;
    const choices = accounts.map(a => [a.id, a.name]);
    const summary = !accounts.length
        ? '<p class="fine">Add each bank account and the cash in your pocket, with what they hold right now. Your old entries stay as they are.</p>'
        : '<div class="label">All accounts</div><div class="big">' + money(total) + '</div><div class="line"><span>App available cash</span><strong>' + money(cash) + '</strong></div>'
            + '<div class="line"><span>Difference</span><strong class="' + (total === cash ? 'in' : 'over') + '">' + money(total - cash) + '</strong></div>'
            + (untagged ? '<p class="notice warning">' + untagged + ' newer transaction(s) have no account, so these balances do not include them.</p>' : '')
            + (total === cash ? '<p class="notice">The app and your accounts balance.</p>'
                : untagged ? '<p class="fine">To balance, first tap each account and type its real balance.</p>'
                    : '<p class="fine">Once every account and your pocket cash are added, record the difference so the app matches your real money.</p><div class="actions"><button type="button" class="primary" data-accact="balance">Make the app match my accounts</button></div>');
    return '<section class="panel hero">' + summary + '</section>'
        + accounts.map(a => fold('account:' + a.id, '<span class="what"><b>' + esc(a.name) + '</b><small>' + esc(a.kind) + '</small></span><span class="amt">' + money(accountBalance(db, a)) + '</span>',
            '<form class="setBalance" data-id="' + esc(a.id) + '">' + input('actual', a.name + ': real balance now (INR)', '', 'number', 'required min="0" step="0.01"')
            + '<div class="actions"><button class="primary">Check and correct</button><button type="button" data-accact="remove" data-id="' + esc(a.id) + '">Remove</button></div></form>')).join('')
        + fold('add', 'Add an account', '<form id="accountForm"><div class="grid">'
            + input('name', 'Name (e.g. Main bank, Pocket)', '', 'text', 'required maxlength="60"') + select('accountKind', 'Kind', ACC_KINDS, 'Bank account')
            + input('actual', 'Actual balance now (INR)', '', 'number', 'required min="0" step="0.01"') + '</div><div class="actions"><button class="primary">Add account</button></div></form>', !accounts.length)
        + (accounts.length > 1 ? fold('move', 'Move money between accounts', '<p class="fine">ATM withdrawal, bank to bank or wallet top-up. It is not income or spending.</p><form id="transferForm"><div class="grid">'
            + select('moveFrom', 'From', choices, accounts[0].id) + select('moveTo', 'To', choices, accounts[1].id)
            + input('amount', 'Amount (INR)', '', 'number', 'required min="0.01" step="0.01"') + input('date', 'Date', today(), 'date', 'required max="' + today() + '"')
            + '</div><div class="actions"><button class="primary">Record transfer</button></div></form>'
            + (db.transfers || []).slice().reverse().slice(0, 10).map(x => '<p class="fine">' + x.date + ' · ' + esc(names[x.from]) + ' → ' + esc(names[x.to]) + ' · ' + money(x.cents) + ' <button type="button" class="small" data-accact="removeTransfer" data-id="' + esc(x.id) + '">Delete</button></p>').join('')) : '')
        + investmentsView();
};

/* ---- More and the feature guide ---- */
function moreView() {
    const light = document.body.classList.contains('light');
    return '<div class="menu">' + ['History', 'Debts', 'Worth', 'Goals', 'Budgets', 'Reports', 'Calc', 'Sync', 'Export / Backup', 'Account', 'Guide', 'Help'].map(page).join('')
        + '<button type="button" data-design="theme">' + icon(light ? 'moon' : 'sun') + '<span>' + (light ? 'Dark colours' : 'Light colours') + '</span></button>'
        + '<button type="button" data-design="lock">' + icon('lock') + '<span>Lock</span></button></div>';
}

const GUIDE = [
    ['Record', 'plus', [['Quick add', 'Amount, category, Save', 'Transactions'], ['Every kind of money', 'Spending, income, saving, lending, borrowing', 'Transactions'],
        ['UPI, card, foreign', 'Open “More details” when adding', 'Transactions'], ['Your accounts', 'Bank, cash in hand, wallet, transfers', 'Accounts'], ['Cards and loans', 'Card dues, bills and EMIs', 'Debts']]],
    ['Plan', 'goals', [['Planner', 'Checklist by day, month and year', 'Planner'], ['Repeating entries', 'Rent, SIP or salary recorded in two taps', 'Planner'], ['Goals', 'Save towards something by a date', 'Goals'], ['Budgets', 'Monthly limits by category', 'Budgets'], ['Investments', 'SIP, stocks and RD you put in', 'Accounts']]],
    ['Track', 'overview', [['Home', 'Cash, accounts and this month', 'Overview'], ['History', 'Find and fix any entry', 'History'], ['Reports', 'Month and year totals', 'Reports'], ['Net worth', 'What you have, less what you owe', 'Worth'], ['Calculators', 'EMI, SIP, fixed and recurring deposit', 'Calc'], ['Excel', 'Download exact dates', 'Export / Backup']]],
    ['Keep safe', 'shield', [['Encrypted account', 'Password and recovery key', 'Account'], ...(onAndroid ? [['Fingerprint unlock', 'Turn it on for each account', 'Account']] : []),
        ['Back up and share', 'Save or send your locked account file', 'Account'], ['More than one account', 'Add and switch accounts', 'Account'], ['Sync devices', 'Automatic on the same Wi-Fi, or a backup file', 'Sync']]]
];

function guideView() {
    return '<div class="guide">' + GUIDE.map(([title, mark, items]) => '<section class="panel"><h2><span class="mark">' + icon(mark) + '</span>' + title + '</h2>'
        + items.map(([name, text, to]) => button('nav', '<span class="what"><b>' + esc(name) + '</b><small>' + esc(text) + '</small></span>' + icon('arrow'), 'data-tab="' + to + '"')).join('') + '</section>').join('')
        + '</div><section class="panel"><h2>How it fits together</h2><ol class="steps"><li>Record the money you have</li><li>Set budgets, goals and your checklist</li><li>Add spending and saving as they happen</li><li>Check Home, reports and your account balances</li></ol></section>';
}

/* ---- Accounts kept on this device ---- */
const deviceAccounts = async () => (await window.desktop.listAccounts?.()) || {accounts: [], selected: ''};

async function switchTo(email) {
    if (writeBusy) throw Error('Wait for the current save to finish.');
    await window.desktop.switchAccount({email});
    location.reload();
}

function chip() {
    $('#accountBtn').innerHTML = icon('user') + '<span>' + esc(accountName.split(' ')[0] || 'Account') + '</span>';
    $('#accountBtn').setAttribute('aria-label', 'Accounts: signed in as ' + accountName);
    $('#helpBtn').hidden = false;
    $('#lockBtn').innerHTML = icon('lock');
    document.body.classList.add('inside');
}

const baseAccountView = accountView;
accountView = function () {
    const ready = baseAccountView();
    $('#view').insertAdjacentHTML('afterbegin', '<section class="panel"><h2>Accounts on this device</h2><div id="deviceAccounts"></div><div class="actions"><button type="button" data-design="addAccount">Add another account</button></div></section>');
    $('#encryptedBackup').insertAdjacentHTML('afterend', '<button type="button" id="shareBackup">' + icon('arrow') + 'Share encrypted account</button><p class="fine">The file stays locked with your password or recovery key. Send it only to yourself or someone who should have this account.</p>');
    $('#shareBackup').onclick = async () => {
        try { status(await window.desktop.shareBackup() ? 'Encrypted account file ready to share.' : 'Sharing cancelled.'); } catch (error) { status(error.message); }
    };
    deviceAccounts().then(({accounts}) => {
        const list = $('#deviceAccounts');
        if (!list) return;
        list.innerHTML = accounts.map(a => {
            const here = a.email === accountEmail.trim().toLowerCase();
            return '<div class="line"><span class="what"><b>' + esc(a.name) + '</b><small>' + esc(a.email) + (a.quick ? ' · fingerprint on' : '') + '</small></span>'
                + (here ? '<span class="tag">Signed in</span>' : '<button type="button" class="small" data-design="switch" data-value="' + esc(a.email) + '">Switch</button>') + '</div>';
        }).join('');
    }).catch(error => status(error.message));
    return ready;
};

const baseAuthView = authView;
authView = function (mode = 'login', message = '') {
    baseAuthView(mode, message);
    if (mode !== 'login') return;
    const form = $('#authForm');
    deviceAccounts().then(({accounts, selected}) => {
        if (authMode !== 'login' || $('#authForm') !== form || !accounts.length) return;
        if (selected === '+') $('#authMessage').textContent = 'To add another account, use “Create account” or “Import encrypted account backup” below.';
        form.insertAdjacentHTML('beforebegin', '<div class="who">' + accounts.map(a => '<button type="button" data-design="signin" data-value="' + esc(a.email) + '" data-quick="' + a.quick + '">'
            + icon(a.quick ? 'shield' : 'user') + '<span class="what"><b>' + esc(a.name) + '</b><small>' + esc(a.email) + (a.quick ? ' · tap for fingerprint' : '') + '</small></span></button>').join('') + '</div>');
        const known = accounts.find(a => a.email === selected) || (accounts.length === 1 ? accounts[0] : null);
        if (known && !form.elements.email.value) form.elements.email.value = known.email;
    }).catch(() => undefined);
};

/* ---- Put it together ---- */
const layeredRender = render;
render = function () {
    layeredRender();
    const titles = {Overview: 'Home', Transactions: editTx ? 'Edit entry' : 'Add entry', Guide: 'What you can do', More: 'More'};
    $('#title').textContent = titles[tab] || PAGES[tab]?.[0] || tab;
    if (tab === 'Overview') $('#view').innerHTML = homeView();
    else if (tab === 'History') $('#view').innerHTML = historyView();
    else if (tab === 'Transactions') quickAdd();
    else if (tab === 'More') $('#view').innerHTML = moreView();
    else if (tab === 'Guide') $('#view').innerHTML = guideView();
    else if (tab === 'Reports') { $('#view').innerHTML = dashboard(); decorate(); }
    else if (tab === 'Account') accountView();
    drawNav();
};

const layeredEnter = enter;
enter = function (r) {
    layeredEnter(r);
    openFolds.clear();
    chip();
    window.desktop.firstRun?.().then(first => {
        if (first && tab === 'Overview') nav('Guide');
    }).catch(() => undefined);
};

const layeredSubmit = submitTx;
submitTx = async function () {
    const editing = Boolean(editTx), before = revision;
    await layeredSubmit();
    if (revision === before) return;
    const said = $('#status').textContent;
    if (editing) nav('History');
    window.scrollTo(0, 0);
    status(said);
};

document.addEventListener('click', async e => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    /* app.js loads the entry into the form; these take the person to it, or back. */
    if (action === 'editTx' && tab !== 'Transactions' && editTx) return nav('Transactions');
    if (action === 'cancelTx') return nav('History');
    const el = e.target.closest('[data-design]');
    if (!el) return;
    const what = el.dataset.design, value = el.dataset.value;
    try {
        if (what === 'filter') { histType = value; histLimit = 100; render(); }
        if (what === 'older') { histLimit += 200; render(); }
        if (what === 'type') { const s = $('#type'); s.value = value; s.dispatchEvent(new Event('change', {bubbles: true})); }
        if (what === 'category') {
            $('#category').value = value;
            el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === el)));
        }
        if (what === 'theme') { $('#theme').click(); render(); }
        if (what === 'lock') $('#lockBtn').click();
        if (what === 'switch') await switchTo(value);
        if (what === 'addAccount') await switchTo('+');
        if (what === 'signin') {
            $('#authForm').elements.email.value = value;
            $('#authForm').elements.password.focus();
            if (el.dataset.quick === 'true') await window.desktop.quickUnlock({email: value});
        }
    } catch (error) {
        if ($('#workspace').hidden) $('#authMessage').textContent = error.message;
        else status(error.message);
    }
});

$('#accountBtn').onclick = () => nav('Account');
$('#helpBtn').onclick = () => nav('Guide');
$('#helpBtn').innerHTML = icon('help');
$('#lockBtn').innerHTML = icon('lock');
const fit = () => document.body.classList.toggle('compact', window.innerWidth < 860);
window.addEventListener('resize', fit);
fit();
/* Replace the first screen so the account list appears. */
if (!signedIn) authView(authMode);
