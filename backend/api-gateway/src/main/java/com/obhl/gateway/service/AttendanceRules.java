package com.obhl.gateway.service;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;

/** When a skater's Going or Out is accepted, and when a saved one still counts. */
final class AttendanceRules {
    /** Below this a team may forfeit (League Rules, Game Rules 3). */
    static final int NEEDED_SKATERS = 7;

    static final ZoneId LEAGUE_TZ = ZoneId.of("America/Chicago");

    private AttendanceRules() {}

    /** Answers close at the scheduled start, and while a game is postponed, cancelled, started or finished. */
    static boolean open(String gameStatus, Instant startsAt, Instant now) {
        return "scheduled".equals(gameStatus) && now.isBefore(startsAt);
    }

    static LocalDate night(Instant startsAt) {
        return startsAt.atZone(LEAGUE_TZ).toLocalDate();
    }

    /** A new time on the same night keeps the answer. A game moved to another night asks again. */
    static AttendanceService.Reply current(
            AttendanceService.Reply saved, LocalDate answeredForNight, Instant startsAt) {
        return night(startsAt).equals(answeredForNight) ? saved : null;
    }

    /**
     * Whether this choice needs saving. Repeating the current answer is never late, so a double tap
     * at puck drop does not report a failure.
     */
    static boolean changes(
            AttendanceService.Reply current, AttendanceService.Reply choice, boolean open) {
        if (current == choice) return false;
        if (!open) throw new AttendanceService.AnswersClosed(current);
        return true;
    }
}
