package com.obhl.gateway.payments;

import java.util.UUID;

/** A provider session is separate from the league's durable payment and registration decision. */
interface CheckoutProvider {
    record Session(String id, UUID reference, int cents, String currency, String state, String url, UUID proof) {
        Session(String id, UUID reference, int cents, String currency, String state) {
            this(id,reference,cents,currency,state,null,null);
        }
        boolean matches(Session other) {
            return id.equals(other.id) && reference.equals(other.reference) && cents==other.cents
                    && currency.equals(other.currency) && state.equals(other.state) && java.util.Objects.equals(proof,other.proof);
        }
    }
    default String mode() { return "mock"; }
    Session create(UUID reference, int cents, UUID proof);
    Session retrieve(String sessionId);
}
