# Ryu’s Ledger — APK inventory and provenance

**Inspection date:** 2026-12-17  
**Repository:** `RyuBlanc/ryus-ledger`  
**Branch inspected:** `main`  
**Inspected commit:** `cb128e31e6dc2e1b90146da18cee1330ffcc201a`  
**Purpose:** Record what the repository proves about the checked-in APK without inferring how it was built or signed.

## Committed APK

| Field | Observed value |
|---|---|
| Repository path | `app/release/app-release.apk` |
| File size | 4,488,168 bytes |
| Git blob object ID | `945965e1d1ec8d1d7749d00880cae3a66351850b` |
| APK SHA-256 | `82c91567101738cba47e7d339985c98d6e2faa7bad7d1d05d02cd949b119c0e9` |
| Metadata path | `app/release/output-metadata.json` |
| Metadata variant | `release` |
| Application ID | `local.ryusledger.android` |
| Version code | `2` |
| Version name | `5.2.0` |
| Minimum SDK in metadata | `26` |

The Git blob object ID above is Git object metadata, not a SHA-256 checksum. The SHA-256 shown here was calculated from the APK binary content retrieved from the repository; recompute it from a local copy before relying on a transferred artifact.

## Gradle wrapper integrity

| Item | Observed value |
|---|---|
| Wrapper JAR path | `gradle/wrapper/gradle-wrapper.jar` |
| Wrapper JAR Git blob object ID | `a4b76b9530d66f5e68d973ea569d8e19de379189` |
| Wrapper JAR SHA-256 | `2db75c40782f5e8ba1fc278a5574bab070adccb2d21ca5a6e5ed840888448046` |
| Official reference | Gradle 8.11.1 wrapper JAR checksum at [Gradle release checksums](https://gradle.org/release-checksums/) |

The checked-in wrapper JAR was replaced on the reconciliation branch with the JAR from the Gradle `v8.11.1` source tag. The computed SHA-256 matches Gradle’s published wrapper-JAR checksum. The wrapper distribution URL and `distributionSha256Sum` are also pinned to the official Gradle 8.11.1 binary-only distribution checksum.

## What is not established

The current repository evidence does not establish:

- Which exact source tree or working-tree state produced this APK.
- Which Gradle/JDK/Android SDK versions produced it.
- Whether it was built locally or by CI.
- Whether the APK is signed, which certificate signed it, or who controls that key.
- Whether its contents match the currently committed Java and UI source.
- Whether it installs or runs on a physical device.
- Whether it passed accounting, backup/restore, security or release acceptance tests.

The metadata file labels the artifact as a release variant. Metadata alone does not prove that it is signed, tested, reproducible or suitable for distribution.

## Repository history and automation evidence

At the time of inspection:

- The default branch was `main`.
- Its visible history returned one commit, `cb128e31e6dc2e1b90146da18cee1330ffcc201a` (`Add Ryu's Ledger Android source`, 2026-11-14).
- No GitHub Actions workflow runs or commit status checks were returned for that commit.
- The repository had no published GitHub Releases.
- The repository tree did not contain a `.github/workflows/` directory.

This is an inventory of the inspected repository state, not a claim about workflows or build activity outside this repository.

## Reconciled build baseline

The source project is configured to use:

| Component | Pinned value |
|---|---|
| Android Gradle Plugin | 8.9.2 |
| Gradle wrapper | 8.11.1 (distribution checksum pinned; wrapper JAR checksum verified) |
| Gradle runtime JDK | 17 |
| Java source/target compatibility | 17 |
| Compile SDK | 35 |
| Target SDK | 35 |
| Minimum SDK | 26 |
| SDK Build-Tools | 35.0.0 |

The Gradle wrapper distribution SHA-256 is pinned in `gradle/wrapper/gradle-wrapper.properties`. The Windows build helper invokes that wrapper rather than downloading a second, independent Gradle distribution.

The supported helper build is `assembleDebug`. It creates `dist/Ryus-Ledger-Mobile-Preview.apk`, which is a debug preview. It does **not** regenerate or establish provenance for `app/release/app-release.apk`.

## Evidence required to promote a release APK

Before treating any APK as a release candidate, capture and retain:

1. Exact source commit SHA and a clean-worktree confirmation.
2. Gradle wrapper version and distribution checksum.
3. JDK vendor/version, Android Gradle Plugin version, SDK platform and Build-Tools versions.
4. Full successful build log and task/variant (for example, `assembleRelease`).
5. APK SHA-256 computed from the final binary.
6. APK signing-certificate subject, SHA-256 fingerprint and signing/keystore ownership record. Never commit the private signing key.
7. Installation and launch evidence from an emulator and intended physical device.
8. Accounting, password/recovery, backup/restore, quick-unlock and lifecycle acceptance results.
9. Release notes and a published artifact tied to the exact source commit.

Until that evidence exists, keep the committed APK classified as an **unverified repository artifact**. Do not claim it is a production release or recommend it for real financial records.
