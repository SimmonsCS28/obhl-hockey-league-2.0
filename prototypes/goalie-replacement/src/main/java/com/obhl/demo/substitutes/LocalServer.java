package com.obhl.demo.substitutes;

import com.fasterxml.jackson.core.JacksonException;
import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import static com.obhl.demo.substitutes.CoordinatorStore.*;
import static com.obhl.demo.substitutes.Fixtures.*;

public final class LocalServer {
    private record Login(String persona) { }
    private record Session(Person person, Instant expires) { }
    private final CoordinatorStore store;
    private final int port;
    private final String cookie;
    private final Map<String,Session> sessions = new ConcurrentHashMap<>();
    private final Clock clock;
    private final Set<String> hosts;

    LocalServer(CoordinatorStore store, int port, Clock clock) {
        this.store = store;
        this.port = port;
        this.clock = clock;
        this.hosts = Set.of("127.0.0.1:" + port, "localhost:" + port);
        this.cookie = "obhl_goalies_" + port;
    }

    private static int config(String key, int defaultValue, int min, int max) {
        int value = Integer.parseInt(System.getenv().getOrDefault(key, String.valueOf(defaultValue)));
        if (value < min || value > max) throw new IllegalArgumentException(key + " must be in " + min + ".." + max);
        return value;
    }

    public static void main(String[] args) throws Exception {
        int port = config("OBHL_GOALIE_PORT", 8768, 1, 65535);
        int seconds = config("OBHL_GOALIE_OFFER_SECONDS", 120, 1, 24 * 60 * 60);
        Clock clock = Clock.systemUTC();
        var start = System.getenv("OBHL_GOALIE_GAME_SECONDS") == null
                ? LocalDate.now(clock.withZone(LOCAL)).plusDays(1).atTime(20,15).atZone(LOCAL).toInstant()
                : clock.instant().plusSeconds(config("OBHL_GOALIE_GAME_SECONDS", 0, 3, 365 * 86400));
        var data = Path.of(System.getenv().getOrDefault("OBHL_GOALIE_DATA", "build/demo-data"));
        var store = new CoordinatorStore(data, Duration.ofSeconds(seconds), clock, start);
        var app = new LocalServer(store, port, clock);
        var http = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port), 32);
        var requests = Executors.newFixedThreadPool(6);
        http.setExecutor(requests);
        http.createContext("/", app::handle);
        store.tick();
        var timer = Executors.newSingleThreadScheduledExecutor();
        timer.scheduleWithFixedDelay(() -> {
            try {
                store.tick();
                app.sessions.values().removeIf(s -> !clock.instant().isBefore(s.expires));
            } catch (Exception e) {
                System.err.println("Coordinator refresh failed: " + e.getClass().getSimpleName());
            }
        }, 1, 1, TimeUnit.SECONDS);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            http.stop(0);
            requests.shutdownNow();
            timer.shutdownNow();
            try { store.close(); } catch (IOException ignored) { }
        }));
        http.start();
        System.out.println("OBHL goalie coordinator ready at http://127.0.0.1:" + port);
    }

    private static void json(HttpExchange x, int status, Object value) throws IOException {
        send(x, status, "application/json; charset=UTF-8", JSON.writeValueAsBytes(value));
    }
    private static void send(HttpExchange x, int status, String type, byte[] body) throws IOException {
        x.getResponseHeaders().set("Content-Type", type);
        x.sendResponseHeaders(status, body.length);
        try (var out = x.getResponseBody()) { out.write(body); }
    }

    private String sessionId(HttpExchange x) {
        String all = x.getRequestHeaders().getFirst("Cookie");
        if (all == null) return "";
        return Arrays.stream(all.split(";")).map(String::trim).filter(v -> v.startsWith(cookie + "="))
                .map(v -> v.substring(cookie.length()+1)).findFirst().orElse("");
    }

    private <T> T body(HttpExchange x, Class<T> type) throws IOException {
        byte[] bytes = x.getRequestBody().readNBytes(8193);
        if (bytes.length > 8192) throw new IllegalArgumentException("Input is too large");
        T value = JSON.readValue(bytes, type);
        if (value == null) throw new IllegalArgumentException("A JSON object is required");
        return value;
    }

    private void handle(HttpExchange x) throws IOException {
        x.getResponseHeaders().set("Cache-Control", "no-store");
        x.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        x.getResponseHeaders().set("Referrer-Policy", "no-referrer");
        x.getResponseHeaders().set("Content-Security-Policy",
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
        try {
            var h = x.getRequestHeaders();
            String host = h.getFirst("Host");
            if (host == null || !hosts.contains(host)) throw new SecurityException("Choose the local loopback address");
            String origin = h.getFirst("Origin");
            if (origin != null && !origin.equals("http://" + host)) throw new SecurityException("Origin mismatch");
            String path = x.getRequestURI().getPath();
            String method = x.getRequestMethod();
            if (method.equals("POST")) {
                if (!"1".equals(h.getFirst("X-OBHL-Demo"))) throw new SecurityException("Demo request header required");
                String contentType = h.getFirst("Content-Type");
                if (contentType == null || !contentType.split(";")[0].trim().equalsIgnoreCase("application/json")) {
                    json(x, 415, Map.of("error", "A JSON request is required")); return;
                }
            } else if (!method.equals("GET")) {
                json(x, 405, Map.of("error","Method unavailable")); return;
            }

            if (path.equals("/api/personas") && method.equals("GET")) {
                json(x, 200, Map.of("personas", personas().stream().map(Person::publicPersona).toList())); return;
            }
            if (path.equals("/api/login") && method.equals("POST")) {
                var person = lookup(body(x, Login.class).persona).orElseThrow(() -> new SecurityException("Unknown demo persona"));
                String id = UUID.randomUUID().toString();
                sessions.remove(sessionId(x));
                sessions.put(id, new Session(person, clock.instant().plus(Duration.ofHours(2))));
                x.getResponseHeaders().add("Set-Cookie",cookie + "=" + id + "; HttpOnly; SameSite=Strict; Path=/api; Max-Age=7200");
                json(x, 200, store.view(person)); return;
            }
            if (path.startsWith("/api/")) {
                var session = sessions.get(sessionId(x));
                if (session == null || !clock.instant().isBefore(session.expires)) {
                    json(x, 401, Map.of("error","Select a demo account")); return;
                }
                if (path.equals("/api/state") && method.equals("GET")) {
                    json(x, 200, store.view(session.person)); return;
                }
                if (path.equals("/api/action") && method.equals("POST")) {
                    json(x, 200, store.apply(session.person, body(x, Command.class))); return;
                }
                if (path.matches("/api/mail/[a-f0-9-]{36}\\.eml") && method.equals("GET")) {
                    var id = UUID.fromString(path.substring("/api/mail/".length(), path.length()-4));
                    var mail = store.mail(session.person, id);
                    if (mail.isEmpty()) { json(x, 404, Map.of("error","Message unavailable")); return; }
                    download(x, mail.get(), session.person); return;
                }
                json(x, 404, Map.of("error","Unknown endpoint")); return;
            }
            if (!method.equals("GET")) { json(x, 405, Map.of("error","Method unavailable")); return; }
            if (path.equals("/")) path = "/index.html";
            if (!path.matches("/[a-zA-Z0-9_./-]+") || path.contains("..") || path.contains("//")) {
                json(x, 404, Map.of("error","File unavailable")); return;
            }
            String ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
            String mime = Map.of("html","text/html; charset=UTF-8","js","text/javascript; charset=UTF-8",
                    "css","text/css; charset=UTF-8","svg","image/svg+xml","png","image/png",
                    "ttf","font/ttf","woff2","font/woff2","jpg","image/jpeg","webp","image/webp").get(ext);
            try (InputStream file = mime == null ? null : LocalServer.class.getResourceAsStream("/web" + path)) {
                if (file == null) { json(x, 404, Map.of("error","File unavailable")); return; }
                send(x, 200, mime, file.readAllBytes());
            }
        } catch (SecurityException e) {
            json(x, 403, Map.of("error",e.getMessage()));
        } catch (IllegalStateException e) {
            json(x, 409, Map.of("error",e.getMessage()));
        } catch (JacksonException | IllegalArgumentException e) {
            json(x, 400, Map.of("error","Invalid request or action inputs"));
        } catch (Exception e) {
            System.err.println("Local request failed: " + e.getClass().getSimpleName());
            json(x, 500, Map.of("error","Coordinator unavailable"));
        } finally {
            x.close();
        }
    }

    private void download(HttpExchange x, Mail mail, Person recipient) throws IOException {
        String route = mail.kind().name().toLowerCase(Locale.ROOT);
        String headers = "From: OBHL Demo <coordinator@obhl.invalid>\r\nTo: " + recipient.id() + "@obhl.invalid\r\n"
                + "Date: " + java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME.format(mail.created().atZone(ZoneOffset.UTC))
                + "\r\nSubject: " + mail.subject() + "\r\nMessage-ID: <" + mail.id() + "@obhl.invalid>\r\n"
                + "MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n";
        String message = mail.body().replace("\n","\r\n") + "\r\n\r\nOpen your demo inbox on this computer:\r\nhttp://127.0.0.1:" + port + "/?inbox=" + route + "\r\n";
        String encoded = Base64.getMimeEncoder().encodeToString(message.getBytes(StandardCharsets.UTF_8));
        x.getResponseHeaders().set("Content-Disposition","attachment; filename=\"obhl-" + route + "-offer.eml\"");
        send(x, 200,"message/rfc822", (headers + encoded + "\r\n").getBytes(StandardCharsets.US_ASCII));
    }
}
