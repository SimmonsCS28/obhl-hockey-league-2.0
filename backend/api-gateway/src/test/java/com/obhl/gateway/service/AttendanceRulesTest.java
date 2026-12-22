package com.obhl.gateway.service;

import static com.obhl.gateway.service.AttendanceService.Reply.*;
import static org.junit.jupiter.api.Assertions.*;

import com.obhl.gateway.service.AttendanceService.AnswersClosed;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

class AttendanceRulesTest {
    // Saturday 7 PM Central, which is already Sunday in UTC.
    private static final Instant START = Instant.parse("2026-12-20T01:00:00Z");
    private static final LocalDate SATURDAY = LocalDate.of(2026, 12, 19);

    @Test
    void answersCloseAtPuckDropAndWheneverTheGameIsNotScheduled() {
        assertTrue(AttendanceRules.open("scheduled", START, START.minusSeconds(1)));
        assertFalse(AttendanceRules.open("scheduled", START, START));
        for (String status : List.of("postponed", "cancelled", "in_progress", "completed"))
            assertFalse(AttendanceRules.open(status, START, START.minusSeconds(1)), status);
    }

    @Test
    void anAnswerBelongsToTheCentralNight() {
        assertEquals(SATURDAY, AttendanceRules.night(START));
        assertEquals(GOING, AttendanceRules.current(GOING, SATURDAY, START));
    }

    @Test
    void movingTheGameKeepsTheAnswerOnlyOnTheSameNight() {
        Instant later = START.plus(Duration.ofMinutes(90)), sunday = START.plus(Duration.ofDays(1));
        assertEquals(OUT, AttendanceRules.current(OUT, SATURDAY, later));
        assertNull(AttendanceRules.current(GOING, SATURDAY, sunday));
        assertNull(AttendanceRules.current(GOING, SATURDAY, START.minus(Duration.ofDays(1))));
    }

    @Test
    void eitherChoiceCanBeChangedWhileOpen() {
        assertTrue(AttendanceRules.changes(null, GOING, true));
        assertTrue(AttendanceRules.changes(null, OUT, true));
        assertTrue(AttendanceRules.changes(GOING, OUT, true));
        assertTrue(AttendanceRules.changes(OUT, GOING, true));
        assertFalse(AttendanceRules.changes(GOING, GOING, true));
    }

    @Test
    void aLateChangeReportsTheAnswerThatStands() {
        assertEquals(GOING, closed(GOING, OUT).saved());
        assertNull(closed(null, GOING).saved());
        assertFalse(AttendanceRules.changes(GOING, GOING, false), "Repeating it is not late");
    }

    private static AnswersClosed closed(
            AttendanceService.Reply current, AttendanceService.Reply choice) {
        return assertThrows(
                AnswersClosed.class, () -> AttendanceRules.changes(current, choice, false));
    }
}
