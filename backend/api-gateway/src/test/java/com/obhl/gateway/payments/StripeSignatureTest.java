package com.obhl.gateway.payments;

import static org.junit.jupiter.api.Assertions.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import org.junit.jupiter.api.Test;

class StripeSignatureTest {
    private static final String KEY = "ab".repeat(32);
    private static final byte[] BODY = "{ \"test\": 1 }".getBytes(StandardCharsets.UTF_8);

    private StripeSignature at(long seconds) {
        return new StripeSignature(KEY, Clock.fixed(Instant.ofEpochSecond(seconds),ZoneOffset.UTC));
    }

    @Test void rawBodyAndRotation() {
        String header = at(1000).sign(BODY);
        assertTrue(at(1300).valid(header + ",v1=deadbeef",BODY));
        assertTrue(at(1000).valid("v1=" + "00".repeat(32) + "," + header,BODY));
        assertFalse(at(1000).valid(header,"{}".getBytes(StandardCharsets.UTF_8)));
        assertFalse(at(1000).valid(header + ",t=1000",BODY));
        assertFalse(at(1301).valid(header,BODY));
        assertFalse(at(699).valid(header,BODY));
        assertFalse(at(1000).valid(null,BODY));
        assertFalse(at(1000).valid("t=bad,v1=foo",BODY));
    }

    @Test void rejectsNonFixtureSecrets() {
        assertThrows(IllegalArgumentException.class,() -> new StripeSignature("sk_live_fake",Clock.systemUTC()));
    }
}
