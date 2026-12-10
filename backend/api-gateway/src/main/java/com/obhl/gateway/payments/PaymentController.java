package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.*;
import static com.obhl.gateway.payments.PaymentLedger.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.obhl.gateway.util.JwtUtil;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/payments")
@PaymentEnabled
class PaymentController {
    private final JwtUtil tokens;
    private final PaymentLedger ledger;

    private final CheckoutEvents events;

    PaymentController(JwtUtil tokens, PaymentLedger ledger, CheckoutEvents events) {
        this.tokens=tokens;
        this.ledger=ledger;
        this.events=events;
    }

    Member member(Authentication auth, String authorization) {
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

    @PostMapping("/{id}/checkout")
    ResponseEntity<Map<String,String>> checkout(Authentication auth, @RequestHeader("Authorization") String token,
                                                  @PathVariable UUID id) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(Map.of("url",ledger.checkout(member(auth,token),id)));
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
