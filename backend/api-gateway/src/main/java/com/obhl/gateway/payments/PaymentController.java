package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.*;
import static com.obhl.gateway.payments.PaymentLedger.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.obhl.gateway.util.JwtUtil;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/payments")
@Profile("payment-demo")
@ConditionalOnProperty(name="obhl.payments.mode", havingValue="mock")
class PaymentController {
    private final JwtUtil tokens;
    private final PaymentLedger ledger;
    private final MockCheckout mock;
    private final CheckoutEvents events;

    PaymentController(JwtUtil tokens, PaymentLedger ledger, MockCheckout mock, CheckoutEvents events) {
        this.tokens=tokens;
        this.ledger=ledger;
        this.mock=mock;
        this.events=events;
    }

    private Member member(Authentication auth, String authorization) {
        try {
            return new Member(tokens.extractAccountId(authorization.substring(7)),auth.getName());
        } catch (RuntimeException ex) {
            throw new ResponseStatusException(UNAUTHORIZED,"Sign in again");
        }
    }

    @GetMapping
    Account account(Authentication auth, @RequestHeader("Authorization") String token) {
        return ledger.account(member(auth,token));
    }

    @PostMapping
    Attempt start(Authentication auth, @RequestHeader("Authorization") String token,
                  @RequestHeader("Idempotency-Key") UUID key, @RequestBody JsonNode body) {
        if (body.size()!=1 || !body.path("offer").isTextual())
            throw new ResponseStatusException(BAD_REQUEST,"Send only an offer code");
        return ledger.start(member(auth,token),key,body.get("offer").textValue());
    }

    @PostMapping("/{id}/simulate/{outcome}")
    Attempt simulate(Authentication auth, @RequestHeader("Authorization") String token,
                     @PathVariable UUID id, @PathVariable String outcome,
                     @RequestParam(defaultValue="false") boolean dropDelivery) throws IOException {
        if (!Set.of("paid","failed","expired").contains(outcome))
            throw new ResponseStatusException(BAD_REQUEST,"Unknown practice result");
        Member member = member(auth,token);
        var session = mock.finish(ledger.owned(member,id).session(),outcome);
        if (!dropDelivery) events.deliverFixture(session);
        return ledger.owned(member,id);
    }

    @PostMapping("/{id}/reconcile")
    Attempt reconcile(Authentication auth, @RequestHeader("Authorization") String token, @PathVariable UUID id) {
        return ledger.reconcile(member(auth,token),id);
    }

    @PostMapping(value="/webhook", consumes="application/json")
    @ResponseStatus(NO_CONTENT)
    void receive(@RequestHeader("Stripe-Signature") String signature, HttpServletRequest request) throws IOException {
        byte[] raw = request.getInputStream().readNBytes(65537);
        if (raw.length>65536) throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"Event too large");
        events.receive(signature,raw);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String,String>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("error",ex.getReason()));
    }
}
