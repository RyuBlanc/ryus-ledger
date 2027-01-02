'use strict';
/*
 * Automatic sync: finds this account's other devices on the same network. Twin of AutoSync.java.
 * A hello says "a device with this account is listening here, and its ledger looks like this".
 * It is signed with a key made from the account key, so other accounts and other people cannot fake
 * or read it. The ledger itself travels encrypted, exactly as in sync.js.
 * Deciding when to sync is done by auto.js, which asks with poll() every few seconds.
 */
const dgram = require('dgram'), net = require('net'), os = require('os');
const {Sync, send, receive} = require('./sync');

const UDP = 47616, KIND = 'ryu-hello-v1', RECENT = 12000, HELD = 45000;

/* The broadcast address of every private network this computer is on. */
function broadcasts() {
    const all = new Set(['255.255.255.255']);
    for (const a of Object.values(os.networkInterfaces()).flat()) {
        if (a.family !== 'IPv4' || a.internal) continue;
        const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
        all.add(ip.map((n, i) => n | (~mask[i] & 255)).join('.'));
    }
    return [...all];
}

class AutoSync {
    /* id: a random name for this install. targets: 'ip:port' list used instead of broadcasting. */
    constructor(vault, id, {port, targets} = {}) {
        this.vault = vault; this.id = id; this.port = port || UDP; this.targets = targets;
        this.sync = new Sync(vault);
        this.reset();
    }
    reset() {
        this.udp = this.server = this.waiting = this.incoming = this.starting = null;
        this.peers = new Map();
        this.state = '';
        this.busy = false;
    }
    start() {
        this.starting ||= (async () => {
            const server = this.server = net.createServer(socket => this.accept(socket));
            const udp = this.udp = dgram.createSocket({type: 'udp4', reuseAddr: true});
            server.on('error', () => {});
            await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '0.0.0.0', resolve); });
            udp.on('message', (bytes, from) => this.heard(bytes, from));
            await new Promise((resolve, reject) => {
                udp.once('error', reject);
                udp.bind(this.port, () => { udp.setBroadcast(true); udp.on('error', () => {}); resolve(); });
            });
        })().catch(error => { this.stop(); throw Error('Automatic sync cannot start: ' + error.message); });
        return this.starting;
    }
    stop() {
        try { this.udp?.close(); } catch { /* already closed */ }
        this.server?.close();
        this.waiting?.destroy();
        this.sync.stop();
        this.reset();
    }
    sign(d, p, s, r) { return this.vault.mac([KIND, d, p, s, r].join('|')); }
    hello(address, port, reply) {
        if (!this.udp || !this.server?.address()) return;
        const d = this.id, p = this.server.address().port, s = this.state, r = reply ? 1 : 0;
        this.udp.send(JSON.stringify({ryu: KIND, d, p, s, r, m: this.sign(d, p, s, r)}), port, address, () => {});
    }
    heard(bytes, from) {
        try {
            if (bytes.length > 600 || !this.state) return;
            const h = JSON.parse(bytes);
            if (h.ryu !== KIND || h.d === this.id || typeof h.d !== 'string' || !(h.p > 0 && h.p < 65536) || h.m !== this.sign(h.d, h.p, h.s, h.r)) return;
            this.peers.set(h.d, {d: h.d, address: from.address + ':' + h.p, s: h.s, seen: Date.now()});
            /* Answer a broadcast directly, so it is enough for one side to hear the other. */
            if (!h.r) this.hello(from.address, from.port, true);
        } catch { /* not for us */ }
    }
    async accept(socket) {
        try {
            const request = await receive(socket, 30000);
            let data;
            try { data = this.vault.syncOpen(request).data; }
            catch { send(socket, {error: 'The other device is signed in to a different account.'}); return socket.end(); }
            /* One at a time; refusing while we are connecting out avoids two devices waiting on each other. */
            if (this.busy || this.waiting && Date.now() - this.since < HELD) { send(socket, {error: 'busy'}); return socket.end(); }
            this.waiting?.destroy();
            this.waiting = socket;
            this.incoming = data;
            this.since = Date.now();
            socket.setTimeout(HELD, () => socket.destroy());
        } catch { socket.destroy(); }
    }
    /* Says hello, and returns who else is here and any ledger waiting to be merged. */
    async poll(ledgerState) {
        await this.start();
        this.state = this.vault.mac('state|' + ledgerState).slice(0, 32);
        for (const target of this.targets || broadcasts().map(a => a + ':' + this.port)) {
            const [address, port] = target.split(':');
            this.hello(address, +port, false);
        }
        const peers = [...this.peers.values()].filter(p => Date.now() - p.seen < RECENT);
        const out = {me: this.id, mine: this.state, peers: peers.map(({d, address, s}) => ({d, address, s}))};
        if (this.incoming) { out.incoming = this.incoming; this.incoming = null; }
        return out;
    }
    async connect(address, data) {
        this.busy = true;
        try { return await this.sync.connect(address, data); }
        finally { this.busy = false; }
    }
    reply(data) {
        const socket = this.waiting;
        if (!socket || socket.destroyed) throw Error('The other device stopped waiting.');
        this.waiting = null;
        send(socket, this.vault.syncSeal(data));
        socket.end();
        return true;
    }
}
module.exports = {AutoSync};
