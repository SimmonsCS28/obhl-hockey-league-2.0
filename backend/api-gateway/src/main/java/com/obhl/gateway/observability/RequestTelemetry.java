package com.obhl.gateway.observability;

import java.io.IOException;
import java.time.Duration;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.context.annotation.Profile;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Component
@Profile("observability")
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class RequestTelemetry extends OncePerRequestFilter {
    static final String KEY = "obhl_request_id";
    static final String HEADER = "X-Request-ID";
    private static final Logger LOG = LoggerFactory.getLogger("obhl.telemetry");
    private static final Set<String> AREAS = Set.of("auth", "games", "teams", "players", "stats",
            "seasons", "tournaments", "announcements", "telemetry", "health");
    private static final Set<String> GAME_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");
    private static final String GAME_FAILURES = "obhl.game.operation.failures";
    private final MeterRegistry meters;
    private final AtomicBoolean warned = new AtomicBoolean();

    RequestTelemetry(MeterRegistry meters) {
        this.meters = meters;
        // Give a quiet rink a zero baseline before the first failure. Retry registration on an observed failure.
        try {
            meters.counter(GAME_FAILURES);
        } catch (RuntimeException unavailable) {
            warnOnce();
        }
    }

    private void warnOnce() {
        if (warned.compareAndSet(false, true)) LOG.warn("gateway_measurement_failed");
    }

    private static String area(String uri) {
        if (!uri.startsWith("/api/v1/")) return "other";
        String first = uri.substring(8).split("/", 2)[0];
        return AREAS.contains(first) ? first : "other";
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String previous = MDC.get(KEY);
        String id = UUID.randomUUID().toString();
        String area = area(request.getRequestURI());
        long start = System.nanoTime();
        boolean completed = false;
        MDC.put(KEY, id);
        try {
            response.setHeader(HEADER, id);
            chain.doFilter(request, response);
            completed = true;
        } finally {
            try {
                int status = completed ? response.getStatus() : 500;
                long nanos = System.nanoTime() - start;
                String family = status >= 100 && status < 600 ? status / 100 + "xx" : "other";
                boolean failedGameOperation = "games".equals(area) && GAME_METHODS.contains(request.getMethod())
                        && "5xx".equals(family);
                if (failedGameOperation) {
                    meters.counter(GAME_FAILURES).increment();
                }
                meters.counter("obhl.requests", "area", area, "family", family).increment();
                Timer.builder("obhl.duration").tag("area", area)
                        .serviceLevelObjectives(Duration.ofMillis(50), Duration.ofMillis(250),
                                Duration.ofSeconds(1), Duration.ofSeconds(3), Duration.ofSeconds(10))
                        .register(meters).record(nanos, TimeUnit.NANOSECONDS);
                // Interaction counts are aggregates only. Do not produce a per-click event log.
                if (!"telemetry".equals(area)) {
                    LOG.atInfo().addKeyValue("area", area).addKeyValue("status", status)
                            .addKeyValue("duration_ms", nanos / 1_000_000).log(failedGameOperation ? "game_operation_failed" : "gateway_request");
                }
            } catch (RuntimeException unavailable) {
                // Preserve the application response or original exception. Never log arbitrary
                // exception text or create a second log storm while instrumentation is broken.
                warnOnce();
            } finally {
                if (previous == null) MDC.remove(KEY);
                else MDC.put(KEY, previous);
            }
        }
    }
}
