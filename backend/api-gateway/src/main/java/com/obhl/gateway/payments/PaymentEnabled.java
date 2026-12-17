package com.obhl.gateway.payments;

import java.lang.annotation.*;
import java.util.Set;
import org.springframework.context.annotation.*;
import org.springframework.core.type.AnnotatedTypeMetadata;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Profile("payment-demo")
@Conditional(PaymentEnabled.Mode.class)
@interface PaymentEnabled {
    class Mode implements Condition {
        public boolean matches(ConditionContext context, AnnotatedTypeMetadata metadata) {
            return Set.of("mock","stripe-test").contains(
                    context.getEnvironment().getProperty("obhl.payments.mode",""));
        }
    }
}
