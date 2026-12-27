package com.obhl.gateway.service;

import com.obhl.gateway.service.SuspensionService.Suspension;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** When a skater's Going or Out is accepted, and when a saved one still counts. */
final class AttendanceRules {
    /** Below this a team may forfeit (League Rules, Game Rules 3). */
    static final int NEEDED_SKATERS = 7;

    static final ZoneId LEAGUE_TZ = ZoneId.of("America/Chicago");

    private static final DateTimeFormatter LONG_DATE =
            DateTimeFormatter.ofPattern("EEEE, MMMM d", Locale.US);

    private AttendanceRules() {}

    /** Cancelling or completing a season leaves its games marked scheduled, so ask the season too. */
    static boolean running(String seasonStatus) {
        return "upcoming".equals(seasonStatus) || "active".equals(seasonStatus);
    }

    /** Answers close at the scheduled start, and while a game is postponed, cancelled, started or finished. */
    static boolean open(String seasonStatus, String gameStatus, Instant startsAt, Instant now) {
        return running(seasonStatus) && "scheduled".equals(gameStatus) && now.isBefore(startsAt);
    }

    static LocalDate night(Instant startsAt) {
        return startsAt.atZone(LEAGUE_TZ).toLocalDate();
    }

    /**
     * A new time on the same night keeps the answer. A game moved to another night asks again. A
     * Going from before a suspension does not count, and returns if the suspension is lifted.
     */
    static AttendanceService.Reply current(
            AttendanceService.Reply saved,
            LocalDate answeredForNight,
            Instant startsAt,
            boolean suspended) {
        if (suspended && saved == AttendanceService.Reply.GOING) return null;
        return night(startsAt).equals(answeredForNight) ? saved : null;
    }

    /**
     * Whether this choice needs saving. Repeating the current answer is never late, so a double tap
     * at puck drop does not report a failure. A tap made while looking at another night is never
     * taken as an answer for this one. A suspended skater cannot be Going, whoever says so.
     */
    static boolean changes(
            AttendanceService.Reply current,
            AttendanceService.Reply choice,
            LocalDate shownNight,
            LocalDate gameNight,
            boolean open,
            Suspension suspension) {
        boolean moved = !gameNight.equals(shownNight);
        if (!moved && current == choice) return false;
        if (!open)
            throw new AttendanceService.NotSaved(
                    "Answers are closed for this game. The change was not saved.",
                    current,
                    gameNight,
                    false,
                    suspension);
        if (moved)
            throw new AttendanceService.NotSaved(
                    "This game is now on "
                            + LONG_DATE.format(gameNight)
                            + ". The change was not saved.",
                    current,
                    gameNight,
                    true,
                    suspension);
        if (suspension != null && choice == AttendanceService.Reply.GOING)
            throw new AttendanceService.NotSaved(
                    "A suspended player can't be marked Going. The change was not saved.",
                    current,
                    gameNight,
                    true,
                    suspension);
        return true;
    }
}
