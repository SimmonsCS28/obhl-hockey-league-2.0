package com.obhl.gateway.service;

import static com.obhl.gateway.service.AttendanceEmailService.Kind.*;
import static com.obhl.gateway.service.AttendanceService.Reply.*;
import static org.junit.jupiter.api.Assertions.*;

import com.obhl.gateway.service.AttendanceEmailService.Kind;
import com.obhl.gateway.service.AttendanceService.NotSaved;
import com.obhl.gateway.service.AttendanceService.Skater;
import com.obhl.gateway.service.SuspensionService.Suspension;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;

class AttendanceRulesTest {
    // Saturday 7 PM Central, which is already Sunday in UTC.
    private static final Instant START = Instant.parse("2026-12-20T01:00:00Z");
    private static final LocalDate SATURDAY = LocalDate.of(2026, 12, 19);
    private static final LocalDate THURSDAY = SATURDAY.minusDays(2);
    private static final Suspension SUSPENDED = new Suspension("GAME_MISCONDUCT", THURSDAY, 2, 1);

    @Test
    void answersCloseAtPuckDropAndWheneverTheGameIsNotScheduled() {
        assertTrue(AttendanceRules.open("active", "scheduled", START, START.minusSeconds(1)));
        assertTrue(AttendanceRules.open("upcoming", "scheduled", START, START.minusSeconds(1)));
        assertFalse(AttendanceRules.open("active", "scheduled", START, START));
        for (String status : List.of("postponed", "cancelled", "in_progress", "completed"))
            assertFalse(AttendanceRules.open("active", status, START, START.minusSeconds(1)), status);
    }

    @Test
    void aSeasonThatIsOverClosesItsScheduledGames() {
        for (String season : List.of("cancelled", "completed"))
            assertFalse(AttendanceRules.open(season, "scheduled", START, START.minusSeconds(1)), season);
    }

    @Test
    void anAnswerBelongsToTheCentralNight() {
        assertEquals(SATURDAY, AttendanceRules.night(START));
        assertEquals(GOING, AttendanceRules.current(GOING, SATURDAY, START, false));
    }

    @Test
    void movingTheGameKeepsTheAnswerOnlyOnTheSameNight() {
        Instant later = START.plus(Duration.ofMinutes(90)), sunday = START.plus(Duration.ofDays(1));
        assertEquals(OUT, AttendanceRules.current(OUT, SATURDAY, later, false));
        assertNull(AttendanceRules.current(GOING, SATURDAY, sunday, false));
        assertNull(AttendanceRules.current(GOING, SATURDAY, START.minus(Duration.ofDays(1)), false));
    }

    @Test
    void eitherChoiceCanBeChangedWhileOpen() {
        assertTrue(AttendanceRules.changes(null, GOING, SATURDAY, SATURDAY, true, null));
        assertTrue(AttendanceRules.changes(null, OUT, SATURDAY, SATURDAY, true, null));
        assertTrue(AttendanceRules.changes(GOING, OUT, SATURDAY, SATURDAY, true, null));
        assertTrue(AttendanceRules.changes(OUT, GOING, SATURDAY, SATURDAY, true, null));
        assertFalse(AttendanceRules.changes(GOING, GOING, SATURDAY, SATURDAY, true, null));
    }

    @Test
    void aTapForAnotherNightIsNeverTakenAsAnAnswer() {
        for (var current : new AttendanceService.Reply[] {null, OUT, GOING}) {
            NotSaved moved = notSaved(current, GOING, THURSDAY, true);
            assertEquals(current, moved.saved());
            assertEquals(SATURDAY, moved.gameNight());
            assertTrue(moved.open(), "They can answer again for the new night");
            assertTrue(moved.getMessage().contains("Saturday, December 19"), moved.getMessage());
        }
        assertFalse(notSaved(GOING, GOING, THURSDAY, false).open(), "Moved and closed is closed");
    }

    @Test
    void aLateChangeReportsTheAnswerThatStands() {
        NotSaved late = notSaved(GOING, OUT, SATURDAY, false);
        assertEquals(GOING, late.saved());
        assertFalse(late.open());
        assertNull(notSaved(null, GOING, SATURDAY, false).saved());
        assertFalse(
                AttendanceRules.changes(GOING, GOING, SATURDAY, SATURDAY, false, null),
                "Repeating it is not late");
    }

    @Test
    void aSuspendedSkaterCanSayOutButNotGoing() {
        for (var current : new AttendanceService.Reply[] {null, OUT}) {
            NotSaved refused =
                    assertThrows(
                            NotSaved.class,
                            () ->
                                    AttendanceRules.changes(
                                            current, GOING, SATURDAY, SATURDAY, true, SUSPENDED));
            assertEquals(current, refused.saved());
            assertEquals(SUSPENDED, refused.suspension());
            assertTrue(refused.open());
            assertTrue(refused.getMessage().contains("suspended"), refused.getMessage());
        }
        assertTrue(AttendanceRules.changes(null, OUT, SATURDAY, SATURDAY, true, SUSPENDED));
        assertNull(AttendanceRules.current(GOING, SATURDAY, START, true), "Said before the suspension");
        assertEquals(OUT, AttendanceRules.current(OUT, SATURDAY, START, true));
    }

    @Test
    void remindersGoOutTheDayBeforeFromTenUntilMidnightCentral() {
        Instant fridayTen = Instant.parse("2026-12-18T16:00:00Z");
        assertTrue(reminding(fridayTen));
        assertFalse(reminding(fridayTen.minusSeconds(1)), "Not before 10 AM");
        assertTrue(reminding(Instant.parse("2026-12-19T05:59:59Z")), "Until midnight, also after a restart");
        assertFalse(reminding(Instant.parse("2026-12-19T06:00:00Z")), "Not on the day of the game");
        assertFalse(reminding(fridayTen.minus(Duration.ofDays(1))), "Not two days before");
    }

    @Test
    void onlySomeoneWithNoAnswerWhoCanPlayIsReminded() {
        assertTrue(AttendanceRules.needsReminder(skater(null, null, null)));
        assertFalse(AttendanceRules.needsReminder(skater(GOING, START, null)));
        assertFalse(AttendanceRules.needsReminder(skater(OUT, START, null)));
        assertFalse(AttendanceRules.needsReminder(skater(null, null, SUSPENDED)));
        assertFalse(AttendanceRules.needsReminder(new Skater(3, "Casey", "Bell", 44, "F", true, true, null, null, null, null)), "Turned off");
    }

    @Test
    void anOutInTheLastThreeHoursIsLate() {
        Instant edge = START.minus(Duration.ofHours(3)), soon = START.minusSeconds(60);
        assertEquals(LATE_OUT, alert(OUT, edge, null, edge));
        assertEquals(LATE_OUT, alert(OUT, edge, null, soon), "Also when the site was down until now");
        assertNull(alert(OUT, edge.minusSeconds(1), null, soon), "Said before the last three hours");
        assertNull(alert(OUT, edge, null, START), "Nothing once the game has started");
        assertNull(alert(null, null, null, soon));
        assertNull(
                AttendanceRules.alert(skater(OUT, edge, SUSPENDED), null, START, soon),
                "The list already says they are suspended");
        assertEquals(LATE_OUT, alert(OUT, soon, LATE_OUT, soon), "Out, back to Going, then Out again");
    }

    @Test
    void goingAgainOnlyMattersToAGmWhoWasToldOut() {
        Instant soon = START.minusSeconds(60);
        assertEquals(BACK_IN, alert(GOING, soon, LATE_OUT, soon));
        assertNull(alert(GOING, soon, null, soon));
        assertNull(alert(GOING, soon, BACK_IN, soon), "They have been told already");
        assertNull(alert(GOING, soon, LATE_OUT, START));
    }

    private static boolean reminding(Instant now) {
        return AttendanceRules.reminding(START, LocalTime.of(10, 0), now);
    }

    private static Kind alert(AttendanceService.Reply reply, Instant answeredAt, Kind lastSent, Instant now) {
        return AttendanceRules.alert(skater(reply, answeredAt, null), lastSent, START, now);
    }

    private static Skater skater(AttendanceService.Reply reply, Instant answeredAt, Suspension suspension) {
        return new Skater(3, "Casey", "Bell", 44, "F", true, false, suspension, reply, "PLAYER", answeredAt);
    }

    /** The game is on Saturday. */
    private static NotSaved notSaved(
            AttendanceService.Reply current,
            AttendanceService.Reply choice,
            LocalDate shownNight,
            boolean open) {
        return assertThrows(
                NotSaved.class,
                () -> AttendanceRules.changes(current, choice, shownNight, SATURDAY, open, null));
    }
}
