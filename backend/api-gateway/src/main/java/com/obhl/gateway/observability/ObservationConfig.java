package com.obhl.gateway.observability;

import feign.RequestInterceptor;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@Profile("observability")
class ObservationConfig {
    // Never permit the scrape path on the public listener, even with a spoofed Host.
    @Bean
    @Order(1)
    SecurityFilterChain scrapeChain(HttpSecurity http,
            @Value("${management.server.port}") int port,
            @Value("${server.port}") int publicPort) throws Exception {
        if (port <= 0 || port == publicPort) {
            throw new IllegalArgumentException("Metrics require a dedicated fixed management port");
        }
        return http.securityMatcher(request -> request.getLocalPort() == port)
                .authorizeHttpRequests(auth -> auth.requestMatchers(request ->
                        "GET".equals(request.getMethod()) && "/actuator/prometheus".equals(request.getRequestURI()))
                        .permitAll().anyRequest().denyAll()).build();
    }

    @Bean
    RequestInterceptor correlateFeign() {
        return template -> {
            String id = MDC.get(RequestTelemetry.KEY);
            if (id != null) {
                template.removeHeader(RequestTelemetry.HEADER);
                template.header(RequestTelemetry.HEADER, id);
            }
        };
    }
}
