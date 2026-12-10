package com.obhl.gateway.config;

import com.obhl.gateway.observability.Correlation;
import org.springframework.beans.factory.ObjectProvider;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

@Configuration
public class RestTemplateConfig {

    @Bean
    public RestTemplate restTemplate(RestTemplateBuilder builder,
            ObjectProvider<Correlation> correlation) {
        // Use Apache HttpClient5 to support PATCH method
        CloseableHttpClient httpClient = HttpClients.createDefault();
        HttpComponentsClientHttpRequestFactory requestFactory = new HttpComponentsClientHttpRequestFactory(httpClient);

        RestTemplate client = builder
                .requestFactory(() -> requestFactory)
                .build();
        correlation.ifAvailable(hooks -> hooks.instrument(client));
        return client;
    }
}
