package com.obhl.gateway.payments;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.time.Clock;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class StripeTestCheckoutTest {
    static final String KEY = "sk_test_offlineFixtureOnly1234";
    static final String SECRET = "whsec_offlineFixtureOnly1234";
    static final ObjectMapper JSON = new ObjectMapper();

    static ObjectNode open(String id, UUID reference, int cents) {
        return JSON.createObjectNode().put("id",id).put("object","checkout.session").put("mode","payment")
                .put("livemode",false).put("client_reference_id",reference.toString()).put("amount_total",cents)
                .put("currency","usd").put("status","open").put("payment_status","unpaid")
                .put("url","https://checkout.stripe.com/c/pay/" + id + "#offline");
    }

    @Test void refusesLiveOrMissingKeysAndWrongSigningSecretsBeforeNetworkAccess() {
        for (String key : new String[]{"","sk_live_offlineFixtureOnly1234","rk_live_offlineFixtureOnly1234",
                "pk_test_offlineFixtureOnly1234",KEY+"\n"})
            assertThrows(IllegalArgumentException.class,() -> new StripeTestCheckout(JSON,key));
        assertThrows(IllegalArgumentException.class,() -> new StripeTestCheckout(JSON,KEY+"extra",1234));
        assertThrows(IllegalArgumentException.class,() -> new StripeSignature(KEY,Clock.systemUTC(),true));
        assertThrows(IllegalArgumentException.class,() -> new StripeSignature(SECRET,Clock.systemUTC(),false));
    }

    @Test void rejectsUnsafeProviderResponsesAndNeverFollowsRedirects() throws Exception {
        String id = "cs_test_abcdefgh";
        UUID reference = UUID.randomUUID();
        var obj = open(id,reference,1800);
        obj.putObject("metadata").put("obhl_reservation",UUID.randomUUID().toString());
        var hits = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/",x -> {
            hits.incrementAndGet();
            byte[] bytes = obj.toString().getBytes(UTF_8);
            x.getResponseHeaders().add("Location","/unexpected");
            x.sendResponseHeaders(obj.has("redirect") ? 302 : 200,bytes.length);
            x.getResponseBody().write(bytes);
            x.close();
        });
        server.start();
        try {
            var provider = new StripeTestCheckout(JSON,KEY,server.getAddress().getPort());
            assertEquals("pending",provider.retrieve(id).state());
            assertThrows(ResponseStatusException.class,() -> provider.retrieve("cs_live_abcdefgh"));
            obj.put("livemode",true);
            assertThrows(ResponseStatusException.class,() -> provider.retrieve(id));
            obj.put("livemode",false).put("id","cs_live_abcdefgh");
            assertThrows(ResponseStatusException.class,() -> provider.retrieve(id));
            obj.put("id",id);
            for (String url : new String[]{"http://checkout.stripe.com/c/pay/" + id,
                    "https://checkout.stripe.com.attacker.invalid/c/pay/" + id,
                    "https://checkout.stripe.com@attacker.invalid/c/pay/" + id,
                    "https://checkout.stripe.com/c/pay/cs_live_abcdefgh",
                    "https://checkout.stripe.com/c/pay/cs_test_anotherId"}) {
                obj.put("url",url);
                assertThrows(ResponseStatusException.class,() -> provider.retrieve(id));
            }
            int before = hits.get();
            obj.put("redirect",true);
            assertThrows(ResponseStatusException.class,() -> provider.retrieve(id));
            assertEquals(before+1,hits.get());
        } finally {
            server.stop(0);
        }
    }
}
