package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;

import com.obhl.gateway.service.AttendanceService.*;
import com.obhl.gateway.service.MembershipService.Manager;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.stream.IntStream;

class AttendanceMailTest {
    // Thursday 8:15 PM Central, which is already Friday in UTC.
    private static final Game GAME =
            new Game(7, 1, "active", "scheduled", Instant.parse("2027-01-08T02:15:00Z"), "Cardinal", "C League", true,
                    new Club(10, "Otters", null), new Club(20, "Ice & <Fire>", null));
    private static final Manager GM = new Manager(9, "Riley", "riley@league.test");
    private static final Instant TAPPED = Instant.parse("2027-01-08T00:42:00Z");

    @Test
    void theReminderSaysWhichGameAndWhereToAnswer() {
        AttendanceMail mail = AttendanceMail.reminder(roster(0), row(3, null, null), "https://league.test/a?game=7&player=3", "https://league.test/stop?a=1&b=2", "https://league.test/post");
        assertEquals("casey@league.test", mail.to());
        assertEquals("Are you playing Thursday, January 7?", mail.subject());
        contains(mail, "Hi Casey,", "8:15 PM", "Cardinal", "C League", "Otters vs Ice &amp; &lt;Fire&gt;",
                "href=\"https://league.test/a?game=7&amp;player=3\"", "Nothing is saved until you tap",
                "href=\"https://league.test/stop?a=1&amp;b=2\"");
        assertFalse(mail.html().contains("<Fire>"));
        assertNull(mail.replyTo());
        assertEquals("https://league.test/post", mail.unsubscribe());
    }

    @Test
    void theReminderSaysWhenTheGameMoved() {
        AttendanceMail mail = AttendanceMail.reminder(roster(0), row(3, null, LocalDate.of(2027, 1, 5)), "https://league.test/a", "x", "y");
        contains(mail, "moved from Tuesday, January 5 to a new night");
    }

    @Test
    void aLateOutTellsTheGmWhoWhenAndHowManyAreLeft() {
        AttendanceMail mail = AttendanceMail.lateOut(roster(5), row(3, "PLAYER", null), GM, "https://league.test/dashboard?season=48#game-day");
        assertEquals("riley@league.test", mail.to());
        assertEquals("casey@league.test", mail.replyTo());
        assertNull(mail.unsubscribe());
        assertEquals("Casey Bell is out for Thursday, January 7 at 8:15 PM", mail.subject());
        contains(mail, "Hi Riley,", "<strong>Casey Bell</strong> said Out at 6:42 PM.",
                "Ice &amp; &lt;Fire&gt;: 5 going. 2 more to reach 7.", "Reply to this email to reach Casey Bell.",
                "href=\"https://league.test/dashboard?season=48#game-day\"");
        contains(AttendanceMail.lateOut(roster(8), row(3, "GM", null), GM, "x"),
                "<strong>Casey Bell</strong> was marked Out at 6:42 PM.", "8 going. You still have your 7.");
    }

    @Test
    void backInSaysTheyDoNotNeedAReplacement() {
        AttendanceMail mail = AttendanceMail.backIn(roster(7), row(3, "EMAIL", null), GM, "x");
        assertEquals("Casey Bell is going after all: Thursday, January 7 at 8:15 PM", mail.subject());
        contains(mail, "changed back to Going at 6:42 PM.", "7 going. You still have your 7.");
    }

    private static void contains(AttendanceMail mail, String... wanted) {
        for (String text : wanted) assertTrue(mail.html().contains(text), () -> text + "\nnot in\n" + mail.html());
    }

    /** The Ice & <Fire> skaters, this many of them Going. */
    private static Roster roster(int going) {
        List<Row> rows =
                IntStream.range(0, going)
                        .mapToObj(i -> new Row(7, 20, 100 + i, null,
                                new Skater(100 + i, "A", "B", i, "F", false, false, null, Reply.GOING, "PLAYER", TAPPED), null, null))
                        .toList();
        return new Roster(GAME, rows);
    }

    private static Row row(long player, String via, LocalDate movedFrom) {
        return new Row(7, 20, 50, "casey@league.test",
                new Skater(player, "Casey", "Bell", 44, "F", true, false, null, via == null ? null : Reply.OUT, via, via == null ? null : TAPPED),
                null, movedFrom);
    }
}
