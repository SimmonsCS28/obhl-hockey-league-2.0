package com.obhl.gateway.payments;

import static org.springframework.http.HttpStatus.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
@PaymentEnabled
class PaymentLedger {
    record Member(long id, String name) {}
    record Offer(String code, String label, String kind, String league, String season, int cents) {}
    record Attempt(UUID id, String offer, String label, int cents, String currency, String session,
                   String state, String registration, Instant createdAt) {}
    record Account(String provider, List<Offer> offers, List<Attempt> attempts) {}

    private final JdbcTemplate db;
    private final CheckoutProvider provider;

    private final TransactionTemplate tx;

    PaymentLedger(JdbcTemplate db, CheckoutProvider provider, TransactionTemplate tx) {
        this.tx = tx;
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
        // Keep the original attempt visible in history, but never advertise a replacement
        // registration or a repurposed code as a fresh purchase for this member.
        String listing = """
                AND NOT EXISTS (
                    SELECT 1 FROM payment_demo.attempts a
                    WHERE a.user_id=e.user_id AND a.state IN ('pending','paid') AND (
                        (a.offer=o.code AND (a.season_id<>o.season_id
                            OR (a.registration IS NOT NULL)<>(o.kind='registration')))
                        OR (o.kind='registration' AND a.registration IS NOT NULL
                            AND a.season_id=o.season_id AND a.offer<>o.code)
                    )
                )
                ORDER BY o.kind DESC,o.code
                """;
        String sql = """
                SELECT o.code,o.label,o.kind,l.code,c.name,o.cents
                FROM payment_demo.offers o JOIN seasons s ON s.id=o.season_id
                JOIN calendar_sessions c ON c.id=s.session_id
                JOIN league_definitions l ON l.id=s.league_definition_id
                JOIN payment_demo.eligibility e ON e.season_id=s.id
                WHERE e.user_id=? AND o.available AND s.type='LEAGUE' AND s.status IN ('upcoming','active')
                """ + (selected == null ? listing : "AND o.code=? FOR SHARE");
        Object[] params = selected == null ? new Object[]{member.id()} : new Object[]{member.id(),selected};
        return db.query(sql, (r,n) -> new Offer(r.getString(1),r.getString(2),r.getString(3),
                        r.getString(4),r.getString(5),r.getInt(6)),params);
    }

    Account account(Member member) {
        authorize(member,false);
        return new Account(provider.mode(),offers(member,null),db.query("""
                SELECT * FROM payment_demo.attempts WHERE user_id=? ORDER BY created_at DESC
                """,PaymentLedger::read,member.id()));
    }

    Attempt owned(Member member, UUID id) {
        return owned(member,id,false);
    }

    private Attempt owned(Member member, UUID id, boolean lock) {
        authorize(member,false);
        return db.query("SELECT * FROM payment_demo.attempts WHERE id=? AND user_id=?" + (lock ? " FOR UPDATE" : ""),
                PaymentLedger::read,id,member.id()).stream().findFirst()
                .orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"Payment not found"));
    }

    Attempt start(Member member, UUID key, String code) {
        Attempt reserved = tx.execute(status -> reserve(member,key,code));
        if (reserved.session()!=null && "pending".equals(reserved.state())) requirePayable(member,reserved.id());
        return ensureSession(member,reserved);
    }

    // Recheck the original season and kind, even when a retry reuses an existing offer code.
    // Preserve the reserved price. Never hold these locks across a hosted provider call.
    private void requirePayable(Member member, UUID id) {
        boolean allowed = !db.queryForList("""
                SELECT a.id FROM payment_demo.attempts a
                JOIN users u ON u.id=a.user_id
                JOIN payment_demo.offers o ON o.code=a.offer AND o.season_id=a.season_id
                JOIN seasons s ON s.id=a.season_id
                JOIN payment_demo.eligibility e ON e.user_id=a.user_id AND e.season_id=a.season_id
                WHERE a.id=? AND u.id=? AND u.username=? AND u.is_active AND o.available
                  AND s.type='LEAGUE' AND s.status IN ('upcoming','active')
                  AND (o.kind='registration')=(a.registration IS NOT NULL)
                FOR SHARE
                """,id,member.id(),member.name()).isEmpty();
        if (!allowed) throw new ResponseStatusException(FORBIDDEN,
                "This checkout is no longer available. Check any existing payment or contact the reviewer.");
    }

    private Attempt reserve(Member member, UUID key, String code) {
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
        if ("registration".equals(offer.kind()) && !db.queryForList("""
                SELECT a.id FROM payment_demo.attempts a
                JOIN payment_demo.offers o ON o.season_id=a.season_id
                WHERE a.user_id=? AND o.code=? AND a.registration IS NOT NULL
                  AND a.state IN ('pending','paid')
                """,member.id(),code).isEmpty())
            throw new ResponseStatusException(CONFLICT,"Already registered or awaiting payment this season. Check your history.");
        UUID id = UUID.randomUUID();
        String label = offer.label() + " · " + offer.league() + " League · " + offer.season();
        db.update("""
                INSERT INTO payment_demo.attempts
                (id,user_id,offer,season_id,label,cents,currency,request_key,session_id,state,registration)
                SELECT ?,?,code,season_id,?,cents,'usd',?,NULL,'pending',
                       CASE WHEN kind='registration' THEN 'awaiting_payment' END
                FROM payment_demo.offers WHERE code=?
                """,id,member.id(),label,key,code);
        return owned(member,id);
    }

    // A timeout can mean Stripe already created the session. The committed reservation remains
    // visible after a restart. Resume always reuses its immutable UUID and amount, even from a new tab.
    private Attempt ensureSession(Member member, Attempt attempt) {
        if (attempt.session()!=null) return attempt;
        if (provider.mode().equals("stripe-test") && attempt.createdAt().plusSeconds(23*3600).isBefore(Instant.now()))
            throw new ResponseStatusException(CONFLICT,"Retry window closed. Ask the reviewer to locate the test session.");
        // Reconciliation can reach this branch after a lost create response. Replaying
        // a create might open a brand-new session, so it needs current eligibility too.
        requirePayable(member,attempt.id());
        var remote = provider.create(attempt.id(),attempt.cents(),proof(attempt.id()));
        int changed = db.update("""
                UPDATE payment_demo.attempts SET session_id=? WHERE id=? AND user_id=?
                AND (session_id IS NULL OR session_id=?)
                """,remote.id(),attempt.id(),member.id(),remote.id());
        if (changed != 1) throw new ResponseStatusException(CONFLICT,"Checkout reference mismatch");
        return owned(member,attempt.id());
    }

    String checkout(Member member, UUID id) {
        if (!provider.mode().equals("stripe-test")) throw new ResponseStatusException(NOT_FOUND,"Unavailable");
        var attempt = ensureSession(member,owned(member,id));
        if (!"pending".equals(attempt.state()))
            throw new ResponseStatusException(CONFLICT,"Checkout is no longer open. Check status.");
        requirePayable(member,id);
        var remote = provider.retrieve(attempt.session());
        // A revocation or settlement may have raced the network round trip.
        return tx.execute(status -> {
            requirePayable(member,id);
            var current = owned(member,id);
            if (!matches(current,remote) || !"pending".equals(current.state()) || remote.url()==null)
                throw new ResponseStatusException(CONFLICT,"Checkout is no longer open. Check status.");
            return remote.url();
        });
    }

    CheckoutProvider.Session finishMock(Member member, UUID id, String outcome, MockCheckout mock) {
        // This provider lives in PostgreSQL, so the eligibility lock can cover the simulated
        // payment itself. Commit separately from event delivery to preserve lost-event recovery.
        return tx.execute(status -> {
            var attempt = ensureSession(member,owned(member,id,true));
            if ("paid".equals(outcome) && "pending".equals(attempt.state())) requirePayable(member,id);
            return mock.finish(attempt.session(),outcome);
        });
    }

    // This random marker is never exposed to members. It binds an orphaned remote session
    // to the reservation even if the create response was lost before the session ID was saved.
    private UUID proof(UUID id) {
        if (provider.mode().equals("mock")) return null;
        return db.queryForObject("SELECT provider_token FROM payment_demo.attempts WHERE id=?",UUID.class,id);
    }

    private boolean matches(Attempt attempt, CheckoutProvider.Session remote) {
        return attempt.id().equals(remote.reference()) && Objects.equals(attempt.session(),remote.id())
                && attempt.cents()==remote.cents() && attempt.currency().equals(remote.currency())
                && Objects.equals(proof(attempt.id()),remote.proof());
    }

    Attempt reconcile(Member member, UUID id) {
        var attempt = ensureSession(member,owned(member,id));
        var session = provider.retrieve(attempt.session());
        if (!matches(attempt,session)) throw new ResponseStatusException(CONFLICT,"Session mismatch");
        String eventId = "sync:" + session.id() + ":" + session.state();
        // Never persist a hosted checkout bearer URL, including in the reconciliation fingerprint.
        return tx.execute(status -> record(eventId,eventId,session,session));
    }

    Attempt apply(String eventId, String fingerprint, CheckoutProvider.Session event) {
        if (accepted(eventId,fingerprint,event))
            return db.query("SELECT * FROM payment_demo.attempts WHERE id=?",PaymentLedger::read,event.reference()).getFirst();
        var expected = db.query("SELECT * FROM payment_demo.attempts WHERE id=?",PaymentLedger::read,event.reference())
                .stream().findFirst().orElseThrow(() -> new ResponseStatusException(BAD_REQUEST,"Unknown reference"));
        if (expected.session()!=null && !matches(expected,event))
            throw new ResponseStatusException(CONFLICT,"Provider records disagree");
        // Network I/O stays outside the database lock. The transaction checks the current state again.
        var remote = provider.retrieve(event.id());
        return tx.execute(status -> record(eventId,fingerprint,event,remote));
    }

    private boolean accepted(String eventId, String fingerprint, CheckoutProvider.Session event) {
        return !db.queryForList("""
                SELECT 1 FROM payment_demo.receipts WHERE event_id=? AND fingerprint=? AND attempt_id=? AND state=?
                """,eventId,fingerprint,event.reference(),event.state()).isEmpty();
    }

    private Attempt record(String eventId, String fingerprint, CheckoutProvider.Session event,
                           CheckoutProvider.Session remote) {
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
            if (!accepted(eventId,fingerprint,event))
                throw new ResponseStatusException(CONFLICT,"Event ID already used");
            return attempt;
        }
        // A mismatch rolls the receipt back with the transaction, so a valid retry can succeed.
        if (attempt.session()==null && provider.mode().equals("stripe-test") && remote.matches(event)
                && Objects.equals(proof(attempt.id()),remote.proof()) && attempt.cents()==remote.cents()
                && attempt.currency().equals(remote.currency())) {
            attempt = db.query("""
                    UPDATE payment_demo.attempts SET session_id=? WHERE id=? RETURNING *
                    """,PaymentLedger::read,event.id(),attempt.id()).getFirst();
        }
        if (!matches(attempt,event) || !remote.matches(event))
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
