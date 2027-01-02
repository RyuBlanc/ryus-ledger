'use strict';
/* PC side of the emulator tests: takes what Android sends, merges and replies, by hand and automatically. */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const {Vault} = require('../vault'), {Sync} = require('../sync'), {AutoSync} = require('../autosync');
const {mergeLedgers} = require('../../app/src/main/assets/ui/merge');

/* The shared test account, plus one entry that only this "PC" has. */
function restored(id) {
    const vault = new Vault(fs.mkdtempSync(path.join(os.tmpdir(), 'peer-')));
    vault.restore(fs.readFileSync(path.join(__dirname, '../../app/src/androidTest/assets/fixture.json'), 'utf8'));
    const data = vault.login({email: 'test@example.invalid', password: 'correct horse battery staple'}).data;
    data.records.push({...data.records[2], id, seq: 4, ct: 1, mt: 1});
    return {vault, data};
}

async function byHand() {
    const {vault, data} = restored('from-pc');
    const sync = new Sync(vault);
    const theirs = await sync.wait(40 * 60 * 1000);
    assert(theirs.data.records.some(r => r.id === 'from-android'));
    sync.reply(mergeLedgers(data, theirs.data));
    console.log('PASS PC received the Android entry and replied');
    sync.stop();
}

/* The emulator cannot broadcast to this computer, so it says hello to it directly on port 47701. */
async function byItself() {
    const {vault, data} = restored('from-pc-auto');
    const auto = new AutoSync(vault, 'ffff-pc', {port: 47701, targets: []});
    for (const end = Date.now() + 40 * 60 * 1000; ;) {
        const seen = await auto.poll('pc');
        if (seen.incoming) {
            assert(seen.incoming.records.some(r => r.id === 'from-android-auto'));
            auto.reply(mergeLedgers(data, seen.incoming));
            break;
        }
        assert(Date.now() < end, 'The phone never called.');
        await new Promise(done => setTimeout(done, 500));
    }
    console.log('PASS PC was found by Android and synced automatically');
    setTimeout(() => auto.stop(), 2000);
}

console.log('waiting');
Promise.all([byHand(), byItself()]).catch(e => { console.error('FAIL', e.message); process.exit(1); });
