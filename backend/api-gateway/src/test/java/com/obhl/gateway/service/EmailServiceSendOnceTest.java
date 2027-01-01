package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.obhl.gateway.service.Mail.Outcome;
import com.sun.net.httpserver.HttpServer;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.client.RestTemplate;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** Against a stand-in for Resend on this computer. Nothing leaves it. */
class EmailServiceSendOnceTest {
    private final List<String> keys = new ArrayList<>();
    private final List<String> bodies = new ArrayList<>();
    private final JdbcTemplate db = mock(JdbcTemplate.class);
    private final SesMail ses = mock(SesMail.class);
    private final EmailService email = new EmailService(new RestTemplate(), ses, db);
    private HttpServer resend;
    private int status = 200;
    private String answer = "{}";

    @BeforeEach
    void start() throws Exception {
        resend = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        resend.createContext("/emails", exchange -> {
            keys.add(exchange.getRequestHeaders().getFirst("Idempotency-Key"));
            bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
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
        assertEquals(Outcome.NOT_SENT, send());
        status = 200;
        assertEquals(Outcome.SENT, send());
        assertEquals(List.of("attendance/1/5", "attendance/1/5"), keys);
    }

    @Test
    void anEarlierTryThatDidGoOutCountsAsSent() {
        status = 409;
        answer = "{\"statusCode\":409,\"name\":\"invalid_idempotent_request\"}";
        assertEquals(Outcome.SENT, send(), "Only the wording changed since, so there is no second email to send");
        answer = "{\"statusCode\":409,\"name\":\"concurrent_idempotent_requests\"}";
        assertEquals(Outcome.NOT_SENT, send(), "Still on its way, so ask again later");
    }

    @Test
    void aRefusalOrNoAnswerIsAFailure() {
        for (int refused : new int[] {400, 401, 422, 429}) {
            status = refused;
            assertEquals(Outcome.NOT_SENT, send(), "" + refused);
        }
        resend.stop(0);
        assertEquals(Outcome.NOT_SENT, send());
    }

    @Test
    void withoutAKeyNothingIsReady() {
        assertTrue(email.ready());
        for (String none : new String[] {null, "", " "}) {
            ReflectionTestUtils.setField(email, "resendApiKey", none);
            assertFalse(email.ready());
        }
    }

    @Test
    void aMailProgramCanUnsubscribe() {
        send();
        assertTrue(bodies.get(0).contains("\"List-Unsubscribe\":\"<https://league.test/stop>\""), bodies.get(0));
        assertTrue(bodies.get(0).contains("\"List-Unsubscribe-Post\":\"List-Unsubscribe=One-Click\""), bodies.get(0));
    }

    @Test
    void theSettingSwitchesToSesAndBackAtOnce() {
        ReflectionTestUtils.setField(email, "resendApiKey", "");
        assertFalse(email.ready());
        assertTrue(email.dropsRepeats());
        provider("ses");
        when(ses.send(eq("attendance/1/5"), any())).thenReturn(Outcome.UNSURE);
        assertTrue(email.ready(), "SES needs no key");
        assertFalse(email.dropsRepeats());
        assertEquals(Outcome.UNSURE, send());
        assertTrue(keys.isEmpty());
        ReflectionTestUtils.setField(email, "resendApiKey", "not-a-real-key");
        for (String other : new String[] {"resend", "", "anything"}) {
            provider(other);
            assertEquals(Outcome.SENT, send());
        }
        assertEquals(3, keys.size());
        verify(ses, times(1)).send(any(), any());
    }

    @Test
    void ordinaryMailAndThePaySheetGoThroughSesToo() {
        provider("ses");
        when(ses.send(any(), any())).thenReturn(Outcome.SENT, Outcome.NOT_SENT, Outcome.UNSURE);
        assertTrue(paySheet());
        assertFalse(paySheet());
        assertFalse(paySheet(), "Nobody can say it arrived");
        verify(ses, times(3)).send(eq("to rink@league.test"), argThat(mail ->
                mail.attachments().get(0).filename().equals("pay.xlsx") && mail.replyTo().equals("pat@league.test") && mail.headers().isEmpty()));
        assertTrue(keys.isEmpty());
    }

    private boolean paySheet() {
        return email.sendStaffPayReportEmail("rink@league.test", "Fall", "Pat", "Total", "pay.xlsx", new byte[] {1}, "pat@league.test");
    }

    private void provider(String name) {
        when(db.queryForList(contains("mail_provider"), eq(String.class))).thenReturn(List.of(name));
    }

    private Outcome send() {
        return email.sendOnce("attendance/1/5", "casey@league.test", "Subject", "<p>Hi</p>", null, "https://league.test/stop");
    }
}
