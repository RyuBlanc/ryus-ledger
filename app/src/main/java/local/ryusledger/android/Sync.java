package local.ryusledger.android;

import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Direct device-to-device sync over the local network.
 * <p>
 * Each message is a length-prefixed JSON object whose ledger is encrypted and
 * authenticated with the account's master key (see Vault.syncSeal), so only a
 * device holding the same account can read or forge it. Passwords and recovery
 * wrappers are never sent.
 */
final class Sync {

    static final int PORT = 47615;
    private static final int LIMIT = 25_000_000;

    private final Vault vault;
    private final int port;
    private ServerSocket server;
    private Socket peer;

    Sync(Vault vault) {
        this(vault, PORT);
    }

    Sync(Vault vault, int port) {
        this.vault = vault;
        this.port = port;
    }

    static List<String> addresses() throws Exception {
        List<String> found = new ArrayList<>();

        for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!network.isUp() || network.isLoopback()) {
                continue;
            }

            for (InetAddress address : Collections.list(network.getInetAddresses())) {
                if (address instanceof Inet4Address && address.isSiteLocalAddress()) {
                    found.add(address.getHostAddress());
                }
            }
        }

        return found;
    }

    /** Waits for one device. Returns its ledger, or null when stopped. */
    JSONObject await(int timeoutMillis) throws Exception {
        stop();

        ServerSocket listening = new ServerSocket(port);

        synchronized (this) {
            server = listening;
        }

        try {
            Socket socket = listening.accept();
            socket.setSoTimeout(30_000);

            synchronized (this) {
                peer = socket;
            }

            try {
                return vault.syncOpen(receive(socket));
            } catch (Exception error) {
                send(socket, new JSONObject().put("error", "The other device is signed in to a different account."));
                socket.close();
                throw error;
            }

        } catch (SocketTimeoutException error) {
            throw new Exception("No device connected. Check both are on the same Wi-Fi.");

        } catch (IOException error) {
            if (listening.isClosed()) {
                return null;
            }

            throw error;

        } finally {
            listening.close();
        }
    }

    /** Sends the merged ledger back to the waiting device. */
    void reply(JSONObject data) throws Exception {
        Socket socket;

        synchronized (this) {
            socket = peer;
            peer = null;
        }

        if (socket == null) {
            throw new Exception("No device is connected.");
        }

        try (Socket closing = socket) {
            send(closing, vault.syncSeal(data));
        }
    }

    JSONObject connect(String address, JSONObject data) throws Exception {
        String[] parts = address.trim().split(":");

        if (!parts[0].matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}") || parts.length > 2) {
            throw new Exception("Enter the address as shown, for example 192.168.1.5");
        }

        JSONObject request = vault.syncSeal(data);

        try (Socket socket = new Socket()) {
            try {
                socket.connect(new InetSocketAddress(parts[0], parts.length > 1 ? Integer.parseInt(parts[1]) : port), 10_000);
            } catch (IOException error) {
                throw new Exception("Cannot reach that device. Press Wait there first, and use the same Wi-Fi.");
            }

            socket.setSoTimeout(60_000);
            send(socket, request);

            JSONObject response = receive(socket);

            if (response.has("error")) {
                throw new Exception(response.getString("error"));
            }

            return vault.syncOpen(response);
        }
    }

    synchronized void stop() {
        try {
            if (server != null) {
                server.close();
            }

            if (peer != null) {
                peer.close();
            }
        } catch (IOException ignored) {
            // Closing is best effort.
        }

        server = null;
        peer = null;
    }

    private static void send(Socket socket, JSONObject message) throws Exception {
        byte[] body = message.toString().getBytes(StandardCharsets.UTF_8);
        DataOutputStream output = new DataOutputStream(socket.getOutputStream());
        output.writeInt(body.length);
        output.write(body);
        output.flush();
    }

    private static JSONObject receive(Socket socket) throws Exception {
        DataInputStream input = new DataInputStream(socket.getInputStream());
        int length = input.readInt();

        if (length < 2 || length > LIMIT) {
            throw new Exception("Invalid sync message.");
        }

        byte[] body = new byte[length];
        input.readFully(body);

        return new JSONObject(new String(body, StandardCharsets.UTF_8));
    }
}
