package com.obhl.attendance;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Game-team attendance. The caller supplies the signed-in account and scopes every collection to one game and team.
 * Saved replies may include people who have since left the roster. They are ignored, and count again if the person returns.
 */
public final class Attendance {
    public static final int REQUIRED_SKATERS = 7;
    /** A GM hears about a player going Out from this long before the game until it starts. */
    public static final Duration LATE_OUT_WINDOW = Duration.ofHours(3);
    /** League-local time, on the day before the game, when unanswered skaters are reminded. */
    public static final LocalTime REMINDER_TIME = LocalTime.of(10, 0);

    private Attendance() {}

    public enum Rsvp { GOING, OUT }

    /** An allowed change that arrived too late. Nothing was saved, so tell the person who made it. */
    public static final class GameStarted extends IllegalStateException {
        private static final long serialVersionUID = 1;
        GameStarted() { super("This game has started"); }
    }

    /**
     * Decode persisted replies. A missing or blank value, and the retired undecided value, mean the skater has not answered.
     * Any other unknown value is rejected, so a damaged answer is never mistaken for a real one.
     */
    public static Optional<Rsvp> storedReply(String value) {
        boolean unanswered = value == null || value.isBlank() || "UNDECIDED".equalsIgnoreCase(value);
        return unanswered ? Optional.empty() : Optional.of(Rsvp.valueOf(value));
    }

    public record Member(long accountId, boolean goalie) {
        public Member {
            if (accountId <= 0) throw new IllegalArgumentException("Invalid roster member");
        }
    }

    public static Set<Long> skaters(Collection<Member> roster) {
        Set<Long> skaters = new HashSet<>();
        Set<Long> observed = new HashSet<>();
        for (Member member : roster) {
            if (!observed.add(member.accountId())) throw new IllegalArgumentException("Duplicate roster account");
            if (!member.goalie()) skaters.add(member.accountId());
        }
        return Set.copyOf(skaters);
    }

    /** A skater answers for themselves. A GM who plays uses this too. */
    public static Map<Long, Rsvp> reply(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, long signedInAccount,
                                        Rsvp choice, Instant startsAt, Instant now) {
        return replyFor(rosteredSkaters, responses, signedInAccount, false, signedInAccount, choice, startsAt, now);
    }

    /**
     * A skater answers for themselves, or their GM answers for them. The latest reply wins, whoever gave it.
     * The host sets managesTeam only after confirming that the signed-in account manages this team.
     */
    public static Map<Long, Rsvp> replyFor(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, long signedInAccount,
                                           boolean managesTeam, long skater, Rsvp choice, Instant startsAt, Instant now) {
        Objects.requireNonNull(choice);
        if (skater != signedInAccount && !managesTeam) throw new IllegalStateException("Only the team's GM can answer for another player");
        if (!rosteredSkaters.contains(skater)) throw new IllegalStateException("Only this team's rostered skaters can RSVP");
        if (responses.get(skater) == choice) return responses;
        if (!now.isBefore(startsAt)) throw new GameStarted();
        Map<Long, Rsvp> updated = new HashMap<>(responses);
        updated.put(skater, choice);
        return Map.copyOf(updated);
    }

    /**
     * The host supplies confirmed game-specific placements only. An account is counted at most once.
     * A sub who is also on the roster is counted by their own reply.
     */
    public static int going(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, Collection<Member> confirmedSubs) {
        Set<Long> going = new HashSet<>();
        for (long skater : rosteredSkaters) if (responses.get(skater) == Rsvp.GOING) going.add(skater);
        for (Member sub : confirmedSubs)
            if (!sub.goalie() && !rosteredSkaters.contains(sub.accountId())) going.add(sub.accountId());
        return going.size();
    }

    /**
     * Whether to tell the GM about a reply that was just saved. Any change to Out inside the window counts,
     * including from a player who had not answered. A GM is not told about a change they made.
     */
    public static boolean alertsGm(Rsvp before, Rsvp after, boolean changedByGm, Instant startsAt, Instant now) {
        return after == Rsvp.OUT && before != Rsvp.OUT && !changedByGm
                && !now.isBefore(startsAt.minus(LATE_OUT_WINDOW)) && now.isBefore(startsAt);
    }

    /** Rostered skaters to remind now: no reply, not yet reminded, and it is the day before the game in the league's zone. */
    public static Set<Long> needReminder(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, Set<Long> alreadyReminded,
                                         Instant startsAt, Instant now, ZoneId leagueZone) {
        var local = now.atZone(leagueZone);
        boolean dayBefore = local.toLocalDate().equals(startsAt.atZone(leagueZone).toLocalDate().minusDays(1));
        if (!dayBefore || local.toLocalTime().isBefore(REMINDER_TIME)) return Set.of();
        Set<Long> due = new HashSet<>(rosteredSkaters);
        due.removeAll(responses.keySet());
        due.removeAll(alreadyReminded);
        return Set.copyOf(due);
    }
}
