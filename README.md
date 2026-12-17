# Ryu’s Ledger Android app — 5.2.0 source baseline

Ryu’s Ledger is a local-first personal finance application with an Android native storage and security layer and a bundled HTML/JavaScript interface.

> **Release status:** The source and Android project are committed. The repository also contains an APK labelled as a 5.2.0 release output. The user-supplied current APK was compared with the repository artifact on 2026-12-17 and is byte-for-byte identical (SHA-256 `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d`). Its signing identity, cryptographic signature verification and build provenance have not been established. The Android build, device acceptance tests and security review are not recorded as complete. Do not treat the committed APK as a verified production release.

## Current source configuration

| Item | Repository value |
|---|---|
| Application version | 5.2.0 |
| Android version code | 2 |
| Application ID | `local.ryusledger.android` |
| Android Gradle Plugin | 8.9.2 |
| Gradle wrapper | 8.11.1 |
| Gradle runtime JDK | 17 |
| Java source / target compatibility | 17 |
| Compile SDK | 35 |
| Target SDK | 35 |
| Minimum SDK | 26 (Android 8.0) |
| Required SDK Build-Tools | 35.0.0 |

The Android Gradle Plugin 8.9 line requires at least Gradle 8.11.1. This project pins 8.11.1 so Android Studio and the Windows helper use the same intended Gradle distribution; do not substitute a different Gradle major version without checking compatibility. See the [Android Gradle Plugin compatibility table](https://developer.android.com/build/releases/about-agp).

## Repository contents

The Android project and its UI are already included:

- `app/src/main/java/local/ryusledger/android/MainActivity.java`: Android activity, WebView host, native bridge, document pickers and lock lifecycle.
- `app/src/main/java/local/ryusledger/android/Vault.java`: local encrypted account operations.
- `app/src/main/java/local/ryusledger/android/QuickUnlockStore.java`: Android Keystore quick-unlock wrapper.
- `app/src/main/assets/ui/index.html`, `app.js`, `android-bridge.js`: bundled application interface and native bridge.
- `tests/bridge-test.cjs`: standalone JavaScript bridge mock tests.
- `app/release/app-release.apk`: a committed APK artifact. See [RELEASE_PROVENANCE.md](RELEASE_PROVENANCE.md) before using it.

No user account files, financial records, passwords or recovery keys belong in this repository.

## Build a debug preview on Windows

### Requirements

1. Android Studio.
2. A JDK 17 installation. Set `JAVA_HOME` to that JDK and ensure `%JAVA_HOME%\bin\java.exe` reports Java 17.
3. Android SDK Platform 35 and Android SDK Build-Tools 35.0.0 installed through Android Studio SDK Manager.
4. Internet access for the Gradle wrapper and Maven dependency downloads.

Set the SDK location if it is not the default:

```powershell
$env:JAVA_HOME = "C:\Path\To\jdk-17"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
```

From the repository root, run:

```powershell
.\BUILD_APK.cmd
```

The helper invokes the checked-in `gradlew.bat` wrapper. The wrapper pins Gradle 8.11.1 and verifies the distribution SHA-256 before use. The checked-in wrapper JAR was replaced with the official Gradle 8.11.1 wrapper JAR and its SHA-256 was checked against Gradle’s published checksum. The build runs `assembleDebug` and copies the result to:

```text
dist/Ryus-Ledger-Mobile-Preview.apk
```

This is a **debug build for personal testing**, not a Play Store or production release. It is separate from the committed `app/release/app-release.apk`. A successful script exit proves only that the debug APK was built; it does not prove device acceptance, backup interoperability or security.

### Open and build in Android Studio

1. Open the repository root as an Android project.
2. In Android Studio’s Gradle settings, select the same JDK 17 installation for the Gradle JDK.
3. Allow project sync and dependency resolution to complete.
4. Build the debug variant, or run `gradlew.bat checkLedgerAssets assembleDebug` from the repository root.

Do not change the Gradle wrapper or Android Gradle Plugin versions independently. Update them together after checking the official compatibility table and recording a successful build.

## Refreshing the bundled UI

The UI files are already present under `app/src/main/assets/ui/`. **Do not run the preparation step just to build the checked-in project.**

Run `PREPARE_ANDROID.cmd` only when deliberately importing a newer, approved desktop UI source folder. The preparation script copies that folder’s `ui/index.html` and `ui/app.js` over the bundled versions and applies Android wording/mobile-default substitutions. It does not merge changes or validate accounting behaviour. Review the resulting Git diff before building. The Android-specific `android-bridge.js` is maintained in this repository.

The helper does not copy financial account files or credentials.

## Features present in source

### Accounting and planning

- Overview dashboards for monthly and yearly periods.
- Income, spending, saving and other transaction types.
- Opening balances, lending, borrowing and principal-linked repayments.
- Separate available-cash and reserved-savings balances.
- Goals with target amounts, dates, cumulative contributions and saved-fund usage.
- Monthly category budgets with funding and actual-spending checks.
- Validation against negative cash/reserved balances, invalid references and excessive repayments.

### Reporting and data portability

- Excel workbook generation with Summary, All Records, Spending, Saving, Income, Other, Goals and Budgets sheets.
- Date-range and transaction-type filters for Excel reports.
- Full Personal edition v4 JSON export and restore.
- Separate encrypted Android account backup and import.
- Android system document pickers for file operations.

JSON, Excel and recovery-key text exports are **not encrypted**. Choose a trusted local destination and keep independent backups.

### Local security design

The source implements scrypt key derivation (N=32768, r=8, p=1, 32-byte derived key), AES-256-GCM encryption, app-private account files, atomic file writes, revision checks, recovery keys, Android Keystore quick unlock, a device-authentication prompt, screenshot protection and idle/background locking.

These are source-level design and implementation claims, not a security audit. Full accounting validation remains in the bundled JavaScript application; the native backend enforces size and collection limits rather than independently reimplementing the entire accounting validator.

The application is designed for local accounts. It has no bank feed, email verification, cloud sync or online account service. Android automatic backup is disabled; uninstalling or clearing app data removes local account files. Keep an independent encrypted account backup and retain the password/recovery key.

## Verification status and acceptance

See [QA_STATUS.md](QA_STATUS.md) for recorded checks and outstanding validation. See [RELEASE_PROVENANCE.md](RELEASE_PROVENANCE.md) for the committed APK inventory and what remains unknown.

Before entering real financial data, test using a disposable account:

- Create an account, save its recovery key, sign out and sign back in.
- Record income, saving, spending, goals and budgets; verify every cash and reserve total.
- Exercise lending, borrowing, linked repayments, edit/delete dependencies and budget recalculation.
- Close and reopen the app; test idle and background locking.
- Export and restore JSON; open and inspect the Excel workbook.
- Export and import an encrypted account on a separate test installation.
- Change the password, recover with the recovery key and rotate the key.
- Test incorrect-password throttling, picker cancellation, orientation, offline launch and large ledger/import/export performance.

Cross-install encrypted-backup interoperability and all phone-specific lifecycle behaviour must be proven on real test installations. Never use the only copy of a real ledger or backup for these tests.

## Build and platform references

- [Android Gradle Plugin compatibility](https://developer.android.com/build/releases/about-agp)
- [Android Gradle Plugin 8.9 release notes](https://developer.android.com/build/releases/agp-8-9-0-release-notes)
- [Android Studio / Gradle JDK selection](https://developer.android.com/build/jdks)
- [WebViewAssetLoader and local content](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content)
- [Android document picker and shared files](https://developer.android.com/training/data-storage/shared/documents-files)
- [Gradle 8.11.1 distribution checksums](https://gradle.org/release-checksums/#8.11.1)
- [Bouncy Castle downloads](https://www.bouncycastle.org/download/bouncy-castle-java/)
