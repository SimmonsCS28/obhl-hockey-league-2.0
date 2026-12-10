package com.obhl.gateway.payments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.jdbc.core.JdbcTemplate;

class PaymentDemoTest {
    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withUserConfiguration(PaymentDemo.class,PaymentController.class,PaymentLedger.class,CheckoutEvents.class);

    @Test void routesAndPublicWebhookAreAbsentByDefaultOrWithoutBothSwitches() {
        for (String[] settings : new String[][] {
                {}, {"obhl.payments.mode=mock"}, {"spring.profiles.active=payment-demo"},
                {"spring.profiles.active=payment-demo","obhl.payments.mode=live"}}) {
            context.withPropertyValues(settings).run(app -> {
                assertThat(app).hasNotFailed().doesNotHaveBean(PaymentController.class)
                        .doesNotHaveBean("demoWebhook").doesNotHaveBean(CheckoutProvider.class);
            });
        }
    }

    @Test void providerRejectsOtherDatabases() {
        var db = mock(JdbcTemplate.class);
        when(db.queryForObject("select current_database()",String.class)).thenReturn("other");
        assertThrows(IllegalStateException.class,() -> new PaymentDemo().checkoutProvider(db));
    }
}
