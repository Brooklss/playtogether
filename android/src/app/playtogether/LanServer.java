package app.playtogether;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * scripts/lan.mjs for Android: serves the game that is packed into the app, and passes the
 * players' and phones' messages between them. Same addresses, same wire format; tests/android.test.ts
 * runs it against the game's own connection code. Uses nothing of Android, so that it can be tested
 * on a computer.
 */
public final class LanServer {
  /** Where the built game (dist/) is. Returns null when there is no such file. */
  public interface Files { byte[] read(String path) throws IOException; }

  private static final Charset UTF8 = StandardCharsets.UTF_8, LATIN = StandardCharsets.ISO_8859_1;
  /** Peer ids are this long on the wire (see LanTransport). */
  private static final int ID = 10;
  private static final int MAX_FRAME = 4 * 1024 * 1024;
  /** A connection so far behind is given up rather than filling the memory. */
  private static final int MAX_WAITING = 2000;
  private static final int MAX_CONNECTIONS = 96;
  private static final Pattern T = field("t"), ROOM = field("room"), PEER = field("id"), N = Pattern.compile("\"n\"\\s*:\\s*(\\d{1,15})");
  private static final Map<String, String> TYPES = new HashMap<>();
  static {
    String[] t = { "html", "text/html; charset=utf-8", "js", "text/javascript; charset=utf-8", "mjs", "text/javascript; charset=utf-8", "css", "text/css; charset=utf-8",
      "json", "application/json", "webp", "image/webp", "png", "image/png", "jpg", "image/jpeg", "svg", "image/svg+xml", "ico", "image/x-icon", "glb", "model/gltf-binary",
      "wasm", "application/wasm", "woff2", "font/woff2", "ktx2", "image/ktx2", "txt", "text/plain; charset=utf-8" };
    for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
  }
  private static Pattern field(String name) { return Pattern.compile("\"" + name + "\"\\s*:\\s*\"([^\"\\\\]{1,64})\""); }

  private final ServerSocket server;
  private final Files files;
  private final boolean tv;
  /** room code -> (peer id -> connection); also the lock for all of it. */
  private final Map<String, Map<String, Peer>> rooms = new HashMap<>();
  private int open;

  public LanServer(int port, Files files, boolean tv) throws IOException {
    this.files = files; this.tv = tv;
    server = new ServerSocket(port, 50);
    Thread t = new Thread(this::accept, "lan-accept");
    t.setDaemon(true);
    t.start();
  }
  public int port() { return server.getLocalPort(); }
  public void close() {
    try { server.close(); } catch (IOException e) { /* closing anyway */ }
    synchronized (rooms) { for (Map<String, Peer> r : rooms.values()) for (Peer p : new ArrayList<>(r.values())) p.kill(); }
  }

  /** This device's address on the local network, as phones see it. */
  public static String address() {
    String best = "localhost"; int rank = 99;
    try {
      for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
        if (!n.isUp() || n.isLoopback()) continue;
        // (a phone's mobile data also has an address, which nobody on the Wi-Fi can reach)
        int far = n.getName().startsWith("wlan") || n.getName().startsWith("eth") || n.getName().startsWith("ap") || n.getName().startsWith("swlan") ? 0 : 20;
        for (InetAddress a : Collections.list(n.getInetAddresses())) {
          if (!(a instanceof Inet4Address)) continue;
          String s = a.getHostAddress();
          int r = far + (s.startsWith("192.168.") ? 0 : s.startsWith("10.") ? 1 : a.isSiteLocalAddress() ? 2 : s.startsWith("169.254.") ? 9 : 5);
          if (r < rank) { rank = r; best = s; }
        }
      }
    } catch (IOException e) { /* no network: only this device */ }
    return best;
  }

  private void accept() {
    while (!server.isClosed()) {
      try {
        Socket s = server.accept();
        synchronized (rooms) { if (open >= MAX_CONNECTIONS) { s.close(); continue; } open++; }
        Thread t = new Thread(() -> { try { serve(s); } catch (IOException | RuntimeException e) { /* that connection only */ } finally { try { s.close(); } catch (IOException e) { /* gone */ } synchronized (rooms) { open--; } } }, "lan");
        t.setDaemon(true);
        t.start();
      } catch (IOException e) { if (server.isClosed()) return; }
    }
  }

  // ------------------------------------------------------------------ files

  private static String line(InputStream in) throws IOException {
    ByteArrayOutputStream b = new ByteArrayOutputStream();
    for (int c; (c = in.read()) >= 0; ) { if (c == '\n') return b.toString("ISO-8859-1").trim(); if (b.size() > 8192) throw new IOException("line too long"); b.write(c); }
    return null;
  }

  private void serve(Socket s) throws IOException {
    s.setTcpNoDelay(true);
    s.setSoTimeout(30000);
    BufferedInputStream in = new BufferedInputStream(s.getInputStream(), 16384);
    OutputStream out = new BufferedOutputStream(s.getOutputStream(), 32768);
    for (String request; (request = line(in)) != null; ) {
      if (request.isEmpty()) continue;
      Map<String, String> head = new LinkedHashMap<>();
      for (String h; (h = line(in)) != null && !h.isEmpty(); ) { int c = h.indexOf(':'); if (c > 0 && head.size() < 100) head.put(h.substring(0, c).toLowerCase(Locale.ROOT), h.substring(c + 1).trim()); }
      String[] r = request.split(" ");
      if (r.length < 2) return;
      String path = r[1];
      int q = path.indexOf('?');
      if (q >= 0) path = path.substring(0, q);
      String key = head.get("sec-websocket-key");
      if (key != null && "/lan".equals(path)) { new Peer(s, in, key).run(); return; }
      if (!r[0].equals("GET") && !r[0].equals("HEAD")) { answer(out, "405 Method Not Allowed", "text/plain", new byte[0], "", true); return; }
      boolean body = r[0].equals("GET");
      if (path.matches("/tv/?")) { answer(out, "302 Found", "text/plain", new byte[0], "Location: /?tv=1\r\n", body); continue; }
      if (path.matches("/pad/?")) { answer(out, "302 Found", "text/plain", new byte[0], "Location: /pad.html\r\n", body); continue; }
      byte[] data = null; String name = "";
      try {
        name = URLDecoder.decode(path.replace("+", "%2B"), "UTF-8").substring(1);
        if (name.isEmpty()) name = "index.html";
        if (!name.contains("..") && !name.contains("\\") && !name.contains(":") && !name.startsWith("/")) data = files.read(name);
      } catch (IllegalArgumentException e) { /* not a path */ }
      if (data == null) { answer(out, "404 Not Found", "text/plain", "Not found".getBytes(UTF8), "", body); continue; }
      String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT), type = TYPES.get(ext);
      boolean html = ext.equals("html");
      if (html) {
        String host = head.get("host"), base = host == null || !host.matches("[A-Za-z0-9.:\\-\\[\\]]+") || host.matches("(localhost|127\\.|\\[::1\\]).*") ? address() + ":" + port() : host;
        String info = "<script>window.__LAN__={\"url\":\"http://" + base + "/\"" + (tv && s.getInetAddress().isLoopbackAddress() ? ",\"tv\":true" : "") + "}</script></head>";
        data = new String(data, UTF8).replace("</head>", info).getBytes(UTF8);
      }
      answer(out, "200 OK", type == null ? "application/octet-stream" : type, data, html ? "Cache-Control: no-store\r\n" : "Cache-Control: public, max-age=3600\r\n", body);
    }
  }
  private static void answer(OutputStream out, String status, String type, byte[] data, String more, boolean body) throws IOException {
    out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + data.length + "\r\n" + more + "\r\n").getBytes(LATIN));
    if (body) out.write(data);
    out.flush();
  }

  // ------------------------------------------------------------------ messages

  private static byte[] frame(int op, byte[]... parts) {
    int n = 0;
    for (byte[] p : parts) n += p.length;
    int h = n < 126 ? 2 : n < 65536 ? 4 : 10, at = h;
    byte[] b = new byte[h + n];
    b[0] = (byte) (0x80 | op);
    if (h == 2) b[1] = (byte) n;
    else if (h == 4) { b[1] = 126; b[2] = (byte) (n >> 8); b[3] = (byte) n; }
    else { b[1] = 127; for (int i = 0; i < 4; i++) b[6 + i] = (byte) (n >>> (24 - 8 * i)); }
    for (byte[] p : parts) { System.arraycopy(p, 0, b, at, p.length); at += p.length; }
    return b;
  }
  private static byte[] text(String s) { return frame(1, s.getBytes(UTF8)); }
  private static String quoted(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }
  private static String find(Pattern p, String s) { Matcher m = p.matcher(s); return m.find() ? m.group(1) : null; }

  /** One player's or phone's connection. */
  private final class Peer {
    private final Socket socket;
    private final DataInputStream in;
    private final String key;
    /** Written by a thread of its own: one device with bad Wi-Fi never holds up the others. */
    private final LinkedBlockingQueue<byte[]> waiting = new LinkedBlockingQueue<>(MAX_WAITING);
    private String room, id;

    Peer(Socket socket, InputStream in, String key) { this.socket = socket; this.in = new DataInputStream(in); this.key = key; }
    void send(byte[] frame) { if (!waiting.offer(frame)) kill(); }
    void kill() { try { socket.close(); } catch (IOException e) { /* gone */ } }

    void run() throws IOException {
      final OutputStream out = socket.getOutputStream();
      try {
        byte[] sum = MessageDigest.getInstance("SHA-1").digest((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(LATIN));
        out.write(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + base64(sum) + "\r\n\r\n").getBytes(LATIN));
        out.flush();
      } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
      socket.setSoTimeout(0);
      Thread writer = new Thread(() -> { try { for (;;) { out.write(waiting.take()); out.flush(); } } catch (IOException | InterruptedException e) { kill(); } }, "lan-out");
      writer.setDaemon(true);
      writer.start();
      try { read(); } finally { quit(); writer.interrupt(); }
    }

    private void read() throws IOException {
      ByteArrayOutputStream parts = new ByteArrayOutputStream();
      int partOp = 0;
      for (;;) {
        int a = in.readUnsignedByte(), b = in.readUnsignedByte(), op = a & 15;
        long len = b & 127;
        if (len == 126) len = in.readUnsignedShort(); else if (len == 127) len = in.readLong();
        if (len < 0 || len + parts.size() > MAX_FRAME || (b & 0x80) == 0) return;
        byte[] mask = new byte[4], data = new byte[(int) len];
        in.readFully(mask); in.readFully(data);
        for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
        if (op == 8) { send(frame(8)); return; }
        if (op == 9) { send(frame(10, data)); continue; }
        if (op == 10) continue;
        if (op != 0) { partOp = op; parts.reset(); }
        parts.write(data);
        if ((a & 0x80) != 0) { hear(partOp, parts.toByteArray()); parts.reset(); }
      }
    }

    private void hear(int op, byte[] data) {
      if (op == 1) {
        String m = new String(data, UTF8), t = find(T, m);
        if ("ping".equals(t)) { String n = find(N, m); if (n != null) send(text("{\"t\":\"pong\",\"n\":" + n + "}")); }
        else if ("leave".equals(t)) quit();
        else if ("join".equals(t)) { String r = find(ROOM, m), i = find(PEER, m); if (r != null && i != null && i.length() == ID && i.matches("[!-~]+")) join(r, i); }
        return;
      }
      if (op != 2 || data.length < 3) return;
      // [channel][kind][number of targets][targets…][payload] in, [channel][kind][from][payload] out.
      int count = data[2] & 255, at = 3 + count * ID;
      if (data.length < at) return;
      byte[] rest = new byte[data.length - at];
      System.arraycopy(data, at, rest, 0, rest.length);
      synchronized (rooms) {
        Map<String, Peer> r = room == null ? null : rooms.get(room);
        if (r == null) return;
        byte[] out = frame(2, new byte[] { data[0], data[1] }, id.getBytes(LATIN), rest);
        if (count == 0) { for (Peer p : new ArrayList<>(r.values())) if (p != this) p.send(out); }
        else for (int i = 0; i < count; i++) { Peer p = r.get(new String(data, 3 + i * ID, ID, LATIN)); if (p != null && p != this) p.send(out); }
      }
    }

    private void join(String to, String as) {
      synchronized (rooms) {
        quit();
        Map<String, Peer> r = rooms.get(to);
        if (r == null) rooms.put(to, r = new LinkedHashMap<>());
        Peer old = r.remove(as);
        if (old != null) old.kill(); // the same player again (a reload): the old connection goes
        List<String> ids = new ArrayList<>();
        for (Map.Entry<String, Peer> e : r.entrySet()) { ids.add(quoted(e.getKey())); e.getValue().send(text("{\"t\":\"join\",\"id\":" + quoted(as) + "}")); }
        r.put(as, this);
        room = to; id = as;
        send(text("{\"t\":\"peers\",\"ids\":[" + String.join(",", ids) + "]}"));
      }
    }

    private void quit() {
      synchronized (rooms) {
        Map<String, Peer> r = room == null ? null : rooms.get(room);
        if (r != null && r.get(id) == this) {
          r.remove(id);
          for (Peer p : new ArrayList<>(r.values())) p.send(text("{\"t\":\"leave\",\"id\":" + quoted(id) + "}"));
          if (r.isEmpty()) rooms.remove(room);
        }
        room = null;
      }
    }
  }

  /** (java.util.Base64 is missing on older televisions.) */
  private static String base64(byte[] b) {
    String abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < b.length; i += 3) {
      int left = b.length - i, n = (b[i] & 255) << 16 | (left > 1 ? (b[i + 1] & 255) << 8 : 0) | (left > 2 ? b[i + 2] & 255 : 0);
      s.append(abc.charAt(n >> 18)).append(abc.charAt(n >> 12 & 63)).append(left > 1 ? abc.charAt(n >> 6 & 63) : '=').append(left > 2 ? abc.charAt(n & 63) : '=');
    }
    return s.toString();
  }

  /** For the tests: serves a folder on this computer. */
  public static void main(String[] args) throws Exception {
    final java.nio.file.Path root = java.nio.file.Paths.get(args[0]).toAbsolutePath();
    LanServer s = new LanServer(0, path -> { java.nio.file.Path f = root.resolve(path).normalize(); return f.startsWith(root) && java.nio.file.Files.isRegularFile(f) ? java.nio.file.Files.readAllBytes(f) : null; }, true);
    System.out.println("PORT " + s.port());
    System.in.read(); // until the test closes its end
    s.close();
  }
}
