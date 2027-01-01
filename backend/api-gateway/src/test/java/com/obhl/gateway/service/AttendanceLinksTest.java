package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;

import org.junit.jupiter.api.Test;

class AttendanceLinksTest {
    private static AttendanceLinks at(String site) {
        return new AttendanceLinks(site, "only-for-this-test-0123456789abcdef");
    }

    @Test
    void sendingItAgainGivesTheSameLink() {
        String link = at("https://league.test").answer(7, 3);
        assertTrue(link.matches("https://league\\.test/attendance\\?game=7&player=3&code=[\\w-]{43}"), link);
        assertEquals(link, at("https://league.test").answer(7, 3));
        assertNotEquals(link, new AttendanceLinks("https://league.test", "another-secret").answer(7, 3));
    }

    @Test
    void theCodeForRemindersWorksForNothingElse() {
        AttendanceLinks links = at("https://league.test");
        String page = links.reminders(3), code = page.substring(page.indexOf("code=") + 5);
        assertTrue(page.startsWith("https://league.test/attendance/reminders?player=3&code="), page);
        assertEquals("https://league.test/api/v1/auth/attendance/reminders?player=3&code=" + code, links.unsubscribe(3));
        assertTrue(links.validForReminders(3, code));
        String answer = links.answer(7, 3);
        for (String wrong : new String[] {null, "", code + "x", answer.substring(answer.indexOf("code=") + 5)})
            assertFalse(links.validForReminders(3, wrong), wrong);
        assertFalse(links.validForReminders(4, code));
        assertFalse(links.valid(7, 3, code));
    }

    @Test
    void aGmIsSentToTheirGameDayListInThatSeason() {
        assertEquals("https://league.test/dashboard?season=48#game-day", at("https://league.test").gameDay(48));
    }

    @Test
    void aCopyOnSomeonesComputerSendsNothing() {
        for (String site : new String[] {"http://localhost:5173", "http://127.0.0.1:5173", "https://localhost", "http://[::1]:5173"})
            assertFalse(at(site).reachable(), site);
        assertTrue(at("https://league.test").reachable());
    }
}
