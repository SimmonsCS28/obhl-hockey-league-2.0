package com.obhl.gateway.payments;

import static com.obhl.gateway.payments.StripeTestCheckoutTest.*;
import static java.nio.charset.StandardCharsets.UTF_8;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.*;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.text.NumberFormat;
import java.time.Clock;
import java.util.*;

/** Test sources only. A separate loopback page acts on the very same sessions that
 * the adapter creates and retrieves. It cannot update the application's ledger. */
final class WalkthroughFixture implements AutoCloseable {
    private final HttpServer server;
    private final String prefix = "/" + UUID.randomUUID() + "/";
    private final Map<String,ObjectNode> sessions;
    private final String template;
    private final HttpClient http = HttpClient.newHttpClient();

    WalkthroughFixture(Map<String,ObjectNode> sessions) throws IOException {
        this.sessions=sessions;
        try (var in = Objects.requireNonNull(getClass().getResourceAsStream("/offline-checkout.html"))) {
            template = new String(in.readAllBytes(),UTF_8);
        }
        server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext(prefix,this::handle);
        server.start();
    }

    String origin() { return "http://127.0.0.1:" + server.getAddress().getPort() + prefix; }
    public void close() { server.stop(0); }

    private void handle(HttpExchange x) throws IOException {
        try (x) {
            x.getResponseHeaders().set("Cache-Control","no-store");
            x.getResponseHeaders().set("Referrer-Policy","same-origin");
            x.getResponseHeaders().set("X-Frame-Options","DENY");
            x.getResponseHeaders().set("Content-Security-Policy",
                    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http://127.0.0.1:18373; frame-ancestors 'none'");
            String id=x.getRequestURI().getPath().substring(prefix.length());
            ObjectNode session=sessions.get(id);
            if (session==null) { x.sendResponseHeaders(404,-1); return; }
            String action=x.getRequestURI().getQuery();
            if ("POST".equals(x.getRequestMethod()) && "notify".equals(action)) {
                deliver(x,session);
                return;
            }
            if (!"open".equals(session.path("status").asText())) { x.sendResponseHeaders(409,-1); return; }
            if ("POST".equals(x.getRequestMethod())) {
                String expected="http://127.0.0.1:" + server.getAddress().getPort();
                if (!expected.equals(x.getRequestHeaders().getFirst("Origin"))) {
                    x.sendResponseHeaders(403,-1);
                    return;
                }
                if (Set.of("pay","cancel","expire").contains(action)) {
                    boolean paid="pay".equals(action);
                    if (!"cancel".equals(action)) {
                        ObjectNode next=session.deepCopy().putNull("url")
                                .put("status",paid ? "complete" : "expired")
                                .put("payment_status",paid ? "paid" : "unpaid");
                        sessions.put(id,next);
                    }
                    // Use the adapter's original, already asserted success/cancel URL.
                    x.getResponseHeaders().set("Location",session.get(paid ? "success_url" : "cancel_url").asText());
                    x.sendResponseHeaders(303,-1);
                    return;
                }
                if (!"decline".equals(action)) { x.sendResponseHeaders(400,-1); return; }
            } else if (!"GET".equals(x.getRequestMethod())) {
                x.sendResponseHeaders(405,-1);
                return;
            }
            String ref=UUID.fromString(session.get("client_reference_id").asText()).toString().substring(0,8);
            String amount=NumberFormat.getCurrencyInstance(Locale.US).format(session.get("amount_total").asInt()/100.0);
            String decline="decline".equals(action)
                    ? "<p class=decline role=alert>Simulated decline. No payment was recorded. Retry or return to OBHL.</p>" : "";
            byte[] html=template.replace("{{amount}}",amount).replace("{{reference}}",ref)
                    .replace("{{decline}}",decline).getBytes(UTF_8);
            x.getResponseHeaders().set("Content-Type","text/html; charset=UTF-8");
            x.sendResponseHeaders(200,html.length);
            x.getResponseBody().write(html);
        }
    }

    private void deliver(HttpExchange x, ObjectNode session) throws IOException {
        if (!"walkthrough".equals(x.getRequestHeaders().getFirst("X-Local-Driver"))) {
            x.sendResponseHeaders(403,-1);
            return;
        }
        String state=session.path("status").asText();
        if ("open".equals(state)) { x.sendResponseHeaders(409,-1); return; }
        var event=JSON.createObjectNode().put("id","evt_" + session.get("client_reference_id").asText())
                .put("api_version",StripeTestCheckout.VERSION).put("livemode",false)
                .put("type","checkout.session." + ("complete".equals(state) ? "completed" : "expired"));
        event.putObject("data").set("object",session);
        byte[] raw=JSON.writeValueAsBytes(event);
        String sig=new StripeSignature(System.getenv("PAYMENTS_SIGNING_SECRET"),Clock.systemUTC(),true).sign(raw);
        try {
            int status=http.send(HttpRequest.newBuilder(
                        URI.create("http://127.0.0.1:18301/api/v1/payments/webhook"))
                    .header("Stripe-Signature",sig).header("Content-Type","application/json")
                    .POST(HttpRequest.BodyPublishers.ofByteArray(raw)).build(),
                    HttpResponse.BodyHandlers.discarding()).statusCode();
            x.sendResponseHeaders(status,-1);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            x.sendResponseHeaders(503,-1);
        }
    }
}
