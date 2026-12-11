package com.obhl.attendance;

import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;
import java.time.Instant;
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
        check(Attendance.storedReply("OUT").orElseThrow() == Rsvp.OUT, "Keep genuine Out replies");
        denied(() -> Rsvp.valueOf("UNDECIDED"));
        denied(() -> Attendance.storedReply("GONE"));
        denied(() -> Attendance.reply(ids, yes, 3, Rsvp.GOING, start, now));
        denied(() -> Attendance.reply(ids, yes, 888, Rsvp.GOING, start, now));
        denied(() -> Attendance.reply(ids, yes, 2, Rsvp.GOING, start, start));
        denied(() -> Attendance.skaters(List.of(new Member(1,false), new Member(1,true))));
        denied(() -> Attendance.going(ids, Map.of(3L,Rsvp.GOING), List.of()));
        System.out.println("Attendance core checks passed");
    }
    private static void check(boolean test, String message) { if (!test) throw new AssertionError(message); }
    private static void denied(Runnable action) {
        try { action.run(); } catch (IllegalArgumentException | IllegalStateException expected) { return; }
        throw new AssertionError("Expected rejected input");
    }
}
