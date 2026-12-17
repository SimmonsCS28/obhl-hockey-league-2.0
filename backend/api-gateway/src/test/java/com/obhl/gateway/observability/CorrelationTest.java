package com.obhl.gateway.observability;

import static org.junit.jupiter.api.Assertions.*;

import com.obhl.gateway.config.RestTemplateConfig;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import org.apache.hc.core5.http.HttpHost;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.StreamingHttpOutputMessage;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestTemplate;

class CorrelationTest {
    private RestTemplate sharedClient(URI service) {
        return new RestTemplateConfig().restTemplate(new RestTemplateBuilder(),
                new Correlation(service, service, service));
    }

    @Test
    void redirectCannotForwardTheInternalIdToAnotherOrigin() throws Exception {
        var source = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var target = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var received = new AtomicReference<String>();
        var initial = new AtomicReference<String>();
        target.createContext("/", exchange -> {
            try (exchange) {
                received.set(exchange.getRequestHeaders().getFirst(RequestTelemetry.HEADER));
                exchange.sendResponseHeaders(204, -1);
            }
        });
        source.createContext("/", exchange -> {
            try (exchange) {
                initial.set(exchange.getRequestHeaders().getFirst(RequestTelemetry.HEADER));
                exchange.getResponseHeaders().set("Location", "http://127.0.0.1:" + target.getAddress().getPort() + "/");
                exchange.sendResponseHeaders(302, -1);
            }
        });
        source.start();
        target.start();
        URI service = URI.create("http://127.0.0.1:" + source.getAddress().getPort());
        String id = UUID.randomUUID().toString();
        try (var ignored = MDC.putCloseable(RequestTelemetry.KEY, id)) {
            var direct = RestTemplateConfig.proxyClient(new Correlation(service, service, service));
            for (RestTemplate client : List.of(sharedClient(service), direct)) {
                initial.set(null);
                assertEquals(204, client.getForEntity(service.resolve("/"), Void.class).getStatusCode().value());
                assertEquals(id, initial.get());
                assertNull(received.get(), "An external redirect received the internal request ID");
            }
            // Preserve Apache's refusal to follow a cross-origin redirect with sensitive headers.
            var headers = new HttpHeaders();
            headers.set(HttpHeaders.AUTHORIZATION, "synthetic");
            assertEquals(302, direct.exchange(service.resolve("/"), HttpMethod.GET,
                    new HttpEntity<Void>(headers), Void.class).getStatusCode().value());

            // No profile means unchanged redirect handling, even if an unrelated MDC entry exists.
            for (RestTemplate client : List.of(new RestTemplateConfig().restTemplate(new RestTemplateBuilder(), null),
                    RestTemplateConfig.proxyClient(null))) {
                assertEquals(204, client.getForEntity(service.resolve("/"), Void.class).getStatusCode().value());
                assertNull(initial.get());
                assertNull(received.get());
            }
        } finally {
            source.stop(0);
            target.stop(0);
        }
    }

    @Test
    void sharedApacheClientKeepsMultipartStreamingAndForwardsOneId() throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        var received = new AtomicReference<List<String>>();
        server.createContext("/import", exchange -> {
            try (exchange) {
                received.set(exchange.getRequestHeaders().get(RequestTelemetry.HEADER));
                String form = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(form.contains("synthetic-sheet") ? 204 : 400, -1);
            }
        });
        server.start();
        try {
            URI service = URI.create("http://127.0.0.1:" + server.getAddress().getPort());
            var client = sharedClient(service);
            // Check the actual outgoing request before Spring serializes the multipart body.
            // An interceptor would replace this with a buffering request even for a tiny file.
            client.getClientHttpRequestInitializers().add(request ->
                    assertInstanceOf(StreamingHttpOutputMessage.class, request));
            var form = new LinkedMultiValueMap<String, Object>();
            form.add("file", new ByteArrayResource("synthetic-sheet".getBytes(StandardCharsets.UTF_8)) {
                @Override public String getFilename() { return "demo.xlsx"; }
            });
            var headers = new HttpHeaders();
            headers.setContentType(MediaType.MULTIPART_FORM_DATA);
            headers.add(RequestTelemetry.HEADER, "untrusted");
            String id = UUID.randomUUID().toString();
            try (var ignored = MDC.putCloseable(RequestTelemetry.KEY, id)) {
                client.postForEntity(service.resolve("/import"), new HttpEntity<>(form, headers), Void.class);
            }
            assertEquals(List.of(id), received.get());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void onlyConfiguredOriginsMatchIncludingImplicitDefaultPorts() {
        var hooks = new Correlation(URI.create("http://league:8001"), URI.create("https://game"),
                URI.create("http://stats"));
        assertTrue(hooks.internal(new HttpHost("http", "LEAGUE", 8001)));
        assertTrue(hooks.internal(new HttpHost("https", "game", 443)));
        assertTrue(hooks.internal(new HttpHost("http", "stats", 80)));
        assertFalse(hooks.internal(new HttpHost("https", "league", 8001)));
        assertFalse(hooks.internal(new HttpHost("http", "league", 8002)));
        assertFalse(hooks.internal(new HttpHost("http", "league.example.test", 8001)));
        assertFalse(hooks.internal(new HttpHost("https", "mail.example.test", 443)));
    }
}
