package com.obhl.gateway.observability;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.HttpServletRequest;

@RestController
@Profile("observability")
@ConditionalOnProperty(name = "obhl.interactions.enabled", havingValue = "true")
class Interactions {
    private static final Set<String> ACTIONS = Set.of("choose_league", "view_schedule", "view_standings");
    private static final int MAX_BYTES = 32;
    private final MeterRegistry meters;
    private long minute = -1;
    private int requests;

    Interactions(MeterRegistry meters) {
        this.meters = meters;
        ACTIONS.forEach(action -> meters.counter("obhl.interactions", "action", action));
    }

    // Per-process budget. No IP map, cookies, individual histories, or unbounded keys.
    synchronized boolean admit(long currentMinute) {
        if (minute != currentMinute) {
            minute = currentMinute;
            requests = 0;
        }
        if (requests >= 600) return false;
        requests++;
        return true;
    }

    @PostMapping(value = "/api/v1/telemetry/interaction", consumes = MediaType.TEXT_PLAIN_VALUE)
    ResponseEntity<Void> count(HttpServletRequest request) throws IOException {
        if (!admit(TimeUnit.NANOSECONDS.toMinutes(System.nanoTime()))) {
            meters.counter("obhl.interaction.limited").increment();
            return ResponseEntity.status(429).build();
        }
        if (request.getQueryString() != null) return ResponseEntity.badRequest().build();
        byte[] bytes = request.getInputStream().readNBytes(MAX_BYTES + 1);
        if (bytes.length > MAX_BYTES) return ResponseEntity.status(413).build();
        String action = new String(bytes, StandardCharsets.US_ASCII);
        if (!ACTIONS.contains(action)) return ResponseEntity.badRequest().build();
        if (!"1".equals(request.getHeader("DNT")) && !"1".equals(request.getHeader("Sec-GPC"))) {
            meters.counter("obhl.interactions", "action", action).increment();
        }
        return ResponseEntity.noContent().build();
    }
}
