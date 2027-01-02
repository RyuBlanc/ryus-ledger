'use strict';
/*
 * Automatic sync. While signed in, and while it is switched on, this asks every few seconds who else
 * is here with the same account, and merges with any device whose ledger differs. Finding devices and
 * moving the encrypted ledger happen in native code (AutoSync); merging is the same as by hand.
 */
const AUTO_EVERY = 3000;
let autoTimer = 0, autoRunning = false, autoMerging = false;
let autoNow = {on: false, found: 0, behind: 0, problem: '', at: ''};
const autoTried = new Map();

/* A short fingerprint of what the ledger holds. Entry numbers and edit times may differ between devices. */
let fingerprinted = null, fingerprint = '';
function ledgerState(data) {
    if (data === fingerprinted) return fingerprint;
    const item = o => JSON.stringify(Object.keys(o).filter(k => !['seq', 'mt'].includes(k) && o[k] !== '').sort().map(k => [k, o[k]]));
    const text = LISTS.map(list => (data[list] || []).map(item).sort().join('\n')).join('\f');
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 2654435761);
        b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    fingerprinted = data;
    return fingerprint = text.length + '-' + (b >>> 0).toString(16) + (a >>> 0).toString(16);
}

/* A screen redrawn by a sync must not lose what the person is typing. */
function keepTyped() {
    const fields = () => [...document.querySelectorAll('#view form')].flatMap(form =>
        [...form.elements].filter(el => el.name && el.type !== 'submit' && el.type !== 'button').map(el => [(form.id || form.dataset.id) + '/' + el.name, el]));
    const typed = new Map(fields().map(([key, el]) => [key, el.value]));
    const focus = fields().find(([, el]) => el === document.activeElement);
    const caret = focus && [focus[1].selectionStart, focus[1].selectionEnd];
    const open = [...document.querySelectorAll('#view details')].map(d => d.open), top = window.scrollY;
    return () => {
        for (const [key, el] of fields()) {
            if (!typed.has(key)) continue;
            const value = typed.get(key);
            if (el.tagName !== 'SELECT' || [...el.options].some(o => o.value === value)) el.value = value;
            if (focus && focus[0] === key) {
                el.focus({preventScroll: true});
                if (caret[0] !== null && caret[0] !== undefined) el.setSelectionRange(...caret);
            }
        }
        document.querySelectorAll('#view details').forEach((d, i) => { if (open[i]) d.open = true; });
        window.scrollTo(0, top);
    };
}

/* Merges another device's ledger in. Returns without writing anything when there is nothing new. */
async function autoMerge(outbound, theirs) {
    while (writeBusy) await new Promise(done => setTimeout(done, 100));
    const mine = outbound || db, other = outbound ? db : theirs;
    if (ledgerState(mergeLedgers(mine, other)) === ledgerState(db)) return;
    const before = db.records.length;
    autoMerging = true;
    try {
        /* No wait between reading db above and saving here, so nothing added meanwhile is lost. */
        await saveMerged(mine, other);
    } finally { autoMerging = false; }
    /* An item open for editing may have been deleted on the other device. */
    const gone = (id, list) => id && !(db[list] || []).some(o => o.id === id);
    if (gone(editTx, 'records')) { resetTx(); render(); }
    if (gone(editGoal, 'goals')) { resetGoal(); render(); }
    if (gone(planEdit, 'plans')) { planEdit = ''; render(); }
    const added = db.records.length - before;
    status('Updated from your other device' + (added > 0 ? ': ' + added + ' new entr' + (added === 1 ? 'y.' : 'ies.') : '.'));
}

async function autoStep() {
    const seen = await window.desktop.autoPoll({state: ledgerState(db)});
    autoNow.on = seen.on;
    const peers = seen.peers || [];
    autoNow.found = peers.length;
    autoNow.behind = peers.filter(p => p.s !== seen.mine).length;
    if (!seen.on) return;

    if (seen.incoming) {
        await autoMerge(null, fromPeer(seen.incoming));
        await window.desktop.autoReply({data: forPeer(db)});
        autoNow.problem = '';
        autoNow.at = new Date().toLocaleTimeString('en-IN', {hour: 'numeric', minute: '2-digit'});
        return;
    }
    for (const peer of peers) {
        if (peer.s === seen.mine) { autoTried.delete(peer.d); continue; }
        const pair = seen.mine + ' ' + peer.s;
        let tried = autoTried.get(peer.d);
        if (tried?.pair !== pair) autoTried.set(peer.d, tried = {pair, beats: 0, done: false, after: 0});
        tried.beats++;
        /* One of the two starts. The other steps in only if nothing has happened for a while. */
        if (tried.done || Date.now() < tried.after || tried.beats < (seen.me > peer.d ? 5 : 2)) continue;
        try {
            const reply = await window.desktop.autoConnect({address: peer.address, data: forPeer(db)});
            await autoMerge(fromPeer(reply.data), null);
            /* If the two still differ after this, do not repeat it until something changes. */
            tried.done = true;
            autoNow.problem = '';
            autoNow.at = new Date().toLocaleTimeString('en-IN', {hour: 'numeric', minute: '2-digit'});
        } catch (error) {
            tried.after = Date.now() + 12000;
            if (error.message !== 'busy') autoNow.problem = error.message;
        }
        return;
    }
}

async function autoBeat() {
    clearTimeout(autoTimer);
    if (!signedIn || autoRunning) return;
    autoRunning = true;
    try {
        await autoStep();
    } catch (error) {
        autoNow.problem = error.message;
    } finally {
        autoRunning = false;
    }
    drawAutoState();
    clearTimeout(autoTimer);
    if (autoNow.on) autoTimer = setTimeout(autoBeat, AUTO_EVERY);
}

function autoText() {
    if (!autoNow.on) return 'Off on this device.';
    if (autoNow.problem) return 'On. Could not sync just now: ' + autoNow.problem;
    if (!autoNow.found) return 'On. Looking for your other devices. Open the app on the other one, signed in, with this switched on.';
    const devices = autoNow.found + ' other device' + (autoNow.found === 1 ? '' : 's');
    return (autoNow.behind ? 'Found ' + devices + '. Bringing them up to date…' : 'Up to date with ' + devices + '.') + (autoNow.at ? ' Last exchange at ' + autoNow.at + '.' : '');
}

function drawAutoState() {
    const line = $('#autoState'), toggle = $('#autoToggle');
    if (line && line.textContent !== autoText()) line.textContent = autoText();
    if (toggle) {
        toggle.textContent = autoNow.on ? 'Turn off' : 'Turn on';
        toggle.className = autoNow.on ? '' : 'primary';
    }
}

function autoPanel() {
    return '<section class="panel"><h2>Automatic sync</h2><p class="fine">Turn this on on each of your devices. While the app is open and signed in to the same account on the same Wi-Fi, they find each other and stay up to date. Nothing goes over the internet.'
        + (onAndroid ? '' : ' If the computer asks to allow the app on your network, choose Allow on private networks.')
        + '</p><p class="notice" id="autoState">' + esc(autoText()) + '</p><div class="actions"><button type="button" id="autoToggle" data-auto="toggle" class="' + (autoNow.on ? '' : 'primary') + '">' + (autoNow.on ? 'Turn off' : 'Turn on') + '</button></div></section>';
}

const unsyncedRender = render, unsyncedEnter = enter;

render = function () {
    const restore = autoMerging ? keepTyped() : null;
    unsyncedRender();
    if (tab === 'Sync') $('#view').insertAdjacentHTML('afterbegin', autoPanel());
    restore?.();
};

enter = function (r) {
    autoTried.clear();
    autoNow = {on: false, found: 0, behind: 0, problem: '', at: ''};
    unsyncedEnter(r);
    autoBeat();
};

$('#view').addEventListener('click', async e => {
    if (!e.target.closest('[data-auto]')) return;
    try {
        const on = !autoNow.on;
        await window.desktop.autoSet({on});
        autoNow = {on, found: 0, behind: 0, problem: '', at: ''};
        drawAutoState();
        await autoBeat();
    } catch (error) {
        status(error.message);
    }
});
