package com.obhl.gateway.payments;

import java.util.UUID;

/** A provider session is separate from the league's durable payment and registration decision. */
interface CheckoutProvider {
    record Session(String id, UUID reference, int cents, String currency, String state) {}
    Session create(UUID reference, int cents);
    Session retrieve(String sessionId);
}
