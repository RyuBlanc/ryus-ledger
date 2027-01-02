'use strict';
/* Same wire format as Sync.java: 4-byte length, then JSON. */
const net = require('net'), os = require('os');
const PORT = 47615, LIMIT = 25e6;

const send = (socket, message) => {
    const body = Buffer.from(JSON.stringify(message)), head = Buffer.alloc(4);
    head.writeInt32BE(body.length);
    socket.write(Buffer.concat([head, body]));
};
const receive = (socket, ms) => new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, want = null;
    const fail = message => { reject(Error(message)); socket.destroy(); };
    socket.setTimeout(ms, () => fail('The other device took too long.'));
    socket.on('error', () => fail('The connection was lost.'));
    socket.on('close', () => reject(Error('The connection closed early.')));
    socket.on('data', chunk => {
        chunks.push(chunk);
        size += chunk.length;
        if (want === null && size >= 4) {
            want = Buffer.concat(chunks).readInt32BE(0);
            if (want < 2 || want > LIMIT) return fail('Invalid sync message.');
        }
        if (want !== null && size >= want + 4) {
            try { resolve(JSON.parse(Buffer.concat(chunks).subarray(4, want + 4))); }
            catch { fail('Invalid sync message.'); }
        }
    });
});

class Sync {
    constructor(vault, port = PORT) { this.vault = vault; this.port = port; this.server = null; this.peer = null; }
    static addresses() {
        return Object.values(os.networkInterfaces()).flat()
            .filter(a => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))
            .map(a => a.address);
    }
    stop() { this.cancel?.(); this.server?.close(); this.peer?.destroy(); this.server = this.peer = this.cancel = null; }
    wait(ms = 5 * 60 * 1000) {
        this.stop();
        return new Promise((resolve, reject) => {
            const server = this.server = net.createServer();
            const timer = setTimeout(() => { reject(Error('No device connected. Check both are on the same Wi-Fi.')); this.stop(); }, ms);
            const done = () => { clearTimeout(timer); server.close(); };
            this.cancel = () => { done(); resolve(false); };
            server.on('error', e => { done(); reject(Error('Cannot wait for a device: ' + e.message)); });
            server.once('connection', async socket => {
                done();
                this.cancel = null;
                this.peer = socket;
                try { resolve(this.vault.syncOpen(await receive(socket, 30000))); }
                catch (error) { send(socket, {error: 'The other device is signed in to a different account.'}); socket.end(); reject(error); }
            });
            server.listen(this.port, '0.0.0.0');
        });
    }
    reply(data) {
        if (!this.peer) throw Error('No device is connected.');
        send(this.peer, this.vault.syncSeal(data));
        this.peer.end();
        this.peer = null;
        return true;
    }
    async connect(address, data) {
        const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(String(address).trim());
        if (!match) throw Error('Enter the address as shown, for example 192.168.1.5');
        const request = this.vault.syncSeal(data);
        const socket = net.connect({host: match[1], port: +(match[2] || this.port)});
        await new Promise((resolve, reject) => {
            const fail = () => { socket.destroy(); reject(Error('Cannot reach that device. Press Wait there first, and use the same Wi-Fi.')); };
            const timer = setTimeout(fail, 10000);
            socket.once('error', () => { clearTimeout(timer); fail(); });
            socket.once('connect', () => { clearTimeout(timer); resolve(); });
        });
        try {
            const pending = receive(socket, 60000);
            send(socket, request);
            const response = await pending;
            if (response.error) throw Error(response.error);
            return this.vault.syncOpen(response);
        } finally { socket.destroy(); }
    }
}
module.exports = {Sync, send, receive};
