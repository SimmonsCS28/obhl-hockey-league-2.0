package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Against a stand-in for Resend on this computer. Nothing leaves it. */
class EmailServiceSendOnceTest {
    private final List<String> keys = new ArrayList<>();
    private final EmailService email = new EmailService(new RestTemplate());
    private HttpServer resend;
    private int status = 200;
    private String answer = "{}";

    @BeforeEach
    void start() throws Exception {
        resend = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        resend.createContext("/emails", exchange -> {
            keys.add(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
            exchange.getRequestBody().readAllBytes();
            byte[] body = answer.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        resend.start();
        ReflectionTestUtils.setField(email, "resendApiKey", "not-a-real-key");
        ReflectionTestUtils.setField(email, "resendApiUrl", "http://127.0.0.1:" + resend.getAddress().getPort() + "/emails");
    }

    @AfterEach
    void stop() {
        resend.stop(0);
    }

    @Test
    void everyTryCarriesTheSameKey() {
        status = 500;
        assertFalse(send());
        status = 200;
        assertTrue(send());
        assertEquals(List.of("attendance/1/5", "attendance/1/5"), keys);
    }

    @Test
    void anEarlierTryThatDidGoOutCountsAsSent() {
        status = 409;
        answer = "{\"statusCode\":409,\"name\":\"invalid_idempotent_request\"}";
        assertTrue(send(), "Only the wording changed since, so there is no second email to send");
        answer = "{\"statusCode\":409,\"name\":\"concurrent_idempotent_requests\"}";
        assertFalse(send(), "Still on its way, so ask again later");
    }

    @Test
    void aRefusalOrNoAnswerIsAFailure() {
        for (int refused : new int[] {400, 401, 422, 429}) {
            status = refused;
            assertFalse(send(), "" + refused);
        }
        resend.stop(0);
        assertFalse(send());
    }

    @Test
    void withoutAKeyNothingIsReady() {
        assertTrue(email.ready());
        for (String none : new String[] {null, "", " "}) {
            ReflectionTestUtils.setField(email, "resendApiKey", none);
            assertFalse(email.ready());
        }
    }

    private boolean send() {
        return email.sendOnce("attendance/1/5", "casey@league.test", "Subject", "<p>Hi</p>", null);
    }
}
