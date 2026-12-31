package com.obhl.league.observability;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.context.annotation.Profile;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

// Mirrored across the three independent Docker build contexts. CI checks parity.
@Component
@Profile("observability")
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
class ServiceCorrelation extends OncePerRequestFilter {
    private static final Logger LOG = LoggerFactory.getLogger("obhl.telemetry");
    private static final String KEY = "obhl_request_id";
    private static final Pattern UUID_V4 = Pattern.compile(
            "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var values = request.getHeaders("X-Request-ID");
        String incoming = values.hasMoreElements() ? values.nextElement() : "";
        String id = !values.hasMoreElements() && UUID_V4.matcher(incoming).matches()
                ? incoming : UUID.randomUUID().toString();
        String previous = MDC.get(KEY);
        long start = System.nanoTime();
        boolean completed = false;
        MDC.put(KEY, id);
        try {
            chain.doFilter(request, response);
            completed = true;
        } finally {
            try {
                LOG.atInfo().addKeyValue("status", completed ? response.getStatus() : 500)
                        .addKeyValue("duration_ms", (System.nanoTime() - start) / 1_000_000)
                        .log("service_request");
            } finally {
                if (previous == null) MDC.remove(KEY);
                else MDC.put(KEY, previous);
            }
        }
    }
}
