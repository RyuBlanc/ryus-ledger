'use strict';
/* PC side of the emulator test: waits, merges what Android sends and replies. */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const {Vault} = require('../vault'), {Sync} = require('../sync');
const {mergeLedgers} = require('../../app/src/main/assets/ui/merge');

(async () => {
    const vault = new Vault(fs.mkdtempSync(path.join(os.tmpdir(), 'peer-')));
    vault.restore(fs.readFileSync(path.join(__dirname, '../../app/src/androidTest/assets/fixture.json'), 'utf8'));
    const mine = vault.login({email: 'test@example.invalid', password: 'correct horse battery staple'}).data;
    mine.records.push({...mine.records[2], id: 'from-pc', seq: 4, ct: 1, mt: 1});
    const sync = new Sync(vault);
    console.log('waiting');
    const theirs = await sync.wait(40 * 60 * 1000);
    assert(theirs.data.records.some(r => r.id === 'from-android'));
    sync.reply(mergeLedgers(mine, theirs.data));
    console.log('PASS PC received the Android entry and replied');
    sync.stop();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
