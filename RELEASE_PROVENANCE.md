# Ryu’s Ledger — APK inventory and provenance

**Inspection date:** 2026-12-17  
**Repository:** `RyuBlanc/ryus-ledger`  
**Branch inspected:** `main`  
**Inspected commit:** `cb128e31e6dc2e1b90146da18cee1330ffcc201a`  
**Purpose:** Record what the repository and the user-supplied current APK prove without inferring how the APK was built or treating certificate inspection as signature verification.

## Committed APK

| Field | Observed value |
|---|---|
| Repository path | `app/release/app-release.apk` |
| File size | 4,488,168 bytes |
| Git blob object ID | `945965e1d1ec8d1d7749d00880cae3a66351850b` |
| APK SHA-256 | `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d` |
| Metadata path | `app/release/output-metadata.json` |
| Metadata variant | `release` |
| Application ID | `local.ryusledger.android` |
| Version code | `2` |
| Version name | `5.2.0` |
| Minimum SDK in metadata | `26` |
| APK-embedded Android Gradle Plugin metadata | `8.9.2` |
| APK signature block | APK Signature Scheme v2 block detected |
| Embedded signer-certificate SHA-256 | `096a83dcd19806dedddcd06f6168c2dd55e649d6c30072e1fbda4828d9b9a992` |
| Certificate relationship | Certificate subject and issuer match (self-issued) |
| APK-embedded VCS metadata | `generate_error_reason: NO_SUPPORTED_VCS_FOUND` |

The Git blob object ID above is Git object metadata, not a SHA-256 checksum. The APK SHA-256 and Git blob object ID were calculated from the APK binary bytes.

The repository's `output-metadata.json` associates this exact APK binary with the release variant, application ID, version code, version name and minimum SDK shown above. The version label is repository build metadata; it does not establish the APK's source commit or build reproducibility.

## User-supplied current APK — identity reconciliation

On 2026-12-17, the user supplied `Ryu’s Ledger.apk` and identified it as the latest file currently in use.

| Field | Uploaded file | Repository APK |
|---|---:|---:|
| File size | 4,488,168 bytes | 4,488,168 bytes |
| SHA-256 | `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d` | `82ac8c5c8f09efb55c5e1815e1fc283282ab349f3c2edfacb0463508db9aa94d` |
| Git blob object ID | `945965e1d1ec8d1d7749d00880cae3a66351850b` | `945965e1d1ec8d1d7749d00880cae3a66351850b` |

Both identifiers match. The uploaded file is therefore **byte-for-byte identical** to the APK already committed at `app/release/app-release.apk`. It is the user's confirmed current copy of the existing repository artifact, not a newer binary or a new application version.

No APK replacement, version bump or release rebuild is required from this upload. The app's binary contents remain unchanged by this reconciliation.

## APK certificate inspection boundary

The APK contains an APK Signature Scheme v2 signing block. Its embedded X.509 signer certificate was parsed and its SHA-256 fingerprint is recorded above. The certificate is self-issued (its subject and issuer match).

This was structural certificate inspection only. `apksigner verify` was not available in the inspection environment, so the APK's cryptographic signature has **not** been independently verified here. The certificate fingerprint also does not establish who controls the corresponding private signing key or whether that key is authorized for release distribution.

## Gradle wrapper integrity

| Item | Observed value |
|---|---|
| Wrapper JAR path | `gradle/wrapper/gradle-wrapper.jar` |
| Wrapper JAR Git blob object ID | `a4b76b9530d66f5e68d973ea569d8e19de379189` |
| Wrapper JAR SHA-256 | `2db75c40782f5e8ba1fc278a5574bab070adccb2d21ca5a6e5ed840888448046` |
| Official reference | Gradle 8.11.1 wrapper JAR checksum at [Gradle release checksums](https://gradle.org/release-checksums/) |

The checked-in wrapper JAR was replaced on the reconciliation branch with the JAR from the Gradle `v8.11.1` source tag. The computed SHA-256 matches Gradle’s published wrapper-JAR checksum. The wrapper distribution URL and `distributionSha256Sum` are also pinned to the official Gradle 8.11.1 binary-only distribution checksum.

## What is not established

The current repository and APK evidence does not establish:

- Which exact source tree or working-tree state produced this APK.
- Which Gradle/JDK/Android SDK versions produced it.
- Whether it was built locally or by CI.
- Whether the APK's cryptographic signature verifies successfully.
- Who controls or is authorized to use the private key corresponding to the embedded certificate.
- Whether its contents match the currently committed Java and UI source.
- Whether it installs or runs correctly on a physical device.
- Whether it passed accounting, backup/restore, security or release acceptance tests.

The APK metadata labels the artifact as a release variant. Metadata and the presence of a v2 signing block do not, by themselves, prove a verified signature, tested behaviour, reproducible provenance or suitability for distribution.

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

Before treating any APK as a verified release candidate, capture and retain:

1. Exact source commit SHA and a clean-worktree confirmation.
2. Gradle wrapper version and distribution checksum.
3. JDK vendor/version, Android Gradle Plugin version, SDK platform and Build-Tools versions.
4. Full successful build log and task/variant (for example, `assembleRelease`).
5. APK SHA-256 computed from the final binary.
6. Successful `apksigner verify` output, APK signing-certificate subject and SHA-256 fingerprint, and a signing/keystore ownership record. Never commit the private signing key.
7. Installation and launch evidence from an emulator and intended physical device.
8. Accounting, password/recovery, backup/restore, quick-unlock and lifecycle acceptance results.
9. Release notes and a published artifact tied to the exact source commit.

Until that evidence exists, keep the committed APK classified as an **unverified repository artifact**. The user's upload confirms that this is the same binary currently in use; it does not upgrade the artifact's verification or release status.
