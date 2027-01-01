package local.ryusledger.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.security.KeyStore;
import java.security.UnrecoverableKeyException;
import java.util.Arrays;

import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import android.security.keystore.UserNotAuthenticatedException;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Stores one quick-unlock wrapper for each account that turned it on.
 * A registration made before accounts had their own slot keeps its
 * original key and preference names, so it carries on working.
 *
 * The Ryu's Ledger password is never stored here.
 * Android Keystore protects an AES key that encrypts a copy of the
 * existing 32-byte Ledger master key.
 *
 * MainActivity must authenticate the user through BiometricPrompt
 * before calling unlockMasterKey().
 */
final class QuickUnlockStore {

    static final String KEY_ALIAS =
            "local.ryusledger.android.quick_unlock.v1";

    private static final String PREFS =
            "ryus_ledger_quick_unlock";

    private static final String PREF_ENABLED =
            "enabled";

    private static final String PREF_EMAIL =
            "email";

    private static final String PREF_IV =
            "iv";

    private static final String PREF_WRAPPED_MASTER =
            "wrapped_master";

    private static final String PREF_FORMAT =
            "format";

    private static final int CURRENT_FORMAT = 1;

    /*
     * Authentication remains valid briefly after the Android prompt.
     * This gives MainActivity enough time to call unlockMasterKey()
     * after fingerprint, face, PIN, pattern, or password succeeds.
     */
    private static final int AUTH_VALIDITY_SECONDS = 30;

    private final SharedPreferences preferences;

    QuickUnlockStore(Context context) {
        preferences = context.getSharedPreferences(
                PREFS,
                Context.MODE_PRIVATE
        );
    }

    /** Names used by one account's key and wrapper. */
    private static final class Slot {
        final String email;
        final boolean original;
        final String alias;
        final String iv;
        final String wrapped;

        Slot(String email, boolean original, String suffix) {
            this.email = email;
            this.original = original;
            this.alias = KEY_ALIAS + suffix;
            this.iv = PREF_IV + suffix;
            this.wrapped = PREF_WRAPPED_MASTER + suffix;
        }
    }

    private static String normalise(String email) {
        return email == null ? "" : email.trim().toLowerCase(java.util.Locale.ROOT);
    }

    private Slot slot(String email) {
        String account = normalise(email);

        if (account.equals(preferences.getString(PREF_EMAIL, ""))) {
            return new Slot(account, true, "");
        }

        try {
            byte[] digest = java.security.MessageDigest
                    .getInstance("SHA-256")
                    .digest(account.getBytes(java.nio.charset.StandardCharsets.UTF_8));

            return new Slot(account, false, "." + Vault.hex(digest).substring(0, 24));

        } catch (java.security.NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    /** The account registered before slots existed, or an empty string. */
    synchronized String originalEmail() {
        return preferences.getString(PREF_EMAIL, "");
    }

    synchronized boolean isEnabled(String email) {
        if (normalise(email).indexOf('@') < 0) {
            return false;
        }

        Slot slot = slot(email);

        if (slot.original
                && (!preferences.getBoolean(PREF_ENABLED, false)
                || preferences.getInt(PREF_FORMAT, 0) != CURRENT_FORMAT)) {
            return false;
        }

        return !preferences.getString(slot.iv, "").isEmpty()
                && !preferences.getString(slot.wrapped, "").isEmpty()
                && hasKey(slot.alias);
    }

    /**
     * Creates or replaces the device's quick-unlock registration.
     *
     * Call this only after a successful normal Ledger-password login
     * and explicit user approval.
     */
    synchronized void enable(
            String email,
            byte[] masterKey
    ) throws Exception {

        if (email == null || email.trim().isEmpty()) {
            throw new Exception(
                    "Cannot enable quick unlock without an account."
            );
        }

        if (masterKey == null || masterKey.length != 32) {
            throw new Exception(
                    "The Ledger master key is invalid."
            );
        }

        byte[] temporaryCopy = Arrays.copyOf(
                masterKey,
                masterKey.length
        );

        try {
            Slot slot = slot(email);

            /*
             * Recreate this account's key so an older wrapper is never
             * reused. Other accounts are left alone.
             */
            deleteKeystoreKey(slot.alias);

            SecretKey secretKey = createKeystoreKey(slot.alias);

            Cipher cipher = Cipher.getInstance(
                    "AES/GCM/NoPadding"
            );

            cipher.init(
                    Cipher.ENCRYPT_MODE,
                    secretKey
            );

            cipher.updateAAD(
                    aad(slot.email)
            );

            byte[] wrapped = cipher.doFinal(temporaryCopy);
            byte[] iv = cipher.getIV();

            SharedPreferences.Editor editor = preferences.edit()
                    .putString(
                            slot.iv,
                            Base64.encodeToString(
                                    iv,
                                    Base64.NO_WRAP
                            )
                    )
                    .putString(
                            slot.wrapped,
                            Base64.encodeToString(
                                    wrapped,
                                    Base64.NO_WRAP
                            )
                    );

            if (slot.original) {
                editor.putBoolean(PREF_ENABLED, true)
                        .putInt(PREF_FORMAT, CURRENT_FORMAT);
            }

            if (!editor.commit()) {
                deleteKeystoreKey(slot.alias);

                throw new Exception(
                        "Android could not save the quick-unlock registration."
                );
            }

        } finally {
            Arrays.fill(temporaryCopy, (byte) 0);
        }
    }

    /**
     * Decrypts the wrapped Ledger master key.
     *
     * MainActivity must call BiometricPrompt first. If Android does
     * not have a recent valid authentication token, Keystore throws
     * UserNotAuthenticatedException and the ledger stays locked.
     */
    synchronized byte[] unlockMasterKey(String account) throws Exception {

        if (!isEnabled(account)) {
            throw new Exception(
                    "Quick unlock is not enabled for this account."
            );
        }

        Slot slot = slot(account);
        String email = slot.email;

        byte[] iv = Base64.decode(
                preferences.getString(slot.iv, ""),
                Base64.NO_WRAP
        );

        byte[] wrapped = Base64.decode(
                preferences.getString(
                        slot.wrapped,
                        ""
                ),
                Base64.NO_WRAP
        );

        if (iv.length != 12) {
            forget(email);

            throw new Exception(
                    "Quick-unlock information is damaged. Sign in with your Ledger password."
            );
        }

        try {
            SecretKey secretKey = loadKeystoreKey(slot.alias);

            Cipher cipher = Cipher.getInstance(
                    "AES/GCM/NoPadding"
            );

            cipher.init(
                    Cipher.DECRYPT_MODE,
                    secretKey,
                    new GCMParameterSpec(128, iv)
            );

            cipher.updateAAD(
                    aad(email)
            );

            byte[] masterKey = cipher.doFinal(wrapped);

            if (masterKey.length != 32) {
                Arrays.fill(masterKey, (byte) 0);
                forget(email);

                throw new Exception(
                        "The quick-unlock master key is invalid."
                );
            }

            return masterKey;

        } catch (UserNotAuthenticatedException error) {
            throw new Exception(
                    "Authenticate with fingerprint or the phone lock first."
            );

        } catch (AEADBadTagException error) {
            forget(email);

            throw new Exception(
                    "Quick unlock is no longer valid. Sign in with your Ledger password."
            );

        } catch (UnrecoverableKeyException error) {
            forget(email);

            throw new Exception(
                    "Android invalidated quick unlock. Sign in with your Ledger password and enable it again."
            );
        }
    }

    /**
     * Removes one account's quick-unlock wrapper and Android Keystore key.
     * The encrypted Ledger account and financial records are untouched.
     */
    synchronized void forget(String email) {
        if (normalise(email).indexOf('@') < 0) {
            return;
        }

        Slot slot = slot(email);

        SharedPreferences.Editor editor = preferences.edit()
                .remove(slot.iv)
                .remove(slot.wrapped);

        if (slot.original) {
            editor.remove(PREF_ENABLED)
                    .remove(PREF_FORMAT)
                    .remove(PREF_EMAIL);
        }

        editor.commit();

        try {
            deleteKeystoreKey(slot.alias);
        } catch (Exception ignored) {
            /*
             * Preferences are already removed. A missing or invalid
             * Android Keystore entry cannot restore quick unlock.
             */
        }
    }

    private boolean hasKey(String alias) {
        try {
            KeyStore keyStore = openKeyStore();
            return keyStore.containsAlias(alias);

        } catch (Exception ignored) {
            return false;
        }
    }

    private SecretKey createKeystoreKey(String alias) throws Exception {

        KeyGenerator generator = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES,
                "AndroidKeyStore"
        );

        KeyGenParameterSpec.Builder builder =
                new KeyGenParameterSpec.Builder(
                        alias,
                        KeyProperties.PURPOSE_ENCRYPT
                                | KeyProperties.PURPOSE_DECRYPT
                )
                        .setBlockModes(
                                KeyProperties.BLOCK_MODE_GCM
                        )
                        .setEncryptionPaddings(
                                KeyProperties.ENCRYPTION_PADDING_NONE
                        )
                        .setKeySize(256)
                        .setUserAuthenticationRequired(true);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            builder.setUserAuthenticationParameters(
                    AUTH_VALIDITY_SECONDS,
                    KeyProperties.AUTH_BIOMETRIC_STRONG
                            | KeyProperties.AUTH_DEVICE_CREDENTIAL
            );
        } else {
            /*
             * Android 8–10 use the older validity-duration API.
             * The phone must still have a secure screen lock configured.
             */
            builder.setUserAuthenticationValidityDurationSeconds(
                    AUTH_VALIDITY_SECONDS
            );
        }

        /*
         * Keep device credential as the durable recovery method.
         * Adding or changing a fingerprint should not delete the
         * encrypted ledger or the quick-unlock registration outright.
         */
        builder.setInvalidatedByBiometricEnrollment(false);

        generator.init(builder.build());

        return generator.generateKey();
    }

    private SecretKey loadKeystoreKey(String alias) throws Exception {

        KeyStore keyStore = openKeyStore();

        if (!keyStore.containsAlias(alias)) {
            throw new UnrecoverableKeyException(
                    "Quick-unlock key is missing."
            );
        }

        KeyStore.Entry entry = keyStore.getEntry(
                alias,
                null
        );

        if (!(entry instanceof KeyStore.SecretKeyEntry)) {
            throw new UnrecoverableKeyException(
                    "Quick-unlock key has an invalid type."
            );
        }

        return ((KeyStore.SecretKeyEntry) entry)
                .getSecretKey();
    }

    private void deleteKeystoreKey(String alias) throws Exception {

        KeyStore keyStore = openKeyStore();

        if (keyStore.containsAlias(alias)) {
            keyStore.deleteEntry(alias);
        }
    }

    private KeyStore openKeyStore() throws Exception {

        KeyStore keyStore = KeyStore.getInstance(
                "AndroidKeyStore"
        );

        keyStore.load(null);

        return keyStore;
    }

    private static byte[] aad(String email) {
        return (
                "Ryu's Ledger quick unlock v1:"
                        + email.trim().toLowerCase()
        ).getBytes(java.nio.charset.StandardCharsets.UTF_8);
    }
}