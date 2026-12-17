# Verification status — Ryu’s Ledger Android 5.2.0

**Status:** Source-level checks are recorded, but Android build, device acceptance and security verification are not complete.

This file distinguishes checks reported by the earlier authoring run from work performed during the release-documentation reconciliation. The documentation reconciliation did not compile the app or run it on an emulator or phone.

## Previously recorded checks

The existing QA record reports the following results:

- **PASS (previously recorded):** Java source syntax parsed with the JDK 17 compiler API, UTF-8. This is syntax parsing only, not Android dependency resolution or native type-checking.
- **PASS (previously recorded):** JavaScript bridge syntax and standalone mock tests covering mobile default, frozen API, login dispatch, native error propagation, export byte encoding, cancellation and invalid export rejection.
- **PASS (previously recorded):** AndroidManifest.xml parsed as XML.
- **PASS (previously recorded):** ZIP integrity and expected source-file inventory checked.

These are historical recorded results; they were not rerun as part of the documentation-only reconciliation.

## Build-tool integrity checks completed in this reconciliation

- **PASS:** The Gradle 8.11.1 binary distribution checksum configured in `gradle-wrapper.properties` matches Gradle’s published SHA-256.
- **PASS:** The checked-in `gradle-wrapper.jar` was replaced with the official Gradle 8.11.1 wrapper JAR; its SHA-256 matches Gradle’s published wrapper-JAR checksum.
- **PASS:** Android Gradle Plugin 8.9.2, Gradle 8.11.1 and the JDK 17 daemon requirement are aligned in the checked-in configuration.

These checks validate build-tool identity and configuration only. They do not prove that the Android project compiles or that the app passes device/security acceptance.

## APK identity and certificate inspection completed on 2026-12-17

- **PASS:** The user-supplied `Ryu’s Ledger.apk` was hashed and its Git blob object ID calculated.
- **PASS:** Both values exactly match the repository APK record: file size 4,488,168 bytes; SHA-256 `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d`; Git blob object ID `945965e1d1ec8d1d7749d00880cae3a66351850b`.
- **PASS:** APK structure inspection found an APK Signature Scheme v2 signing block and extracted the embedded signer certificate SHA-256 fingerprint `096a83dcd19806dedddcd06f6168c2dd55e649d6c30072e1fbda4828d9b9a992`.
- **OBSERVED:** APK-embedded build metadata reports Android Gradle Plugin 8.9.2; APK-embedded VCS metadata reports `NO_SUPPORTED_VCS_FOUND`.

The two APK hashes establish that the upload is byte-for-byte the same artifact already committed. No new APK binary or application version was introduced. Certificate extraction is not signature verification; `apksigner verify` was not run. Signer ownership and release authorization remain unestablished.

## Not run / not established

- Android Gradle compilation and dependency resolution.
- Native Android type-checking.
- Cryptographic interoperability with the supplied desktop vault.
- Windows preparation and build helper execution.
- Full UI integration and accounting acceptance on Android.
- Emulator testing.
- Physical phone testing.
- Biometric/device-credential behaviour across supported Android versions.
- File picker cancellation, interruption and lifecycle behaviour on devices.
- Large ledger/import/export memory and performance testing.
- Cryptographic APK signature verification, signer-key ownership and reproducible build provenance.
- Independent security audit.

The earlier authoring environment recorded Android SDK repository and Maven dependency downloads failing with sandbox-policy HTTP 403 responses. That explains why its Android build was blocked; it is not evidence that a build will fail on a properly configured Windows machine.

## Repository APK inventory

The current repository tree contains:

- `app/release/app-release.apk` — 4,488,168 bytes; SHA-256 `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d`.
- `app/release/output-metadata.json` — associates the APK with release variant, application ID `local.ryusledger.android`, version code `2`, version name `5.2.0` and minimum SDK `26`.

The user-supplied current file matches this repository APK byte-for-byte. The presence of this committed file does not contradict the earlier statement that no APK was generated in the authoring environment: that statement describes that environment’s build attempt. The committed APK’s actual source commit, build environment, verified signature and signer ownership remain unestablished. See [RELEASE_PROVENANCE.md](RELEASE_PROVENANCE.md).

## Build configuration after reconciliation

The checked-in project is aligned to one intended build baseline:

- Android Gradle Plugin: 8.9.2.
- Gradle wrapper: 8.11.1; official wrapper JAR and binary distribution checksums verified/pinned.
- Gradle runtime JDK: 17.
- Java source/target compatibility: 17.
- Compile / target SDK: 35.
- Minimum SDK: 26.
- Android SDK Build-Tools: 35.0.0.

The Windows helper uses the checked-in Gradle wrapper and builds **debug** output only. A successful build must be recorded separately from device acceptance. It must not be reported as production release approval.

## Required acceptance before real financial data

1. Create a disposable account and save its recovery key.
2. Test registration, password login, lock, sign-out, password change, password recovery and recovery-key rotation.
3. Record income, opening balance, saving, spending, goals, budgets, lending, borrowing and linked principal repayments.
4. Verify cash, reserved savings, receivables, payables, goal progress and budget totals; test invalid records and dependent edit/delete cases.
5. Close/reopen, test idle/background locking, and test quick unlock with device credentials and biometrics where available.
6. Export/restore JSON and inspect every Excel sheet.
7. Export/import the encrypted account on a separate installation with disposable data.
8. Test picker success/cancellation, offline launch, orientation and large ledger/import/export workloads.
9. Capture build logs, device/OS details, test results, APK SHA-256, APK signing certificate details and the exact source commit used.

Do not overwrite the only copy of a real account or backup during testing.
