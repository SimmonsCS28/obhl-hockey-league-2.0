package com.obhl.gateway.config;

import com.obhl.gateway.observability.Correlation;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.lang.Nullable;
import org.springframework.web.client.RestTemplate;

@Configuration
public class RestTemplateConfig {

    @Bean
    public RestTemplate restTemplate(RestTemplateBuilder builder, @Nullable Correlation correlation) {
        var apache = HttpClients.custom();
        if (correlation != null) correlation.instrument(apache);
        var factory = new HttpComponentsClientHttpRequestFactory(apache.build());
        return builder.requestFactory(() -> factory).build();
    }

    // Preserve the standalone proxy clients' system-property defaults and PATCH support.
    public static RestTemplate proxyClient(@Nullable Correlation correlation) {
        var apache = HttpClients.custom().useSystemProperties();
        if (correlation != null) correlation.instrument(apache);
        return new RestTemplate(new HttpComponentsClientHttpRequestFactory(apache.build()));
    }
}
