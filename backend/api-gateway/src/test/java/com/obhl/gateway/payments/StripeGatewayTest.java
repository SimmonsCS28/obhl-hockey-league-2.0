package com.obhl.gateway.payments;

import static com.obhl.gateway.payments.StripeTestCheckoutTest.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.*;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.time.Clock;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.context.bean.override.convention.TestBean;

/** Opt-in, disposable PostgreSQL only. The test bean replaces the entire network provider
 * with the same HTTP adapter aimed at an ephemeral loopback server, never a Stripe account. */
@EnabledIfEnvironmentVariable(named="OBHL_OFFLINE_STRIPE_TEST",matches="true")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.DEFINED_PORT,properties={
        "server.address=127.0.0.1","server.port=18301","spring.profiles.active=payment-demo",
        "spring.datasource.url=jdbc:postgresql://127.0.0.1:18342/obhl_payments_demo",
        "spring.datasource.username=practice","spring.datasource.password=${PAYMENTS_DB_PASSWORD}",
        "spring.jpa.show-sql=false","obhl.payments.mode=stripe-test",
        "jwt.secret=${JWT_SECRET}",
        "internal.service.key=${INTERNAL_SERVICE_KEY}","resend.api.key=",
        "league.service.url=http://127.0.0.1:18349","game.service.url=http://127.0.0.1:18349",
        "stats.service.url=http://127.0.0.1:18349"})
class StripeGatewayTest {
    private static final Map<String,ObjectNode> sessions = new ConcurrentHashMap<>();
    private static final Map<String,String> forms = new ConcurrentHashMap<>();
    private static final AtomicBoolean loseResponse = new AtomicBoolean(true);
    private static HttpServer server;
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    private static final String BASE = "http://127.0.0.1:18301/api/v1/";
    @Autowired JdbcTemplate db;

    @TestBean(name="stripeCheckout",methodName="offline",enforceOverride=true)
    StripeTestCheckout provider;

    static StripeTestCheckout offline() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/v1/checkout/sessions",StripeGatewayTest::stripe);
        server.start();
        return new StripeTestCheckout(JSON,KEY,server.getAddress().getPort());
    }

    @AfterAll static void stop() { if (server!=null) server.stop(0); }

    private static void stripe(HttpExchange x) throws IOException {
        int status = 200;
        ObjectNode response;
        try {
            assertEquals("Bearer " + KEY,x.getRequestHeaders().getFirst("Authorization"));
            assertEquals(StripeTestCheckout.VERSION,x.getRequestHeaders().getFirst("Stripe-Version"));
            if ("POST".equals(x.getRequestMethod())) {
                String raw = new String(x.getRequestBody().readAllBytes(),UTF_8);
                Map<String,String> form = new HashMap<>();
                for (String pair : raw.split("&")) {
                    String[] f = pair.split("=",2);
                    form.put(URLDecoder.decode(f[0],UTF_8),URLDecoder.decode(f[1],UTF_8));
                }
                UUID ref = UUID.fromString(form.get("client_reference_id"));
                String key = x.getRequestHeaders().getFirst("Idempotency-Key");
                assertEquals("obhl-checkout-" + ref,key);
                assertEquals("payment",form.get("mode"));
                assertEquals("false",form.get("adaptive_pricing[enabled]"));
                assertEquals("card",form.get("payment_method_types[0]"));
                assertEquals("usd",form.get("line_items[0][price_data][currency]"));
                assertEquals("1",form.get("line_items[0][quantity]"));
                for (String result : List.of("success","cancel"))
                    assertEquals("http://127.0.0.1:18373/account/payments?return=" + result + "&attempt=" + ref,
                            form.get(result + "_url"));
                String old = forms.putIfAbsent(key,raw);
                if (old!=null) assertEquals(old,raw);
                String id = "cs_test_" + ref.toString().replace("-","");
                int cents = Integer.parseInt(form.get("line_items[0][price_data][unit_amount]"));
                response = sessions.computeIfAbsent(id,ignored -> open(id,ref,cents));
                response.put("success_url",form.get("success_url")).put("cancel_url",form.get("cancel_url"));
                response.putObject("metadata").put("obhl_reservation",form.get("metadata[obhl_reservation]"));
                if (loseResponse.getAndSet(false)) status = 503;
            } else {
                assertEquals("GET",x.getRequestMethod());
                response = Objects.requireNonNull(sessions.get(x.getRequestURI().getPath().substring("/v1/checkout/sessions/".length())));
            }
        } catch (AssertionError | RuntimeException e) {
            response=JSON.createObjectNode();
            status=400;
        }
        byte[] bytes = JSON.writeValueAsBytes(response);
        x.sendResponseHeaders(status,bytes.length);
        x.getResponseBody().write(bytes);
        x.close();
    }

    private JsonNode call(String path, String token, String body, String key, int status) throws Exception {
        var b = HttpRequest.newBuilder(URI.create(BASE+path)).header("Content-Type","application/json");
        if (token!=null) b.header("Authorization","Bearer "+token);
        if (key!=null) b.header("Idempotency-Key",key);
        if (body!=null) b.POST(HttpRequest.BodyPublishers.ofString(body));
        if (path.endsWith("/webhook")) b.header("Stripe-Signature",
                new StripeSignature(System.getenv("PAYMENTS_SIGNING_SECRET"),Clock.systemUTC(),true).sign(body.getBytes(UTF_8)));
        var response=HTTP.send(b.build(),HttpResponse.BodyHandlers.ofString());
        assertEquals(status,response.statusCode(),path);
        return status==200 ? JSON.readTree(response.body()) : null;
    }

    private String login(String name) throws Exception {
        return call("auth/login",null,JSON.writeValueAsString(Map.of("usernameOrEmail",name,
                "password",System.getenv("PAYMENTS_DEMO_PASSWORD"))),null,200).get("token").asText();
    }

    @Test
    @EnabledIfEnvironmentVariable(named="OBHL_STRIPE_WALKTHROUGH",matches="interactive|verify|record")
    void walkthrough() throws Exception {
        loseResponse.set(false);
        try (var checkout = new WalkthroughFixture(sessions)) {
            var browser = new ProcessBuilder("node","../../scripts/payments/walkthrough.cjs").inheritIO();
            browser.environment().put("OBHL_LOCAL_CHECKOUT",checkout.origin());
            assertEquals(0,browser.start().waitFor());
        }
    }

    @Test void reserveRetryRedirectVerifyReconcileAndBoundRecovery() throws Exception {
        // Exercise the runtime database/provider binding independently of the overridden transport.
        var config = new PaymentDemo();
        // An existing 002-only volume must fail closed. The transaction restores the
        // index without changing or deleting rows in this disposable test database.
        new TransactionTemplate(new DataSourceTransactionManager(Objects.requireNonNull(db.getDataSource())))
                .executeWithoutResult(tx -> {
                    db.execute("DROP INDEX payment_demo.one_active_registration");
                    assertThrows(IllegalStateException.class,() -> config.stripeCheckout(db,JSON,KEY));
                    tx.setRollbackOnly();
                });
        config.stripeCheckout(db,JSON,KEY);
        assertThrows(IllegalStateException.class,() -> config.checkoutProvider(db));
        assertThrows(IllegalStateException.class,() -> config.stripeCheckout(db,JSON,KEY+"other"));
        String user=login("skater"), other=login("teammate"), key=UUID.randomUUID().toString();
        String winter="{\"offer\":\"winter\"}";
        call("payments",null,winter,key,401);
        call("payments",user,winter,key,502); // fixture committed, response lost
        var account=call("payments",user,null,null,200);
        assertEquals("stripe-test",account.get("provider").asText());
        var reserved=account.get("attempts").get(0);
        assertTrue(reserved.get("session").isNull());
        String missing="payments/"+reserved.get("id").asText();
        db.update("UPDATE payment_demo.offers SET available=false WHERE code='winter'");
        try {
            call("payments",user,winter,key,403);
            call(missing+"/checkout",user,"{}",null,403);
            call(missing+"/reconcile",user,"{}",null,403);
            assertTrue(call("payments",user,null,null,200).get("attempts").get(0).get("session").isNull());
        } finally {
            db.update("UPDATE payment_demo.offers SET available=true WHERE code='winter'");
        }
        var bound=call("payments",user,winter,key,200);
        assertEquals(reserved.get("id"),bound.get("id"));
        assertEquals(1,sessions.size());
        String path="payments/"+bound.get("id").asText();
        String id=bound.get("session").asText();
        var remote=sessions.get(id);
        assertEquals(22500,remote.get("amount_total").asInt());
        call(path+"/simulate/paid",user,"{}",null,404);
        call(path+"/checkout",other,"{}",null,404);
        long season = db.queryForObject("SELECT season_id FROM payment_demo.offers WHERE code='winter'",Long.class);
        String original = db.queryForObject("SELECT status FROM seasons WHERE id=?",String.class,season);
        db.update("UPDATE seasons SET status='completed' WHERE id=?",season);
        try {
            call(path+"/checkout",user,"{}",null,403);
            assertEquals("pending",call(path+"/reconcile",user,"{}",null,200).get("state").asText());
        } finally {
            db.update("UPDATE seasons SET status=? WHERE id=?",original,season);
        }
        assertEquals(remote.get("url"),call(path+"/checkout",user,"{}",null,200).get("url"));
        if ("true".equals(System.getenv("OBHL_CAPTURE_STRIPE_FIXTURE"))) {
            int exit = new ProcessBuilder("node","../../scripts/payments/stripe-browser.cjs")
                    .inheritIO().start().waitFor();
            assertEquals(0,exit);
        }
        var event=JSON.createObjectNode().put("id","evt_local").put("type","checkout.session.completed")
                .put("api_version",StripeTestCheckout.VERSION).put("livemode",false);
        var object=remote.deepCopy().put("status","complete").put("payment_status","paid").putNull("url");
        event.putObject("data").set("object",object);
        call("payments/webhook",null,event.toString(),null,409); // remote still unpaid
        remote.put("status","complete").put("payment_status","paid").putNull("url");
        object.put("livemode",true);
        call("payments/webhook",null,event.toString(),null,400);
        object.put("livemode",false);
        // Revocation blocks further handoffs but must never hide an already paid provider result.
        long skater = db.queryForObject("SELECT id FROM users WHERE username='skater'",Long.class);
        assertEquals(1,db.update("DELETE FROM payment_demo.eligibility WHERE user_id=? AND season_id=?",skater,season));
        try {
            call(path+"/checkout",user,"{}",null,403);
            call("payments/webhook",null,event.toString(),null,204);
            call("payments/webhook",null,event.toString(),null,204);
            assertEquals("confirmed",call(path+"/reconcile",user,"{}",null,200).get("registration").asText());
        } finally {
            db.update("INSERT INTO payment_demo.eligibility(user_id,season_id) VALUES (?,?)",skater,season);
        }
        assertEquals("confirmed",call(path+"/reconcile",user,"{}",null,200).get("registration").asText());
        call(path+"/checkout",user,"{}",null,409);
        var fee=call("payments",user,"{\"offer\":\"ice\"}",UUID.randomUUID().toString(),200);
        sessions.get(fee.get("session").asText()).put("status","complete").put("payment_status","paid").putNull("url");
        assertEquals("paid",call("payments/"+fee.get("id").asText()+"/reconcile",user,"{}",null,200).get("state").asText());
        loseResponse.set(true);
        String lost=UUID.randomUUID().toString();
        call("payments",other,winter,lost,502);
        db.update("UPDATE payment_demo.attempts SET created_at=now()-interval '24 hours' WHERE request_key=?",UUID.fromString(lost));
        call("payments",other,winter,lost,409);
        // The provider's signed expiry can recover an unbound reservation even after retries close.
        var orphan = call("payments",other,null,null,200).get("attempts").get(0);
        var expired = sessions.get("cs_test_" + orphan.get("id").asText().replace("-",""));
        expired.put("status","expired").putNull("url");
        event.put("id","evt_expired").put("type","checkout.session.expired");
        event.putObject("data").set("object",expired);
        String proof = expired.path("metadata").path("obhl_reservation").asText();
        expired.putObject("metadata").put("obhl_reservation",UUID.randomUUID().toString());
        call("payments/webhook",null,event.toString(),null,409);
        expired.putObject("metadata").put("obhl_reservation",proof);
        call("payments/webhook",null,event.toString(),null,204);
        assertEquals("cancelled",call("payments",other,winter,lost,200).get("registration").asText());
        call("payments",other,winter,UUID.randomUUID().toString(),200);
    }
}
