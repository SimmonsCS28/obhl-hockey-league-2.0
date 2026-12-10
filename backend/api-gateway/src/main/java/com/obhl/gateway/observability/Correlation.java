package com.obhl.gateway.observability;

import java.net.URI;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.web.client.RestTemplate;

@Component
@Profile("observability")
public final class Correlation {
    private static final Logger LOG = LoggerFactory.getLogger("obhl.telemetry");

    private final List<URI> origins;

    Correlation(@Value("${league.service.url}") URI league,
                @Value("${game.service.url}") URI games,
                @Value("${stats.service.url}") URI stats) {
        origins = List.of(league, games, stats);
    }

    // The shared client also sends mail. Only attach IDs to configured league services.
    private boolean internal(URI uri) {
        return origins.stream().anyMatch(origin -> origin.getScheme().equalsIgnoreCase(uri.getScheme())
                && origin.getAuthority().equalsIgnoreCase(uri.getAuthority()));
    }

    public void instrument(RestTemplate client) {
        client.getInterceptors().add((request, body, next) -> {
            String id = MDC.get(RequestTelemetry.KEY);
            if (id == null || !internal(request.getURI())) return next.execute(request, body);
            request.getHeaders().set(RequestTelemetry.HEADER, id);
            long start = System.nanoTime();
            int status = 0;
            try {
                var response = next.execute(request, body);
                status = response.getStatusCode().value();
                return response;
            } finally {
                LOG.atInfo().addKeyValue("status", status)
                        .addKeyValue("duration_ms", (System.nanoTime() - start) / 1_000_000)
                        .log("internal_request");
            }
        });
    }
}
