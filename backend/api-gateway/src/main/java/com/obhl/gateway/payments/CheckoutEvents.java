package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.BAD_REQUEST;

import com.fasterxml.jackson.databind.*;
import java.io.IOException;
import java.util.*;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
@PaymentEnabled
class CheckoutEvents {
    private final StripeSignature signatures;
    private final ObjectMapper mapper;
    private final PaymentLedger ledger;

    private final CheckoutProvider provider;

    CheckoutEvents(StripeSignature signatures, ObjectMapper mapper, PaymentLedger ledger, CheckoutProvider provider) {
        this.provider=provider;
        this.signatures=signatures;
        this.mapper=mapper;
        this.ledger=ledger;
    }

    void deliverFixture(CheckoutProvider.Session session) throws IOException {
        String type = switch (session.state()) {
            case "paid" -> "checkout.session.completed";
            case "failed" -> "checkout.session.async_payment_failed";
            case "expired" -> "checkout.session.expired";
            default -> throw invalid();
        };
        var object = Map.of("id",session.id(),"object","checkout.session","mode","payment",
                "client_reference_id",session.reference(),"amount_total",session.cents(),
                "currency",session.currency(),"payment_status",session.state().equals("paid")?"paid":"unpaid");
        byte[] body = mapper.writeValueAsBytes(Map.of("id","evt_" + UUID.randomUUID(),"livemode",false,
                "type",type,"data",Map.of("object",object)));
        receive(signatures.sign(body),body);
    }

    void receive(String signature, byte[] raw) {
        if (!signatures.valid(signature,raw)) throw invalid();
        try {
            JsonNode event = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(raw);
            JsonNode obj = event.path("data").path("object");
            if (provider.mode().equals("stripe-test") &&
                    (!obj.path("livemode").isBoolean() || obj.path("livemode").booleanValue()
                    || !StripeTestCheckout.testId(obj.path("id").asText())
                    || !StripeTestCheckout.VERSION.equals(event.path("api_version").asText())
                    || event.hasNonNull("account")
                    || !Set.of("checkout.session.completed","checkout.session.expired")
                        .contains(event.path("type").asText()))) throw invalid();
            String eventId = event.path("id").asText();
            String status = obj.path("payment_status").asText();
            String state = switch (event.path("type").asText()) {
                case "checkout.session.async_payment_succeeded" -> {
                    if (!status.equals("paid")) throw invalid();
                    yield "paid";
                }
                case "checkout.session.completed" ->
                        switch (status) {
                            case "paid" -> "paid";
                            case "unpaid" -> "pending";
                            default -> throw invalid();
                        };
                case "checkout.session.async_payment_failed" -> "failed";
                case "checkout.session.expired" -> "expired";
                default -> throw invalid();
            };
            if (!eventId.matches("evt_[A-Za-z0-9_-]{1,100}") || !event.path("livemode").isBoolean()
                    || event.path("livemode").booleanValue() || !"checkout.session".equals(obj.path("object").asText())
                    || !"payment".equals(obj.path("mode").asText()) || !obj.path("amount_total").isIntegralNumber()
                    || !obj.path("amount_total").canConvertToInt() || (!state.equals("paid") && !status.equals("unpaid")))
                throw invalid();
            var session = new CheckoutProvider.Session(obj.path("id").asText(),
                    UUID.fromString(obj.path("client_reference_id").asText()),obj.path("amount_total").intValue(),
                    obj.path("currency").asText(),state,null,
                    provider.mode().equals("stripe-test")
                            ? UUID.fromString(obj.path("metadata").path("obhl_reservation").asText()) : null);
            ledger.apply(eventId,HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256").digest(raw)),session);
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        } catch (IOException | IllegalArgumentException e) {
            throw invalid();
        }
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(BAD_REQUEST,"Invalid test event");
    }
}
