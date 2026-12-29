package local.ryusledger.android;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import android.content.Context;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.InputStream;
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
        }
    }
}
