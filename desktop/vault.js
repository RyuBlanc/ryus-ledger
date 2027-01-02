'use strict';
/* Desktop twin of Vault.java: same file format, so backups and sync work both ways. */
const crypto = require('crypto'), fs = require('fs'), path = require('path');

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hexOk = (v, n) => typeof v === 'string' && new RegExp('^[a-f0-9]{' + n * 2 + '}$').test(v);

function email(value) {
    const e = String(value ?? '').trim().toLowerCase();
    if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw Error('Enter a valid email-shaped local login label.');
    return e;
}
function password(value) {
    if (typeof value !== 'string' || value.length < 14 || value.length > 256) throw Error('Use a passphrase of 14–256 characters.');
    return value;
}
function recovery(value) {
    const r = String(value ?? '').replace(/[\s-]/g, '').toLowerCase();
    if (!hexOk(r, 32)) throw Error('Enter the complete 64-character recovery key.');
    return r;
}
const newRecovery = () => crypto.randomBytes(32).toString('hex').match(/.{8}/g).join('-');

function seal(key, data, aad) {
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(aad));
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    return {iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), data: body.toString('base64')};
}
function open(key, box, aad) {
    if (!box || !hexOk(box.iv, 12) || !hexOk(box.tag, 16) || typeof box.data !== 'string' || box.data.length > 24e6) throw Error('Invalid encrypted metadata.');
    const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'hex'), {authTagLength: 16});
    d.setAAD(Buffer.from(aad));
    d.setAuthTag(Buffer.from(box.tag, 'hex'));
    return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]);
}
const derive = (secret, salt) => crypto.scryptSync(secret, salt, 32, {N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024});
function wrap(secret, master, aad) {
    const salt = crypto.randomBytes(16);
    return {salt: salt.toString('hex'), box: seal(derive(secret, salt), master, aad)};
}
function unwrap(secret, wrapper, aad) {
    if (!hexOk(wrapper?.salt, 16)) throw Error('Invalid encrypted metadata.');
    const master = open(derive(secret, Buffer.from(wrapper.salt, 'hex')), wrapper.box, aad);
    if (master.length !== 32) throw Error('Invalid master key.');
    return master;
}
function ledger(data) {
    if (!data || !Array.isArray(data.records) || !Array.isArray(data.goals) || !Array.isArray(data.budgets)
        || data.records.length > 20000 || data.goals.length > 1000 || data.budgets.length > 5000
        || Buffer.byteLength(JSON.stringify(data)) > 1e7) throw Error('Ledger exceeds supported limits.');
    return data;
}
function check(v, account) {
    if (v?.schema !== 'ryu-encrypted-vault-v1' || v.email !== account || typeof v.name !== 'string' || v.name.length > 80
        || typeof v.id !== 'string' || typeof v.revision !== 'string' || !v.password?.box || !v.recovery?.box || !v.ledger) throw Error('Invalid account backup.');
    return v;
}

class Vault {
    constructor(dir) { this.dir = dir; this.session = null; this.master = null; fs.mkdirSync(dir, {recursive: true}); }
    file(account) { return path.join(this.dir, sha(account) + '.vault.json'); }
    read(account) { return check(JSON.parse(fs.readFileSync(this.file(account), 'utf8')), account); }
    /* Name and login label of every account kept on this computer. Both are stored unencrypted. */
    list() {
        return fs.readdirSync(this.dir).filter(n => n.endsWith('.vault.json')).map(n => {
            try {
                const v = JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'));
                return v.schema === 'ryu-encrypted-vault-v1' && typeof v.name === 'string' && this.file(v.email) === path.join(this.dir, n)
                    ? {email: v.email, name: v.name} : null;
            } catch { return null; }
        }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    }
    write(v, exclusive) {
        const target = this.file(v.email);
        if (exclusive && fs.existsSync(target)) throw Error('This account is already on this device. Sign in, then use Sync, then Merge an encrypted backup.');
        fs.writeFileSync(target + '.tmp', JSON.stringify(v), {mode: 0o600, flush: true});
        fs.renameSync(target + '.tmp', target);
    }
    need() { if (!this.session) throw Error('Sign in first.'); }
    lock() { this.master?.fill(0); this.master = null; this.session = null; }
    data(v, key) { return ledger(JSON.parse(open(key, v.ledger, v.id + ':ledger'))); }
    result() { this.need(); const s = this.session; return {name: s.name, email: s.email, revision: s.revision, data: this.data(s, this.master)}; }

    register(q) {
        if (this.session) throw Error('Sign out first.');
        const account = email(q.email), pass = password(q.password), name = String(q.name ?? '').trim();
        if (!name || name.length > 80) throw Error('Enter a name up to 80 characters.');
        const master = crypto.randomBytes(32), key = newRecovery(), id = crypto.randomUUID();
        const v = {schema: 'ryu-encrypted-vault-v1', id, email: account, name, revision: crypto.randomUUID(), createdAt: new Date().toISOString(),
            password: wrap(pass, master, id + ':password'), recovery: wrap(recovery(key), master, id + ':recovery'),
            ledger: seal(master, Buffer.from('{"records":[],"goals":[],"budgets":[]}'), id + ':ledger')};
        this.write(v, true);
        this.session = v; this.master = master;
        return {...this.result(), recoveryKey: key};
    }
    login(q) {
        if (this.session) throw Error('Sign out first.');
        try {
            const v = this.read(email(q.email)), master = unwrap(String(q.password).slice(0, 257), v.password, v.id + ':password');
            this.data(v, master);
            this.session = v; this.master = master;
        } catch {
            throw Error('Sign-in details are incorrect, or the account cannot be decrypted.');
        }
        return this.result();
    }
    save(q) {
        this.need();
        const data = ledger(q.data);
        if (q.revision !== this.session.revision || this.read(this.session.email).revision !== q.revision) throw Error('Account changed. Sign out and sign in again.');
        const v = {...this.session, revision: crypto.randomUUID()};
        v.ledger = seal(this.master, Buffer.from(JSON.stringify(data)), v.id + ':ledger');
        this.write(v); this.session = v;
        return {revision: v.revision};
    }
    verify(current) {
        this.need();
        try {
            if (!unwrap(String(current), this.session.password, this.session.id + ':password').equals(this.master)) throw Error();
        } catch { throw Error('Current password is incorrect.'); }
    }
    change(q) {
        const next = password(q.newPassword);
        this.verify(q.currentPassword);
        const v = {...this.session, password: wrap(next, this.master, this.session.id + ':password')};
        this.write(v); this.session = v;
        return {ok: true};
    }
    rotate(q) {
        this.verify(q.currentPassword);
        const key = newRecovery(), v = {...this.session, recovery: wrap(recovery(key), this.master, this.session.id + ':recovery')};
        this.write(v); this.session = v;
        return {recoveryKey: key};
    }
    recover(q) {
        if (this.session) throw Error('Sign out first.');
        const next = password(q.newPassword), key = newRecovery();
        try {
            const v = this.read(email(q.email)), master = unwrap(recovery(q.recoveryKey), v.recovery, v.id + ':recovery');
            this.data(v, master);
            v.password = wrap(next, master, v.id + ':password');
            v.recovery = wrap(recovery(key), master, v.id + ':recovery');
            this.write(v);
        } catch {
            throw Error('Recovery details are incorrect, or the account cannot be decrypted.');
        }
        return {recoveryKey: key};
    }
    backup() { this.need(); return JSON.stringify(this.session, null, 2); }
    restore(text) {
        if (this.session) throw Error('Sign out before importing an account.');
        const v = JSON.parse(text), account = email(v.email);
        check(v, account);
        this.write(v, true);
        return {email: account};
    }
    mergeSource(text) {
        this.need();
        const v = JSON.parse(text);
        check(v, email(v.email));
        if (v.id !== this.session.id) throw Error('This backup belongs to a different account.');
        return {data: this.data(v, this.master)};
    }
    /* Signs the short messages automatic sync sends, with a key of its own made from the account key. */
    mac(text) {
        this.need();
        const key = crypto.createHmac('sha256', this.master).update('ryu-sync-hello-v1').digest();
        return crypto.createHmac('sha256', key).update(text).digest('hex');
    }
    syncSeal(data) {
        this.need();
        const id = this.session.id;
        return {schema: 'ryu-sync-v1', id, ledger: seal(this.master, Buffer.from(JSON.stringify(ledger(data))), id + ':sync')};
    }
    syncOpen(m) {
        this.need();
        const id = this.session.id;
        if (m?.schema !== 'ryu-sync-v1' || m.id !== id) throw Error('The other device is signed in to a different account.');
        return {data: ledger(JSON.parse(open(this.master, m.ledger, id + ':sync')))};
    }
}
module.exports = {Vault};
