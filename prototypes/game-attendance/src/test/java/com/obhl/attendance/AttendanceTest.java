package com.obhl.attendance;

import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.*;

public final class AttendanceTest {
    public static void main(String[] args) {
        Instant start = Instant.parse("2026-12-21T20:00:00Z"), now = start.minusSeconds(60);
        Set<Long> ids = Attendance.skaters(List.of(new Member(1,false), new Member(2,false), new Member(3,true)));
        check(ids.equals(Set.of(1L,2L)), "Only skaters may respond");
        var yes = Attendance.reply(ids, Map.of(), 1, Rsvp.GOING, start, now);
        check(Attendance.reply(ids, yes, 1, Rsvp.GOING, start, now) == yes, "Retry changes nothing");
        var oneOut = Attendance.reply(ids, yes, 2, Rsvp.OUT, start, now);
        var subs = List.of(new Member(1,false), new Member(4,false), new Member(4,false), new Member(5,true));
        check(Attendance.going(ids, oneOut, subs) == 2, "Count each confirmed skater once and exclude goalies");
        var bothOut = Attendance.reply(ids, oneOut, 1, Rsvp.OUT, start, now);
        check(Attendance.going(ids, bothOut, List.of()) == 0, "Out replies do not count");
        check(Attendance.storedReply("UNDECIDED").isEmpty(), "Historical undecided becomes no reply");
        for (String blank : new String[] {null, "", "  "})
            check(Attendance.storedReply(blank).isEmpty(), "A blank saved value is no reply");
        check(Attendance.storedReply("OUT").orElseThrow() == Rsvp.OUT, "Keep genuine Out replies");
        denied(() -> Rsvp.valueOf("UNDECIDED"));
        denied(() -> Attendance.storedReply("GONE"));
        denied(() -> Attendance.reply(ids, yes, 3, Rsvp.GOING, start, now));
        denied(() -> Attendance.reply(ids, yes, 888, Rsvp.GOING, start, now));
        denied(() -> Attendance.reply(ids, yes, 2, Rsvp.GOING, start, start));
        denied(() -> Attendance.skaters(List.of(new Member(1,false), new Member(1,true))));
        rosterChanges(start, now);
        gmAnswers(start, now);
        afterPuckDrop(start);
        lateOuts();
        reminders();
        System.out.println("Attendance core checks passed");
    }

    private static void rosterChanges(Instant start, Instant now) {
        // Skater 2 answers, then is traded, dropped or moved to goalie.
        Map<Long, Rsvp> saved = Map.of(1L, Rsvp.GOING, 2L, Rsvp.GOING);
        Set<Long> without = Attendance.skaters(List.of(new Member(1,false), new Member(2,true), new Member(6,false)));
        check(Attendance.going(without, saved, List.of()) == 1, "A former skater is not counted");
        var next = Attendance.reply(without, saved, 6, Rsvp.GOING, start, now);
        check(Attendance.going(without, next, List.of()) == 2, "Teammates can still answer after a roster change");
        check(Attendance.going(Set.of(1L,2L,6L), next, List.of()) == 3, "A returning skater's reply counts again");
        denied(() -> Attendance.reply(without, saved, 2, Rsvp.OUT, start, now));
        // A confirmed sub joins the roster and then goes Out.
        var sub = List.of(new Member(6,false));
        check(Attendance.going(without, Attendance.reply(without, next, 6, Rsvp.OUT, start, now), sub) == 1, "A rostered sub's own reply decides");
        check(Attendance.going(Set.of(1L), saved, sub) == 2, "A sub who is not on the roster still counts");
    }

    private static void gmAnswers(Instant start, Instant now) {
        Set<Long> ids = Set.of(1L, 2L);
        var own = Attendance.reply(ids, Map.of(), 1, Rsvp.GOING, start, now);
        check(Attendance.going(ids, own, List.of()) == 1, "A GM who plays answers and is counted like anyone else");
        var both = Attendance.replyFor(ids, own, 1, true, 2, Rsvp.GOING, start, now);
        check(both.equals(Map.of(1L, Rsvp.GOING, 2L, Rsvp.GOING)), "A GM answers for a player");
        check(Attendance.reply(ids, both, 2, Rsvp.OUT, start, now).get(2L) == Rsvp.OUT, "The player can change it afterwards");
        // A goalie who is also the GM is not a skater, and can still answer for one.
        check(Attendance.replyFor(ids, Map.of(), 3, true, 2, Rsvp.OUT, start, now).get(2L) == Rsvp.OUT, "A GM in goal can answer for a skater");
        denied(() -> Attendance.replyFor(ids, own, 3, true, 3, Rsvp.GOING, start, now));
        denied(() -> Attendance.replyFor(ids, own, 1, false, 2, Rsvp.GOING, start, now));
        denied(() -> Attendance.replyFor(ids, own, 1, true, 888, Rsvp.GOING, start, now));
        denied(() -> Attendance.replyFor(ids, own, 1, true, 2, Rsvp.GOING, start, start));
    }

    private static void afterPuckDrop(Instant start) {
        Set<Long> ids = Set.of(1L, 2L);
        Map<Long, Rsvp> saved = Map.of(1L, Rsvp.GOING);
        check(late(() -> Attendance.reply(ids, saved, 1, Rsvp.OUT, start, start)), "A change at puck drop is reported as late");
        check(late(() -> Attendance.replyFor(ids, saved, 1, true, 2, Rsvp.OUT, start, start)), "So is a GM's change for a player");
        check(Attendance.reply(ids, saved, 1, Rsvp.GOING, start, start) == saved, "Repeating the saved answer is not late");
        // Permission comes first, so a late tap cannot be used to learn a teammate's answer.
        check(!late(() -> Attendance.replyFor(ids, saved, 2, false, 1, Rsvp.OUT, start, start)), "Another player's answer stays private");
        denied(() -> Attendance.replyFor(ids, saved, 2, false, 1, Rsvp.GOING, start, start));
    }

    private static boolean late(Runnable action) {
        try { action.run(); } catch (Attendance.GameStarted expected) { return true; } catch (IllegalStateException other) { return false; }
        throw new AssertionError("Expected rejected input");
    }

    private static void lateOuts() {
        Instant start = Instant.parse("2026-12-20T01:00:00Z"), edge = start.minus(Duration.ofHours(3));
        check(Attendance.alertsGm(Rsvp.GOING, Rsvp.OUT, false, start, edge), "Exactly three hours before is late");
        check(Attendance.alertsGm(Rsvp.GOING, Rsvp.OUT, false, start, start.minusSeconds(1)), "Up to puck drop is late");
        check(Attendance.alertsGm(null, Rsvp.OUT, false, start, edge), "A first answer of Out counts too");
        check(!Attendance.alertsGm(Rsvp.GOING, Rsvp.OUT, false, start, edge.minusSeconds(1)), "Earlier than three hours is not late");
        check(!Attendance.alertsGm(Rsvp.GOING, Rsvp.OUT, false, start, start), "Nothing after puck drop");
        check(!Attendance.alertsGm(Rsvp.OUT, Rsvp.GOING, false, start, edge), "Going never alerts");
        check(!Attendance.alertsGm(Rsvp.OUT, Rsvp.OUT, false, start, edge), "A repeated Out does not alert again");
        check(!Attendance.alertsGm(Rsvp.GOING, Rsvp.OUT, true, start, edge), "GMs are not told about their own change");
    }

    private static void reminders() {
        ZoneId central = ZoneId.of("America/Chicago");
        // Saturday 7 PM Central, which is already Sunday in UTC.
        Instant start = Instant.parse("2026-12-20T01:00:00Z"), friday10 = Instant.parse("2026-12-18T16:00:00Z");
        Set<Long> ids = Set.of(1L, 2L, 4L);
        Map<Long, Rsvp> replies = Map.of(1L, Rsvp.OUT, 9L, Rsvp.GOING);
        check(Attendance.needReminder(ids, replies, Set.of(), start, friday10, central).equals(Set.of(2L,4L)), "Remind only unanswered skaters");
        check(Attendance.needReminder(ids, replies, Set.of(2L), start, friday10, central).equals(Set.of(4L)), "Remind each skater once");
        check(Attendance.needReminder(ids, replies, Set.of(), start, friday10.minusSeconds(1), central).isEmpty(), "Not before 10 AM Central");
        check(!Attendance.needReminder(ids, replies, Set.of(), start, Instant.parse("2026-12-19T05:59:59Z"), central).isEmpty(), "Through Friday night Central");
        check(Attendance.needReminder(ids, replies, Set.of(), start, Instant.parse("2026-12-19T06:00:00Z"), central).isEmpty(), "Not on game day");
        check(Attendance.needReminder(ids, replies, Set.of(), start, friday10.minus(Duration.ofDays(1)), central).isEmpty(), "Not two days before");
    }

    private static void check(boolean test, String message) { if (!test) throw new AssertionError(message); }
    private static void denied(Runnable action) {
        try { action.run(); } catch (IllegalArgumentException | IllegalStateException expected) { return; }
        throw new AssertionError("Expected rejected input");
    }
}
