package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@Profile("payment-demo")
@ConditionalOnProperty(name="obhl.payments.mode", havingValue="mock")
class PaymentLedger {
    record Member(long id, String name) {}
    record Offer(String code, String label, String kind, String league, String season, int cents) {}
    record Attempt(UUID id, String offer, String label, int cents, String currency, String session,
                   String state, String registration, Instant createdAt) {}
    record Account(List<Offer> offers, List<Attempt> attempts) {}

    private final JdbcTemplate db;
    private final CheckoutProvider provider;

    PaymentLedger(JdbcTemplate db, CheckoutProvider provider) {
        this.db = db;
        this.provider = provider;
    }

    private void authorize(Member member, boolean lock) {
        // A renamed login must not let an old token access a subsequent owner of the same username.
        var users = db.queryForList("SELECT id FROM users WHERE id=? AND username=? AND is_active" +
                (lock ? " FOR UPDATE" : ""),Long.class,member.id(),member.name());
        if (users.isEmpty()) throw new ResponseStatusException(FORBIDDEN,"Sign in again");
    }

    private static Attempt read(ResultSet r, int row) throws SQLException {
        return new Attempt(r.getObject("id",UUID.class),r.getString("offer"),r.getString("label"),
                r.getInt("cents"),r.getString("currency"),r.getString("session_id"),r.getString("state"),
                r.getString("registration"),r.getTimestamp("created_at").toInstant());
    }

    private List<Offer> offers(Member member, String selected) {
        // On checkout, lock the selected price, session and eligibility through the snapshot.
        String sql = """
                SELECT o.code,o.label,o.kind,l.code,c.name,o.cents
                FROM payment_demo.offers o JOIN seasons s ON s.id=o.season_id
                JOIN calendar_sessions c ON c.id=s.session_id
                JOIN league_definitions l ON l.id=s.league_definition_id
                JOIN payment_demo.eligibility e ON e.season_id=s.id
                WHERE e.user_id=? AND o.available AND s.type='LEAGUE' AND s.status IN ('upcoming','active')
                """ + (selected == null ? "ORDER BY o.kind DESC,o.code" : "AND o.code=? FOR SHARE");
        Object[] params = selected == null ? new Object[]{member.id()} : new Object[]{member.id(),selected};
        return db.query(sql, (r,n) -> new Offer(r.getString(1),r.getString(2),r.getString(3),
                        r.getString(4),r.getString(5),r.getInt(6)),params);
    }

    Account account(Member member) {
        authorize(member,false);
        return new Account(offers(member,null),db.query("""
                SELECT * FROM payment_demo.attempts WHERE user_id=? ORDER BY created_at DESC
                """,PaymentLedger::read,member.id()));
    }

    Attempt owned(Member member, UUID id) {
        authorize(member,false);
        return db.query("SELECT * FROM payment_demo.attempts WHERE id=? AND user_id=?",
                PaymentLedger::read,id,member.id()).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"Payment not found"));
    }

    @Transactional
    public Attempt start(Member member, UUID key, String code) {
        authorize(member,true); // Serialize concurrent requests from multiple tabs for the same member.
        var prior = db.query("SELECT * FROM payment_demo.attempts WHERE user_id=? AND request_key=?",
                PaymentLedger::read,member.id(),key);
        if (!prior.isEmpty()) {
            if (!prior.getFirst().offer().equals(code))
                throw new ResponseStatusException(CONFLICT,"This request key belongs to another fee");
            return prior.getFirst();
        }
        if (!db.queryForList("""
                SELECT id FROM payment_demo.attempts WHERE user_id=? AND offer=? AND state IN ('pending','paid')
                """,member.id(),code).isEmpty())
            throw new ResponseStatusException(CONFLICT,"Already started or paid. Check your history.");
        Offer offer = offers(member,code).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(BAD_REQUEST,"This fee is unavailable"));
        UUID id = UUID.randomUUID();
        var session = provider.create(id,offer.cents());
        String label = offer.label() + " · " + offer.league() + " League · " + offer.season();
        db.update("""
                INSERT INTO payment_demo.attempts
                (id,user_id,offer,season_id,label,cents,currency,request_key,session_id,state,registration)
                SELECT ?,?,code,season_id,?,cents,'usd',?,?,'pending',
                       CASE WHEN kind='registration' THEN 'awaiting_payment' END
                FROM payment_demo.offers WHERE code=?
                """,id,member.id(),label,key,session.id(),code);
        return owned(member,id);
    }

    @Transactional
    public Attempt reconcile(Member member, UUID id) {
        var attempt = owned(member,id);
        var session = provider.retrieve(attempt.session());
        return apply("sync:" + session.id() + ":" + session.state(),session.toString(),session);
    }

    @Transactional
    public Attempt apply(String eventId, String fingerprint, CheckoutProvider.Session event) {
        Attempt attempt = db.query("SELECT * FROM payment_demo.attempts WHERE id=? FOR UPDATE",
                PaymentLedger::read,event.reference()).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(BAD_REQUEST,"Unknown reference"));
        // Record even unpaid events. An identical redelivery stays harmless after the provider
        // advances. A different payload under the same ID cannot mutate this or another attempt.
        int inserted = db.update("""
                INSERT INTO payment_demo.receipts(event_id,fingerprint,attempt_id,state) VALUES (?,?,?,?)
                ON CONFLICT (event_id) DO NOTHING
                """,eventId,fingerprint,attempt.id(),event.state());
        if (inserted == 0) {
            if (db.queryForList("""
                    SELECT 1 FROM payment_demo.receipts WHERE event_id=? AND fingerprint=? AND attempt_id=? AND state=?
                    """,eventId,fingerprint,attempt.id(),event.state()).isEmpty())
                throw new ResponseStatusException(CONFLICT,"Event ID already used");
            return attempt;
        }
        // A mismatch rolls the receipt back with the transaction, so a valid retry can succeed.
        if (!attempt.session().equals(event.id()) || attempt.cents()!=event.cents()
                || !attempt.currency().equals(event.currency()) || !provider.retrieve(event.id()).equals(event))
            throw new ResponseStatusException(CONFLICT,"Provider records disagree. Check status again.");
        if (event.state().equals("pending")) return attempt;
        if (attempt.state().equals(event.state())) return attempt;
        if (!attempt.state().equals("pending")) throw new ResponseStatusException(CONFLICT,"Already closed");
        String registration = attempt.registration()==null ? null :
                ("paid".equals(event.state()) ? "confirmed" : "cancelled");
        return db.query("""
                UPDATE payment_demo.attempts SET state=?,registration=? WHERE id=? RETURNING *
                """,PaymentLedger::read,event.state(),registration,attempt.id()).getFirst();
    }
}
