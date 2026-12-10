package com.obhl.gateway.observability;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.net.URI;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestTemplate;
import feign.RequestTemplate;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;

class TelemetryTest {
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private static final String ENDPOINT = "/api/v1/telemetry/interaction";

    @Test
    void publicIdIsReplacedAndExceptionHasBoundedTagsAndNoContextLeak() {
        var filter = new RequestTelemetry(meters);
        var request = new MockHttpServletRequest("GET", "/api/v1/players/member@example.test");
        var response = new MockHttpServletResponse();
        String forged = UUID.randomUUID().toString();
        request.addHeader("X-Request-ID", forged);
        assertThrows(IOException.class, () -> filter.doFilter(request, response, (req, res) -> {
            String actual = response.getHeader("X-Request-ID");
            assertEquals(4, UUID.fromString(actual).version());
            assertNotEquals(forged, actual);
            assertEquals(actual, MDC.get(RequestTelemetry.KEY));
            throw new IOException("synthetic");
        }));
        assertNull(MDC.get(RequestTelemetry.KEY));
        assertEquals(1, meters.get("obhl.requests").tags("area", "players", "family", "5xx").counter().count());
        assertEquals(1, meters.get("obhl.duration").tag("area", "players").timer().count());
        assertFalse(meters.getMeters().stream().anyMatch(m -> m.getId().toString().contains("@")));
    }

    @Test
    void gameOperationFailuresStartAtZeroAndNeverTagTheGameOrMember() throws Exception {
        var filter = new RequestTelemetry(meters);
        var failures = meters.get("obhl.game.operation.failures").counter();
        assertEquals(0, failures.count());
        assertTrue(failures.getId().getTags().isEmpty());
        String game = "/api/v1/games/42/events";
        for (String method : java.util.List.of("POST", "PUT", "PATCH", "DELETE")) {
            filter.doFilter(new MockHttpServletRequest(method, game), new MockHttpServletResponse(),
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(503));
        }
        assertEquals(4, failures.count());
        filter.doFilter(new MockHttpServletRequest("GET", game), new MockHttpServletResponse(),
                (req, res) -> ((MockHttpServletResponse) res).setStatus(500));
        filter.doFilter(new MockHttpServletRequest("POST", "/api/v1/teams"), new MockHttpServletResponse(),
                (req, res) -> ((MockHttpServletResponse) res).setStatus(500));
        for (int code : new int[]{200, 403, 429}) {
            filter.doFilter(new MockHttpServletRequest("POST", game), new MockHttpServletResponse(),
                    (req, res) -> ((MockHttpServletResponse) res).setStatus(code));
        }
        assertEquals(4, failures.count());
        assertThrows(IOException.class, () -> filter.doFilter(new MockHttpServletRequest("PUT", game),
                new MockHttpServletResponse(), (req, res) -> { throw new IOException("synthetic"); }));
        assertEquals(5, failures.count());
    }

    @Test
    void failedMeterCannotChangeAnApplicationResponse() throws Exception {
        var broken = org.mockito.Mockito.mock(io.micrometer.core.instrument.MeterRegistry.class);
        var response = new MockHttpServletResponse();
        new RequestTelemetry(broken).doFilter(new MockHttpServletRequest("GET", "/"), response,
                (req, res) -> response.setStatus(202));
        assertEquals(202, response.getStatus());
        assertNull(MDC.get(RequestTelemetry.KEY));
    }

    @Test
    void structuredCompletionOmitsSecretsAndRawRequestFields() throws Exception {
        var logger = (ch.qos.logback.classic.Logger) org.slf4j.LoggerFactory.getLogger("obhl.telemetry");
        var events = new ch.qos.logback.core.read.ListAppender<ch.qos.logback.classic.spi.ILoggingEvent>();
        events.start();
        logger.addAppender(events);
        try {
            var request = new MockHttpServletRequest("POST", "/api/v1/auth/private-canary");
            request.setQueryString("token=private-canary");
            request.setContent("private-canary".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            request.addHeader("Authorization", "Bearer private-canary");
            new RequestTelemetry(meters).doFilter(request, new MockHttpServletResponse(), (req, res) -> {});
            var event = events.list.getFirst();
            assertEquals("gateway_request", event.getFormattedMessage());
            assertFalse(event.getKeyValuePairs().toString().contains("private-canary"));
            new RequestTelemetry(meters).doFilter(new MockHttpServletRequest("POST", "/api/v1/games/private-canary"),
                    new MockHttpServletResponse(), (req, res) -> ((MockHttpServletResponse) res).setStatus(503));
            var failure = events.list.getLast();
            assertEquals("game_operation_failed", failure.getFormattedMessage());
            assertNotNull(failure.getMDCPropertyMap().get(RequestTelemetry.KEY));
            assertFalse(failure.getKeyValuePairs().toString().contains("private-canary"));
            assertEquals(java.util.List.of("area", "status", "duration_ms"),
                    event.getKeyValuePairs().stream().map(pair -> pair.key).toList());
        } finally {
            logger.detachAppender(events);
            events.stop();
        }
    }

    @Test
    void forwardsToInternalClientsOnlyAndReplacesSpoofedFeignHeader() {
        URI service = URI.create("http://league:8001");
        var client = new RestTemplate();
        new Correlation(service, service, service).instrument(client);
        var server = MockRestServiceServer.bindTo(client).build();
        String id = UUID.randomUUID().toString();
        try (var ignored = MDC.putCloseable(RequestTelemetry.KEY, id)) {
            server.expect(requestTo("http://league:8001/path")).andExpect(header("X-Request-ID", id)).andRespond(withSuccess());
            server.expect(requestTo("https://mail.example.test/send")).andExpect(headerDoesNotExist("X-Request-ID")).andRespond(withSuccess());
            client.getForObject("http://league:8001/path", String.class);
            client.getForObject("https://mail.example.test/send", String.class);
            server.verify();
            var template = new RequestTemplate().header("X-Request-ID", "forged");
            new ObservationConfig().correlateFeign().apply(template);
            assertEquals(java.util.List.of(id), java.util.List.copyOf(template.headers().get("X-Request-ID")));
        }
    }

    @Test
    void countsOnlyExactActionsAndHonorsPrivacySignals() throws Exception {
        var mvc = MockMvcBuilders.standaloneSetup(new Interactions(meters)).build();
        mvc.perform(post(ENDPOINT).contentType("text/plain").content("choose_league")).andExpect(status().isNoContent());
        for (String signal : new String[]{"DNT", "Sec-GPC"}) {
            mvc.perform(post(ENDPOINT).header(signal, "1").contentType("text/plain").content("choose_league"))
                    .andExpect(status().isNoContent());
        }
        mvc.perform(post(ENDPOINT).contentType("text/plain").content("member@example.test")).andExpect(status().isBadRequest());
        mvc.perform(post(ENDPOINT + "?id=1").contentType("text/plain").content("choose_league")).andExpect(status().isBadRequest());
        mvc.perform(post(ENDPOINT).contentType("text/plain").content("a".repeat(33))).andExpect(status().isPayloadTooLarge());
        mvc.perform(post(ENDPOINT).contentType("application/json").content("{}")).andExpect(status().isUnsupportedMediaType());
        assertEquals(1, meters.get("obhl.interactions").tag("action", "choose_league").counter().count());
        assertEquals(3, meters.getMeters().size());
    }

    @Test
    void intakeBudgetIsGlobalAndResets() {
        var actions = new Interactions(meters);
        for (int i = 0; i < 600; i++) assertTrue(actions.admit(1));
        assertFalse(actions.admit(1));
        assertTrue(actions.admit(2));
    }
}
