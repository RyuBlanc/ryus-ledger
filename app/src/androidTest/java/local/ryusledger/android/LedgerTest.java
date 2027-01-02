package local.ryusledger.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.os.ParcelFileDescriptor;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

@RunWith(AndroidJUnit4.class)
public class LedgerTest {

    private static final String MAIL = "test@example.invalid";
    private static final String PASS = "correct horse battery staple";

    private static Vault fresh() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        return new Vault(new File(context.getCacheDir(), UUID.randomUUID().toString()));
    }

    private static byte[] fixture() throws Exception {
        try (InputStream input = InstrumentationRegistry.getInstrumentation()
                .getContext().getAssets().open("fixture.json")) {
            return Vault.readLimited(input, 1_000_000);
        }
    }

    private static JSONObject credentials() throws Exception {
        return new JSONObject().put("email", MAIL).put("password", PASS);
    }

    private static JSONObject signedIn(Vault vault, byte[] backup) throws Exception {
        vault.restore(backup);
        return vault.login(credentials());
    }

    private static JSONObject withEntry(JSONObject data, String id) throws Exception {
        JSONObject copy = new JSONObject(data.toString());
        JSONArray records = copy.getJSONArray("records");
        JSONObject entry = new JSONObject(records.getJSONObject(2).toString())
                .put("id", id).put("seq", records.length() + 1).put("ct", 2).put("mt", 2);
        records.put(entry);
        return copy;
    }

    @Test
    public void importExportAndMergeKeepEveryEntry() throws Exception {
        Vault first = fresh();
        JSONObject account = signedIn(first, fixture());
        assertEquals(3, account.getJSONObject("data").getJSONArray("records").length());

        first.save(new JSONObject()
                .put("revision", account.getString("revision"))
                .put("data", withEntry(account.getJSONObject("data"), "saved")));
        byte[] exported = first.backup();

        Vault second = fresh();
        assertEquals(4, signedIn(second, exported).getJSONObject("data").getJSONArray("records").length());
        assertEquals(4, second.mergeSource(exported).getJSONObject("data").getJSONArray("records").length());
        assertThrows(Exception.class, () -> fresh().syncOpen(new JSONObject()));

        Vault other = fresh();
        other.register(new JSONObject().put("email", MAIL).put("password", PASS).put("name", "Other"));
        assertThrows(Exception.class, () -> second.mergeSource(other.backup()));
        assertThrows(Exception.class, () -> other.syncOpen(second.syncSeal(account.getJSONObject("data"))));
    }

    /** Needs desktop/test/peer.js running on the computer hosting the emulator. */
    @Test
    public void syncsWithThePcApp() throws Exception {
        Vault phone = fresh();
        JSONObject data = signedIn(phone, fixture()).getJSONObject("data");
        JSONObject reply = new Sync(phone).connect("10.0.2.2", withEntry(data, "from-android"));
        assertTrue(reply.getJSONObject("data").toString().contains("from-pc"));
        assertEquals(5, reply.getJSONObject("data").getJSONArray("records").length());
    }

    /** The phone finds the PC from its signed hello, then syncs with no address typed in. */
    @Test
    public void findsThePcAndSyncsByItself() throws Exception {
        Vault phone = fresh();
        JSONObject data = signedIn(phone, fixture()).getJSONObject("data");
        AutoSync auto = new AutoSync(phone, "0000-phone", AutoSync.PORT,
                Collections.singletonList(new InetSocketAddress("10.0.2.2", 47701)));

        try {
            JSONArray peers = new JSONArray();

            for (int attempt = 0; attempt < 60 && peers.length() == 0; attempt++) {
                peers = auto.poll("phone").getJSONArray("peers");
                Thread.sleep(1000);
            }

            assertEquals("The PC did not answer", 1, peers.length());
            JSONObject reply = auto.connect(
                    peers.getJSONObject(0).getString("address"), withEntry(data, "from-android-auto"));
            assertTrue(reply.getJSONObject("data").toString().contains("from-pc-auto"));
        } finally {
            auto.stop();
        }
    }

    private static String run(ActivityScenario<MainActivity> scenario, String script) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        String[] result = {null};
        scenario.onActivity(activity -> {
            ViewGroup content = activity.findViewById(android.R.id.content);
            ((WebView) content.getChildAt(0)).evaluateJavascript(script, value -> {
                result[0] = value;
                done.countDown();
            });
        });
        assertTrue(done.await(20, TimeUnit.SECONDS));
        return result[0];
    }

    private static void until(ActivityScenario<MainActivity> scenario, String condition) throws Exception {
        for (int attempt = 0; attempt < 120; attempt++) {
            if ("true".equals(run(scenario, "Boolean(" + condition + ")"))) {
                return;
            }
            Thread.sleep(500);
        }
        throw new AssertionError("Timed out: " + condition + " / "
                + run(scenario, "document.body.innerText.slice(0,600)"));
    }

    @Test
    public void appScreensSaveThroughTheNativeBridge() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            until(scenario, "typeof mergeLedgers==='function' && document.querySelector('#authCard button')");
            run(scenario, "window.desktop.register({email:'ui" + System.currentTimeMillis()
                    + "@example.invalid',password:'" + PASS + "',name:'UI'}).then(enter)");
            until(scenario, "signedIn");
            run(scenario, "nav('Transactions');document.querySelector('#type').value='Income';"
                    + "document.querySelector('#amount').value='100';"
                    + "document.querySelector('#category').value='Salary';submitTx()");
            until(scenario, "db.records.length===1 && db.records[0].ct");
            run(scenario, "nav('Accounts')");
            until(scenario, "document.querySelector('#accountForm')");
            run(scenario, "nav('Sync')");
            run(scenario, "window.desktop.syncInfo().then(x=>window.found=Array.isArray(x))");
            until(scenario, "window.found");

            // Automatic sync starts listening and stops again from its switch.
            until(scenario, "document.querySelector('#autoToggle')");
            run(scenario, "document.querySelector('#autoToggle').click()");
            until(scenario, "document.querySelector('#autoState').textContent.indexOf('On. Looking')===0");
            run(scenario, "document.querySelector('#autoToggle').click()");
            until(scenario, "document.querySelector('#autoState').textContent==='Off on this device.'");

            // Share builds the file link and opens Android's share sheet.
            run(scenario, "window.desktop.shareBackup().then(x=>window.shared=x).catch(e=>window.shared=e.message)");
            until(scenario, "window.shared===true");
            Thread.sleep(3000);
            String sheet = focus();
            shell("input keyevent 4");
            assertTrue("Share sheet did not open: " + sheet, !sheet.contains("local.ryusledger"));
        }
    }

    private static String shell(String command) throws Exception {
        try (InputStream output = new ParcelFileDescriptor.AutoCloseInputStream(
                InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command))) {
            // Reading to the end also waits for the command to finish.
            return new String(Vault.readLimited(output, 20_000_000), java.nio.charset.StandardCharsets.UTF_8);
        }
    }

    /** The window that currently has the keyboard focus, to tell the system prompt from the app. */
    private static String focus() throws Exception {
        for (String line : shell("dumpsys window").split("\n")) {
            if (line.contains("mCurrentFocus")) {
                return line.trim();
            }
        }
        return "unknown";
    }

    private static String unlockLog() throws Exception {
        StringBuilder found = new StringBuilder();
        for (String line : shell("logcat -d -t 2000").split("\n")) {
            if (line.matches("(?i).*(biometric|ryusledger|AndroidRuntime).*")) {
                found.append('\n').append(line);
            }
        }
        return found.substring(Math.max(0, found.length() - 5000));
    }

    private static void enterPin() throws Exception {
        // Type only once the system prompt has the keyboard; a slow emulator can take a while.
        for (int attempt = 0; attempt < 40; attempt++) {
            String window = focus();
            if (!window.contains("MainActivity") && !window.contains("=null") && !window.equals("unknown")) {
                break;
            }
            Thread.sleep(500);
        }
        Thread.sleep(2000);
        shell("input text 1379");
        shell("input keyevent 66");
    }

    /** Presses Back until the system prompt has gone; the first press may only close its keyboard. */
    private static String cancelPrompt() throws Exception {
        Thread.sleep(3000);
        StringBuilder seen = new StringBuilder("prompt: " + focus());
        for (int press = 0; press < 3 && !focus().contains("MainActivity"); press++) {
            shell("input keyevent 4");
            Thread.sleep(2000);
            seen.append(" / after back: ").append(focus());
        }
        return seen.toString();
    }

    private static void register(ActivityScenario<MainActivity> scenario, String email) throws Exception {
        until(scenario, "!signedIn && document.querySelector('#authCard button')");
        run(scenario, "window.desktop.register({email:'" + email + "',password:'" + PASS + "',name:'Quick'}).then(enter)");
        until(scenario, "signedIn");
    }

    private static void visible(ActivityScenario<MainActivity> scenario) {
        scenario.onActivity(activity -> {
            ViewGroup content = activity.findViewById(android.R.id.content);
            assertEquals("The screen must not be left blank", View.VISIBLE, content.getChildAt(0).getVisibility());
        });
    }

    /** Uses the emulator's phone PIN, which Android accepts in place of a fingerprint. */
    @Test
    public void quickUnlockIsKeptSeparatelyForEachAccount() throws Exception {
        String first = "a" + System.currentTimeMillis() + "@example.invalid";
        String second = "b" + System.currentTimeMillis() + "@example.invalid";
        shell("locksettings set-pin 1379");
        // Setting a screen lock can make Android rebuild open windows; let it settle.
        Thread.sleep(5000);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            register(scenario, first);
            String enable = "window.desktop.quickEnable().then(x=>window.on=x.enabled).catch(e=>window.on=e.message)";
            run(scenario, enable);
            enterPin();
            until(scenario, "window.on===true || !signedIn");
            // Android can rebuild the window late after a screen lock is set, which signs the app out.
            // Sign in and try once more; a real fault would fail the second time too.
            if (!"true".equals(run(scenario, "window.on===true"))) {
                until(scenario, "document.querySelector('#authCard button')");
                run(scenario, "window.desktop.login({email:'" + first + "',password:'" + PASS + "'}).then(enter)");
                until(scenario, "signedIn");
                run(scenario, enable);
                enterPin();
                until(scenario, "window.on===true");
            }

            run(scenario, "window.desktop.switchAccount({email:'+'}).then(()=>location.reload())");
            Thread.sleep(2000);
            register(scenario, second);
            run(scenario, "window.desktop.listAccounts().then(x=>window.list=x.accounts)");
            until(scenario, "window.list && window.list.find(a=>a.email==='" + first + "').quick===true"
                    + " && window.list.find(a=>a.email==='" + second + "').quick===false");

            // Switching to the first account asks for the phone lock and opens it.
            run(scenario, "window.desktop.switchAccount({email:'" + first + "'}).then(()=>location.reload())");
            enterPin();
            until(scenario, "signedIn && accountEmail==='" + first + "'");

            // Cancelling after returning to the app must show the sign-in screen.
            scenario.moveToState(Lifecycle.State.CREATED);
            scenario.moveToState(Lifecycle.State.RESUMED);
            String seen = cancelPrompt();
            try {
                until(scenario, "!signedIn && document.querySelector('.who')");
            } catch (AssertionError error) {
                throw new AssertionError(seen + " | " + error.getMessage() + unlockLog());
            }
            Thread.sleep(2000);
            visible(scenario);

            // And that account can still be opened from the list.
            run(scenario, "document.querySelector('.who [data-value=\"" + first + "\"]').click()");
            enterPin();
            until(scenario, "signedIn && accountEmail==='" + first + "'");
            run(scenario, "window.desktop.forgetDevice().then(()=>window.desktop.switchAccount({email:''})).then(()=>window.done=true)");
            until(scenario, "window.done");
        } finally {
            shell("locksettings clear --old 1379");
        }
    }
}

