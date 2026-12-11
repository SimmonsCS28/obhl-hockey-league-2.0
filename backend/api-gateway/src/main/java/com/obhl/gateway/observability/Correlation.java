package com.obhl.gateway.observability;

import java.net.URI;
import java.util.List;

import org.apache.hc.client5.http.impl.ChainElement;
import org.apache.hc.client5.http.impl.classic.HttpClientBuilder;
import org.apache.hc.core5.http.HttpHost;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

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

    private static int port(String scheme, int port) {
        if (port >= 0) return port;
        return "https".equalsIgnoreCase(scheme) ? 443 : 80;
    }

    boolean internal(HttpHost target) {
        return origins.stream().anyMatch(origin -> origin.getScheme().equalsIgnoreCase(target.getSchemeName())
                && target.getHostName().equalsIgnoreCase(origin.getHost())
                && port(origin.getScheme(), origin.getPort()) == port(target.getSchemeName(), target.getPort()));
    }

    public void instrument(HttpClientBuilder client) {
        // Spring RestTemplate interceptors buffer multipart bodies. This Apache hook runs
        // inside redirect handling, with the actual destination and the upload stream intact.
        client.addExecInterceptorBefore(ChainElement.PROTOCOL.name(), "obhl-correlation", (request, scope, next) -> {
            request.removeHeaders(RequestTelemetry.HEADER);
            String id = MDC.get(RequestTelemetry.KEY);
            if (id == null || !internal(scope.route.getTargetHost())) return next.proceed(request, scope);
            request.setHeader(RequestTelemetry.HEADER, id);
            long start = System.nanoTime();
            int status = 0;
            try {
                var response = next.proceed(request, scope);
                status = response.getCode();
                return response;
            } finally {
                LOG.atInfo().addKeyValue("status", status)
                        .addKeyValue("duration_ms", (System.nanoTime() - start) / 1_000_000)
                        .log("internal_request");
            }
        });
    }
}
