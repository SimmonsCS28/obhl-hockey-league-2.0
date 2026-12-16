package com.obhl.attendance.demo;

import com.obhl.attendance.Attendance;
import com.obhl.attendance.Attendance.Rsvp;
import com.obhl.attendance.demo.DemoStore.Persona;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public final class Main {
    /** The late tap, if any, waits here to be shown once. */
    private record Session(String key, String context, Persona person, GamePage.LateTap late) {
        Session with(GamePage.LateTap tap) { return new Session(key, context, person, tap); }
    }
    private final Map<String, Session> sessions = new HashMap<>();
    private final DemoStore store;
    private final String host;

    private Main(DemoStore store, String host) { this.store = store; this.host = host; }

    public static void main(String[] args) throws IOException {
        int port = Integer.parseInt(args[0]);
        var server = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 8);
        String host = "127.0.0.1:" + server.getAddress().getPort();
        // An optional third argument freezes the clock, to preview the day before a game or the last three hours.
        Clock clock = args.length > 2 && !args[2].isBlank() ? Clock.fixed(Instant.parse(args[2]), ZoneOffset.UTC) : Clock.systemUTC();
        var store = new DemoStore(Path.of(args[1]), clock);
        store.sendReminders();
        Executors.newSingleThreadScheduledExecutor(task -> {
            var thread = new Thread(task, "attendance-reminders");
            thread.setDaemon(true);
            return thread;
        }).scheduleAtFixedRate(() -> {
            try { store.sendReminders(); } catch (IOException e) { System.err.println("Could not save reminders: " + e); }
        }, 1, 1, TimeUnit.MINUTES);
        var app = new Main(store, host);
        server.createContext("/", app::handle);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(0);
            try { store.close(); } catch (IOException ignored) {}
        }));
        server.start();
        System.out.println("Synthetic game attendance demo at http://" + host + "/");
    }

    private void handle(HttpExchange x) throws IOException {
        try (x) {
            var h = x.getResponseHeaders();
            h.set("Cache-Control", "no-store");
            h.set("X-Content-Type-Options", "nosniff");
            h.set("Referrer-Policy", "same-origin");
            h.set("Content-Security-Policy", "default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
            if (!host.equals(x.getRequestHeaders().getFirst("Host"))) { sendText(x, 403, "Loopback host required"); return; }
            String method = x.getRequestMethod(), path = x.getRequestURI().getRawPath();
            try {
                String assetType = assetType(path);
                if ("GET".equals(method) && assetType != null) {
                    try (var stream = Main.class.getResourceAsStream(path)) {
                        if (stream == null) sendText(x, 404, "Asset not found");
                        else send(x, 200, assetType, stream.readAllBytes());
                    }
                } else if ("GET".equals(method) && "/".equals(path)) {
                    int game = game(params(x.getRequestURI().getRawQuery()));
                    Session session = session(x);
                    if (session == null) session = login(x, Persona.HOME_PLAYER);
                    var late = session.late != null && session.late.game() == game ? session.late : null;
                    if (late != null) sessions.put(session.key, session.with(null));
                    send(x, 200, "text/html", GamePage.render(store, session.person, game, session.context, late).getBytes(StandardCharsets.UTF_8));
                } else if ("POST".equals(method) && Set.of("/rsvp","/persona").contains(path)) {
                    post(x, path);
                } else sendText(x, 404, "Page not found");
            } catch (IllegalArgumentException e) { sendText(x, 400, "Invalid game or response"); }
            catch (IllegalStateException e) { sendText(x, 409, e.getMessage()); }
            catch (IOException e) { sendText(x, 500, "Could not save this change. Reload and try again."); }
        }
    }

    private static String assetType(String path) {
        if (path.equals("/attendance-navigation.js")) return "text/javascript";
        if (Set.of("/site.css", "/attendance.css", "/brand/fonts/fonts.css").contains(path)) return "text/css";
        if (path.matches("/brand/fonts/Saira(Condensed)?_(400Regular|500Medium|600SemiBold|700Bold|800ExtraBold|900Black)\\.ttf"))
            return "font/ttf";
        return switch (path) {
            case "/assets/images/buzzard-logo.png" -> "image/png";
            case "/assets/images/buzzard-full.jpg", "/assets/images/Hg5oI1.jpg" -> "image/jpeg";
            default -> null;
        };
    }

    private void post(HttpExchange x, String path) throws IOException {
        String type = x.getRequestHeaders().getFirst("Content-Type");
        if (!("http://" + host).equals(x.getRequestHeaders().getFirst("Origin"))
                || type == null || !type.split(";", 2)[0].equals("application/x-www-form-urlencoded")) {
            sendText(x, 403, "Same-origin form required"); return;
        }
        byte[] bytes = x.getRequestBody().readNBytes(2049);
        if (bytes.length > 2048) { sendText(x, 413, "Form too large"); return; }
        var form = params(new String(bytes, StandardCharsets.UTF_8));
        Session existing = session(x);
        if (existing == null || !existing.context.equals(form.get("context"))) {
            sendText(x, 403, "Your demo role changed. Reload before submitting."); return;
        }
        int game = game(form);
        if (path.equals("/rsvp")) {
            boolean forPlayer = form.containsKey("skater");
            if (!form.keySet().equals(forPlayer ? Set.of("game","context","choice","skater") : Set.of("game","context","choice")))
                throw new IllegalArgumentException();
            long skater = forPlayer ? Long.parseLong(form.get("skater")) : existing.person.account();
            Rsvp choice = Rsvp.valueOf(form.get("choice"));
            try { store.reply(game, existing.person, skater, choice); }
            catch (Attendance.GameStarted e) { sessions.put(existing.key, existing.with(new GamePage.LateTap(game, skater, choice))); }
        } else {
            if (!form.keySet().equals(Set.of("game","context","persona"))) throw new IllegalArgumentException();
            Persona next = Persona.valueOf(form.get("persona"));
            sessions.remove(existing.key);
            login(x, next);
        }
        x.getResponseHeaders().set("Location", "/?game=" + game);
        x.sendResponseHeaders(303, -1);
    }

    private Session login(HttpExchange x, Persona person) {
        Session session = new Session(UUID.randomUUID().toString(), UUID.randomUUID().toString(), person, null);
        sessions.put(session.key, session);
        x.getResponseHeaders().set("Set-Cookie", "attendance-demo=" + session.key + "; Path=/; HttpOnly; SameSite=Strict");
        return session;
    }
    private Session session(HttpExchange x) {
        for (String line : x.getRequestHeaders().getOrDefault("Cookie", List.of()))
            for (String part : line.split(";")) {
                String value = part.strip();
                if (value.startsWith("attendance-demo=")) return sessions.get(value.substring("attendance-demo=".length()));
            }
        return null;
    }
    private int game(Map<String,String> p) {
        if (!p.containsKey("game")) return store.now().isBefore(store.start(1)) ? 1 : 2;
        int game = Integer.parseInt(p.get("game"));
        if (game < 1 || game > 2) throw new IllegalArgumentException("Unknown game");
        return game;
    }
    private static Map<String,String> params(String text) {
        var map = new HashMap<String,String>();
        if (text == null || text.isBlank()) return map;
        for (String item : text.split("&")) {
            String[] kv = item.split("=", 2);
            if (kv.length != 2) throw new IllegalArgumentException("Invalid form field");
            String key = URLDecoder.decode(kv[0], StandardCharsets.UTF_8);
            if (map.putIfAbsent(key, URLDecoder.decode(kv[1], StandardCharsets.UTF_8)) != null)
                throw new IllegalArgumentException("Duplicate form field");
        }
        return map;
    }
    private static void sendText(HttpExchange x, int code, String message) throws IOException {
        send(x, code, "text/plain", message.getBytes(StandardCharsets.UTF_8));
    }
    private static void send(HttpExchange x, int code, String type, byte[] bytes) throws IOException {
        x.getResponseHeaders().set("Content-Type", type.startsWith("text/") ? type + "; charset=utf-8" : type);
        x.sendResponseHeaders(code, bytes.length);
        x.getResponseBody().write(bytes);
    }
}
