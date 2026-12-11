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
@PaymentEnabled
class PaymentDemo {
    @Bean
    @ConditionalOnProperty(name="obhl.payments.mode", havingValue="mock")
    MockCheckout checkoutProvider(JdbcTemplate db) {
        bind(db,"mock");
        return new MockCheckout(db);
    }

    @Bean
    @ConditionalOnProperty(name="obhl.payments.mode", havingValue="stripe-test")
    StripeTestCheckout stripeCheckout(JdbcTemplate db, com.fasterxml.jackson.databind.ObjectMapper json,
                                      @Value("${STRIPE_TEST_SECRET_KEY}") String key) {
        var provider = new StripeTestCheckout(json,key);
        // A different account could reuse an idempotency key. Pin each disposable ledger to one credential.
        String fingerprint;
        try {
            fingerprint = java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256")
                    .digest(key.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
        bind(db,"stripe-test:" + fingerprint);
        return provider;
    }

    private void bind(JdbcTemplate db, String identity) {
        if (!"obhl_payments_demo".equals(db.queryForObject("select current_database()",String.class)))
            throw new IllegalStateException("Payment rehearsal requires the isolated demo database");
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM pg_index
                  WHERE indexrelid=to_regclass('payment_demo.one_active_registration')
                    AND indrelid='payment_demo.attempts'::regclass AND indisunique AND indisvalid)
                """,Boolean.class)))
            throw new IllegalStateException("Stop checkout and apply payment migration 003 before starting");
        db.update("INSERT INTO payment_demo.provider(singleton,identity) VALUES (true,?) ON CONFLICT DO NOTHING",identity);
        if (!identity.equals(db.queryForObject("SELECT identity FROM payment_demo.provider",String.class)))
            throw new IllegalStateException("Use a separate practice volume for each payment provider and key");
    }

    @Bean
    StripeSignature demoSignature(@Value("${PAYMENTS_SIGNING_SECRET}") String key,
                                  @Value("${obhl.payments.mode}") String mode) {
        return new StripeSignature(key, Clock.systemUTC(),mode.equals("stripe-test"));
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
