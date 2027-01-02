package local.ryusledger.android;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Automatic sync: finds this account's other devices on the same network. Twin of desktop/autosync.js.
 * <p>
 * A hello says "a device with this account is listening here, and its ledger looks like this". It is
 * signed with a key made from the account key, so other accounts and other people cannot fake or read
 * it. The ledger itself travels encrypted, exactly as in {@link Sync}. Deciding when to sync is done
 * by auto.js, which asks with {@link #poll} every few seconds.
 */
final class AutoSync {

    static final int PORT = 47616;
    private static final String KIND = "ryu-hello-v1";
    private static final long RECENT = 12_000;
    private static final long HELD = 45_000;

    private final Vault vault;
    private final Sync sync;
    private final String id;
    private final int port;
    private final List<InetSocketAddress> targets;

    private final Map<String, Peer> peers = new HashMap<>();
    private DatagramSocket udp;
    private ServerSocket server;
    private Socket waiting;
    private JSONObject incoming;
    private long since;
    private volatile String state = "";
    private volatile boolean busy;

    private static final class Peer {
        String address;
        String state;
        long seen;
    }

    AutoSync(Vault vault, String id) {
        this(vault, id, PORT, null);
    }

    /** targets: used instead of broadcasting, by the emulator test. */
    AutoSync(Vault vault, String id, int port, List<InetSocketAddress> targets) {
        this.vault = vault;
        this.sync = new Sync(vault);
        this.id = id;
        this.port = port;
        this.targets = targets;
    }

    private synchronized void start() throws Exception {
        if (udp != null) {
            return;
        }

        ServerSocket listening = new ServerSocket(0);
        DatagramSocket socket = new DatagramSocket(null);

        try {
            socket.setReuseAddress(true);
            socket.setBroadcast(true);
            socket.bind(new InetSocketAddress(port));
        } catch (IOException error) {
            listening.close();
            socket.close();
            throw new Exception("Automatic sync cannot start: " + error.getMessage());
        }

        server = listening;
        udp = socket;
        new Thread(() -> hear(socket), "ryu-hello").start();
        new Thread(() -> listen(listening), "ryu-auto").start();
    }

    synchronized void stop() {
        if (udp != null) {
            udp.close();
        }

        try {
            if (server != null) {
                server.close();
            }

            if (waiting != null) {
                waiting.close();
            }
        } catch (IOException ignored) {
            // Closing is best effort.
        }

        sync.stop();
        udp = null;
        server = null;
        waiting = null;
        incoming = null;
        state = "";
        peers.clear();
    }

    private static List<InetSocketAddress> broadcasts(int port) throws Exception {
        List<InetSocketAddress> all = new ArrayList<>();
        all.add(new InetSocketAddress(InetAddress.getByName("255.255.255.255"), port));

        for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!network.isUp() || network.isLoopback()) {
                continue;
            }

            for (InterfaceAddress address : network.getInterfaceAddresses()) {
                if (address.getBroadcast() != null) {
                    all.add(new InetSocketAddress(address.getBroadcast(), port));
                }
            }
        }

        return all;
    }

    private String sign(String from, int tcp, String tag, int reply) throws Exception {
        return vault.mac(KIND + "|" + from + "|" + tcp + "|" + tag + "|" + reply);
    }

    private void hello(DatagramSocket socket, InetSocketAddress target, boolean reply) {
        try {
            ServerSocket listening;

            synchronized (this) {
                listening = server;
            }

            if (listening == null) {
                return;
            }

            int tcp = listening.getLocalPort();
            String tag = state;
            byte[] body = new JSONObject()
                    .put("ryu", KIND)
                    .put("d", id)
                    .put("p", tcp)
                    .put("s", tag)
                    .put("r", reply ? 1 : 0)
                    .put("m", sign(id, tcp, tag, reply ? 1 : 0))
                    .toString()
                    .getBytes(StandardCharsets.UTF_8);

            socket.send(new DatagramPacket(body, body.length, target));
        } catch (Exception ignored) {
            // An interface without a route, or signing after sign-out: the next hello tries again.
        }
    }

    private void hear(DatagramSocket socket) {
        byte[] buffer = new byte[700];

        while (!socket.isClosed()) {
            try {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                socket.receive(packet);

                if (packet.getLength() > 600 || state.isEmpty()) {
                    continue;
                }

                JSONObject hello = new JSONObject(
                        new String(buffer, 0, packet.getLength(), StandardCharsets.UTF_8));
                String from = hello.optString("d");
                int tcp = hello.optInt("p");
                String tag = hello.optString("s");
                int reply = hello.optInt("r");

                if (!KIND.equals(hello.optString("ryu")) || from.isEmpty() || from.equals(id)
                        || tcp <= 0 || tcp > 65535
                        || !sign(from, tcp, tag, reply).equals(hello.optString("m"))) {
                    continue;
                }

                Peer peer = new Peer();
                peer.address = packet.getAddress().getHostAddress() + ":" + tcp;
                peer.state = tag;
                peer.seen = System.currentTimeMillis();

                synchronized (this) {
                    peers.put(from, peer);
                }

                // Answer a broadcast directly, so it is enough for one side to hear the other.
                if (reply == 0) {
                    hello(socket, (InetSocketAddress) packet.getSocketAddress(), true);
                }
            } catch (Exception ignored) {
                // Not for us, or the socket was closed.
            }
        }
    }

    private void listen(ServerSocket listening) {
        while (!listening.isClosed()) {
            Socket socket = null;

            try {
                socket = listening.accept();
                socket.setSoTimeout(30_000);
                take(socket);
            } catch (Exception error) {
                try {
                    if (socket != null) {
                        socket.close();
                    }
                } catch (IOException ignored) {
                    // Closing is best effort.
                }
            }
        }
    }

    private void take(Socket socket) throws Exception {
        JSONObject request = Sync.receive(socket);
        JSONObject data;

        try {
            data = vault.syncOpen(request).getJSONObject("data");
        } catch (Exception error) {
            Sync.send(socket, new JSONObject().put("error", "The other device is signed in to a different account."));
            socket.close();
            return;
        }

        synchronized (this) {
            // One at a time; refusing while we connect out avoids two devices waiting on each other.
            if (busy || waiting != null && System.currentTimeMillis() - since < HELD) {
                Sync.send(socket, new JSONObject().put("error", "busy"));
                socket.close();
                return;
            }

            if (waiting != null) {
                waiting.close();
            }

            waiting = socket;
            incoming = data;
            since = System.currentTimeMillis();
        }
    }

    /** Says hello, and returns who else is here and any ledger waiting to be merged. */
    JSONObject poll(String ledgerState) throws Exception {
        start();
        state = vault.mac("state|" + ledgerState).substring(0, 32);

        DatagramSocket socket;

        synchronized (this) {
            socket = udp;
        }

        if (socket != null) {
            for (InetSocketAddress target : targets != null ? targets : broadcasts(port)) {
                hello(socket, target, false);
            }
        }

        synchronized (this) {
            JSONArray found = new JSONArray();

            for (Map.Entry<String, Peer> entry : peers.entrySet()) {
                Peer peer = entry.getValue();

                if (System.currentTimeMillis() - peer.seen < RECENT) {
                    found.put(new JSONObject()
                            .put("d", entry.getKey())
                            .put("address", peer.address)
                            .put("s", peer.state));
                }
            }

            JSONObject out = new JSONObject().put("me", id).put("mine", state).put("peers", found);

            if (incoming != null) {
                out.put("incoming", incoming);
                incoming = null;
            }

            return out;
        }
    }

    JSONObject connect(String address, JSONObject data) throws Exception {
        busy = true;

        try {
            return sync.connect(address, data);
        } finally {
            busy = false;
        }
    }

    void reply(JSONObject data) throws Exception {
        Socket socket;

        synchronized (this) {
            socket = waiting;
            waiting = null;
        }

        if (socket == null || socket.isClosed()) {
            throw new Exception("The other device stopped waiting.");
        }

        try (Socket closing = socket) {
            Sync.send(closing, vault.syncSeal(data));
        }
    }
}
