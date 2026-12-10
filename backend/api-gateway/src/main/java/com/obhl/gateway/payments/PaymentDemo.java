package com.obhl.gateway.payments;

import java.time.Clock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import org.springframework.core.annotation.Order;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

@Configuration
@Profile("payment-demo")
@ConditionalOnProperty(name="obhl.payments.mode", havingValue="mock")
class PaymentDemo {
    @Bean
    MockCheckout checkoutProvider(JdbcTemplate db) {
        if (!"obhl_payments_demo".equals(db.queryForObject("select current_database()", String.class))) {
            throw new IllegalStateException("Payment rehearsal requires the isolated demo database");
        }
        return new MockCheckout(db);
    }

    @Bean
    StripeSignature demoSignature(@Value("${PAYMENTS_SIGNING_SECRET}") String key) {
        return new StripeSignature(key, Clock.systemUTC());
    }

    // The normal gateway chain still authenticates every member operation.
    // Only this exact callback authenticates by raw-body signature instead of a member JWT.
    @Bean
    @Order(1)
    SecurityFilterChain demoWebhook(HttpSecurity http) throws Exception {
        return http.securityMatcher(PathPatternRequestMatcher.withDefaults().matcher(
                        org.springframework.http.HttpMethod.POST, "/api/v1/payments/webhook"))
                .csrf(csrf -> csrf.disable())
                .sessionManagement(sm -> sm.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth.anyRequest().permitAll()).build();
    }
}
