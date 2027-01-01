package com.obhl.gateway.service;

import com.obhl.gateway.service.AttendanceService.Game;
import com.obhl.gateway.service.AttendanceService.Roster;
import com.obhl.gateway.service.AttendanceService.Row;
import com.obhl.gateway.service.Mail.Outcome;
import com.obhl.gateway.service.MembershipService.Manager;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Reminds players who have not answered on the day before a game, and tells GMs when someone goes
 * Out in the last hours. What is due is worked out from the saved answers each time, so saving an
 * answer never waits for an email, and nothing is missed while the site restarts.
 */
@Service
public class AttendanceEmailService {
    public enum Kind { REMINDER, LATE_OUT, BACK_IN }

    /** One email per player and night, or per answer and GM. A reminder has no GM and no answer. */
    private record What(Kind kind, long about, Long to, Instant answeredAt) {}

    private record Email(
            long id,
            What what,
            long gameId,
            LocalDate gameNight,
            String status,
            int attempts,
            Instant createdAt) {}

    private static final Logger log = LoggerFactory.getLogger(AttendanceEmailService.class);

    /** Minutes to wait after each failure. After the last one, one more failure gives up. */
    private static final int[] RETRY = {1, 10, 30};

    /** Five a second. Resend allows ten, shared with password resets and shift confirmations. */
    private static final long GAP_MILLIS = 200;

    private final JdbcTemplate db;
    private final AttendanceService attendance;
    private final MembershipService memberships;
    private final AttendanceLinks links;
    private final EmailService email;
    private final LocalTime remindFrom;

    public AttendanceEmailService(
            JdbcTemplate db,
            AttendanceService attendance,
            MembershipService memberships,
            AttendanceLinks links,
            EmailService email,
            @Value("${attendance.email.remind-from:10:00}") String remindFrom) {
        this.db = db;
        this.attendance = attendance;
        this.memberships = memberships;
        this.links = links;
        this.email = email;
        this.remindFrom = LocalTime.parse(remindFrom);
    }

    @Scheduled(
            initialDelayString = "${attendance.email.every:PT30S}",
            fixedDelayString = "${attendance.email.every:PT30S}")
    public void run() {
        if (!email.ready() || !links.reachable()) return;
        queue(Instant.now());
        send();
    }

    /** Writes down what is due and not written down yet. */
    private void queue(Instant now) {
        List<Roster> soon =
                attendance.emailed(
                        startsAt ->
                                AttendanceRules.reminding(startsAt, remindFrom, now)
                                        || AttendanceRules.lastHours(startsAt, now));
        for (Roster roster : soon) {
            Game game = roster.game();
            List<Email> written =
                    db.query(
                            "SELECT * FROM attendance_emails WHERE game_id=? AND game_night=? ORDER BY answered_at,id",
                            AttendanceEmailService::read,
                            game.id(),
                            game.night());
            Set<What> due =
                    AttendanceRules.lastHours(game.startsAt(), now)
                            ? alerts(roster, written, now)
                            : reminders(roster);
            for (Email each : written) if (!"SKIPPED".equals(each.status())) due.remove(each.what());
            for (What what : due) add(game, what);
        }
    }

    private static Set<What> reminders(Roster roster) {
        return roster.rows().stream()
                .filter(row -> row.email() != null && AttendanceRules.needsReminder(row.skater()))
                .map(row -> new What(Kind.REMINDER, row.skater().playerId(), null, null))
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    private Set<What> alerts(Roster roster, List<Email> written, Instant now) {
        Set<What> due = new LinkedHashSet<>();
        Map<Long, List<Manager>> managers = new HashMap<>();
        for (Row row : roster.rows()) {
            long about = row.skater().playerId();
            for (Manager manager : managers.computeIfAbsent(row.teamId(), memberships::managers)) {
                long to = manager.personId();
                // Nobody is emailed about themselves, or about a change they made.
                if (to == row.personId() || (row.answeredBy() != null && to == row.answeredBy())) continue;
                Kind lastSent = null;
                for (Email each : written)
                    if ("SENT".equals(each.status())
                            && each.what().about() == about
                            && Objects.equals(each.what().to(), to)) lastSent = each.what().kind();
                Kind kind =
                        AttendanceRules.alert(
                                row.skater(), lastSent, roster.game().startsAt(), now);
                if (kind != null) due.add(new What(kind, about, to, row.skater().answeredAt()));
            }
        }
        return due;
    }

    /** One that was skipped comes back if it is due again, such as after a suspension is lifted. */
    private void add(Game game, What what) {
        db.update(
                """
INSERT INTO attendance_emails(kind,game_id,game_night,about_player_id,to_person_id,answered_at) VALUES (?,?,?,?,?,?)
ON CONFLICT (game_id,about_player_id,game_night,kind,to_person_id,answered_at) DO UPDATE SET status='PENDING'
WHERE attendance_emails.status='SKIPPED'
""",
                what.kind().name(),
                game.id(),
                game.night(),
                what.about(),
                what.to(),
                what.answeredAt() == null ? null : what.answeredAt().atOffset(ZoneOffset.UTC));
    }

    /** Alerts first, because a GM has little time left. Stops at the first failure and carries on next time. */
    private void send() {
        List<Email> pending =
                db.query(
                        """
SELECT * FROM attendance_emails WHERE status='PENDING' AND retry_at<=now() ORDER BY kind='REMINDER',id
""",
                        AttendanceEmailService::read);
        for (Email each : pending) {
            AttendanceMail mail = write(each, Instant.now());
            if (mail == null) {
                db.update("UPDATE attendance_emails SET status='SKIPPED' WHERE id=?", each.id());
                continue;
            }
            // Counted before it is sent. If the site stops right after sending, it tries again later,
            // and the key keeps a second copy from going out. Where nothing does that, it already counts
            // as sent here: one reminder lost is better than the same one twice.
            int attempt = each.attempts() + 1;
            db.update(
                    "UPDATE attendance_emails SET attempts=?,retry_at=now()+?*interval '1 minute' WHERE id=?",
                    attempt,
                    RETRY[Math.min(attempt, RETRY.length) - 1],
                    each.id());
            if (!email.dropsRepeats()) mark(each, "SENT");
            String key = "attendance/" + each.id() + "/" + each.createdAt().toEpochMilli();
            Outcome outcome =
                    email.sendOnce(key, mail.to(), mail.subject(), mail.html(), mail.replyTo(), mail.unsubscribe());
            if (outcome == Outcome.NOT_SENT) {
                boolean last = attempt > RETRY.length;
                mark(each, last ? "FAILED" : "PENDING");
                if (last) log.error("Gave up on attendance email {} after {} tries", each.id(), attempt);
                return;
            }
            mark(each, "SENT");
            if (outcome == Outcome.UNSURE || !pause()) return;
        }
    }

    private void mark(Email each, String status) {
        db.update(
                "UPDATE attendance_emails SET status=?,sent_at=CASE WHEN ?='SENT' THEN now() END WHERE id=?",
                status,
                status,
                each.id());
    }

    /** What to send, from how things stand now, or null when it no longer applies. */
    private AttendanceMail write(Email each, Instant now) {
        What what = each.what();
        Roster roster = attendance.emailed(each.gameId()).orElse(null);
        if (roster == null
                || !roster.game().open(now)
                || !roster.game().night().equals(each.gameNight())) return null;
        Row row =
                roster.rows().stream()
                        .filter(one -> one.skater().playerId() == what.about())
                        .findFirst()
                        .orElse(null);
        if (row == null) return null;
        Instant startsAt = roster.game().startsAt();
        if (what.kind() == Kind.REMINDER) {
            boolean due =
                    row.email() != null
                            && AttendanceRules.needsReminder(row.skater())
                            && AttendanceRules.reminding(startsAt, remindFrom, now);
            return due
                    ? AttendanceMail.reminder(
                            roster,
                            row,
                            links.answer(each.gameId(), what.about()),
                            links.reminders(what.about()),
                            links.unsubscribe(what.about()))
                    : null;
        }
        // The answer it is about still has to stand. A BACK_IN was only written after a LATE_OUT went out.
        if (!what.answeredAt().equals(row.skater().answeredAt())
                || AttendanceRules.alert(row.skater(), Kind.LATE_OUT, startsAt, now) != what.kind())
            return null;
        String gameDay = links.gameDay(roster.game().seasonId());
        return memberships.managers(row.teamId()).stream()
                .filter(manager -> manager.personId() == what.to())
                .findFirst()
                .map(
                        manager ->
                                what.kind() == Kind.LATE_OUT
                                        ? AttendanceMail.lateOut(roster, row, manager, gameDay)
                                        : AttendanceMail.backIn(roster, row, manager, gameDay))
                .orElse(null);
    }

    private static boolean pause() {
        try {
            Thread.sleep(GAP_MILLIS);
            return true;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private static Email read(ResultSet rs, int index) throws SQLException {
        OffsetDateTime answeredAt = rs.getObject("answered_at", OffsetDateTime.class);
        return new Email(
                rs.getLong("id"),
                new What(
                        Kind.valueOf(rs.getString("kind")),
                        rs.getLong("about_player_id"),
                        rs.getObject("to_person_id", Long.class),
                        answeredAt == null ? null : answeredAt.toInstant()),
                rs.getLong("game_id"),
                rs.getObject("game_night", LocalDate.class),
                rs.getString("status"),
                rs.getInt("attempts"),
                rs.getObject("created_at", OffsetDateTime.class).toInstant());
    }
}
