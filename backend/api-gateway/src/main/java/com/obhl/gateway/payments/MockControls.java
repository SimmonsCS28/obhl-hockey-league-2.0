package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.*;
import static com.obhl.gateway.payments.PaymentLedger.*;
import java.io.IOException;
import java.util.Set;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/payments")
@PaymentEnabled
@ConditionalOnProperty(name="obhl.payments.mode", havingValue="mock")
class MockControls {
    private final PaymentController payments;
    private final PaymentLedger ledger;
    private final MockCheckout mock;
    private final CheckoutEvents events;

    MockControls(PaymentController payments, PaymentLedger ledger, MockCheckout mock, CheckoutEvents events) {
        this.payments=payments;
        this.ledger=ledger;
        this.mock=mock;
        this.events=events;
    }

    @PostMapping("/{id}/simulate/{outcome}")
    Attempt simulate(Authentication auth, @RequestHeader("Authorization") String token,
                     @PathVariable UUID id, @PathVariable String outcome,
                     @RequestParam(defaultValue="false") boolean dropDelivery) throws IOException {
        if (!Set.of("paid","failed","expired").contains(outcome))
            throw new ResponseStatusException(BAD_REQUEST,"Unknown practice result");
        Member member = payments.member(auth,token);
        var session = mock.finish(ledger.owned(member,id).session(),outcome);
        if (!dropDelivery) events.deliverFixture(session);
        return ledger.owned(member,id);
    }
}
