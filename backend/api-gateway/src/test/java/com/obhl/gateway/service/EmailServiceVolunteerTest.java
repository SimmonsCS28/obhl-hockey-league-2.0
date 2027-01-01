package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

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
class EmailServiceVolunteerTest {
    private final List<String> bodies = new ArrayList<>();
    private final EmailService email = new EmailService(new RestTemplate(), mock(SesMail.class), mock(JdbcTemplate.class));
    private HttpServer resend;
    private int status = 200;

    @BeforeEach
    void start() throws Exception {
        resend = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        resend.createContext("/emails", exchange -> {
            bodies.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            exchange.sendResponseHeaders(status, 2);
            exchange.getResponseBody().write("{}".getBytes(StandardCharsets.UTF_8));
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

    private boolean send(String name) {
        return email.sendVolunteerApprovedEmail("tobias@example.test", name, "scorekeeper", "D",
                "http://obhl.test/dashboard", "casey@example.test");
    }

    @Test
    void saysTheJobTheLeagueAndWhoToAnswer() {
        assertTrue(send("Tobias"));
        String body = bodies.get(0);
        for (String part : List.of("Hi Tobias,", "scorekeeper", "D League", "http://obhl.test/dashboard", "casey@example.test"))
            assertTrue(body.contains(part), part);
    }

    @Test
    void aNameCannotAddItsOwnHtml() {
        send("<a href=x>Tobias</a>");
        assertFalse(bodies.get(0).contains("<a href=x>"));
    }

    @Test
    void saysWhenItDidNotGoOut() {
        status = 500;
        assertFalse(send("Tobias"));
    }
}
