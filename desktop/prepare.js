'use strict';
/* Copies the shared screens from the Android project and adapts them for a PC window. */
const fs = require('fs'), path = require('path');
const from = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'ui'), to = path.join(__dirname, 'ui');
fs.mkdirSync(to, {recursive: true});
for (const name of ['app.js', 'accounts.js', 'merge.js', 'design.js', 'planner.js', 'debts.js', 'worth.js', 'auto.js']) fs.copyFileSync(path.join(from, name), path.join(to, name));
const html = fs.readFileSync(path.join(from, 'index.html'), 'utf8')
    .replace('<script src="android-bridge.js" defer></script>', '')
    .replace('<body class="compact">', '<body>')
    .replace('</style>', '#quickSecurity{display:none}</style>');
fs.writeFileSync(path.join(to, 'index.html'), html);
