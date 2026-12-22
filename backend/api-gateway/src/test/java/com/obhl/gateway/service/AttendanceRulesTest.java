package com.obhl.gateway.service;

import static com.obhl.gateway.service.AttendanceService.Reply.*;
import static org.junit.jupiter.api.Assertions.*;

import com.obhl.gateway.service.AttendanceService.NotSaved;
import com.obhl.gateway.service.SuspensionService.Suspension;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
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
