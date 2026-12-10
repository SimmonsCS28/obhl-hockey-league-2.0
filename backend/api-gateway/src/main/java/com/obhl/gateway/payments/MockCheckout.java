package com.obhl.gateway.payments;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

class MockCheckout implements CheckoutProvider {
    private final JdbcTemplate db;

    MockCheckout(JdbcTemplate db) { this.db = db; }

    public Session create(UUID reference, int cents, UUID proof) {
        String id = "cs_test_" + reference;
        db.update("""
                INSERT INTO payment_demo.sessions(id,reference,cents,currency,state)
                VALUES (?,?,?,'usd','pending') ON CONFLICT (reference) DO NOTHING
                """, id, reference, cents);
        return retrieve(id);
    }

    public Session retrieve(String id) {
        return db.query("""
                SELECT id,reference,cents,currency,state FROM payment_demo.sessions WHERE id=?
                """, (r,n) -> new Session(r.getString(1),r.getObject(2, UUID.class),r.getInt(3),
                        r.getString(4),r.getString(5)),id).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,"Unknown session"));
    }

    // Called separately from delivery. A failed or deliberately dropped delivery leaves recoverable state.
    Session finish(String id, String state) {
        int changed = db.update("""
                UPDATE payment_demo.sessions SET state=? WHERE id=? AND state IN ('pending',?)
                """, state,id,state);
        if (changed != 1) throw new ResponseStatusException(HttpStatus.CONFLICT,"Session already closed");
        return retrieve(id);
    }
}
