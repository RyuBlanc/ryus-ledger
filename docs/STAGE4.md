# Stage 4: Mac and Linux apps, Touch ID and Windows Hello

## How unlock works on a PC
- Off until turned on for an account, after signing in with the password (More → Account).
- The app stores a locked copy of the account's master key in `quick-unlock.json`, never the password.
- Windows Hello: the copy is locked with a key made from a Windows Hello signature (`KeyCredentialManager`), so opening it needs a Hello prompt. Helper: `desktop/hello.ps1`.
- Mac: the copy is locked with the Keychain (`safeStorage`) and the app asks for Touch ID before reading it.
- Linux: password only.
- The password and recovery key always keep working.

## Apps
- Mac: `.dmg` for Apple silicon and Intel, signed ad hoc (no paid Apple certificate), so the first start needs "Open Anyway".
- Linux: `.deb` and `.AppImage`.
- The full PC test runs against the packaged app on Windows, Mac and Linux.

## Progress
- [ ] 1. Quick unlock on a PC, with tests using a stand-in for the system prompt
- [ ] 2. Mac and Linux builds and their GitHub checks
- [ ] 3. Screens, version 5.7.0, README, delivery

Touch ID and Windows Hello prompts cannot be tried on the build machines; they need a first try on the real devices.
