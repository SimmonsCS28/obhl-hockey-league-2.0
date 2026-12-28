package com.obhl.gateway.util;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

class ClientAddressTest {
    private static final String NGINX = "172.18.0.1";

    @Test
    void behindNginxOnlyTheAddressItAddedCounts() {
        assertEquals("203.0.113.9", from(NGINX, "203.0.113.9"));
        assertEquals("203.0.113.9", from(NGINX, "198.51.100.1, 10.0.0.1, 203.0.113.9"));
        assertEquals("203.0.113.9", from(NGINX, "198.51.100.1", "203.0.113.9"));
        assertEquals("203.0.113.9", from("127.0.0.1", "203.0.113.9"));
        assertEquals("2001:db8::7", from(NGINX, "2001:db8::7"));
    }

    @Test
    void someoneWhoGoesStraightToTheGatewayCannotClaimAnotherAddress() {
        assertEquals("203.0.113.9", from("203.0.113.9", "198.51.100.1"));
        assertEquals("203.0.113.9", from("203.0.113.9"));
    }

    @Test
    void anUnknownAddressIsNotMadeUp() {
        assertNull(from(NGINX));
        assertNull(from(NGINX, "203.0.113.9, "));
    }

    private static String from(String direct, String... forwarded) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(direct);
        for (String value : forwarded) request.addHeader("X-Forwarded-For", value);
        return ClientAddress.of(request);
    }
}
