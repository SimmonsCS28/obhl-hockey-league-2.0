package com.obhl.attendance;

import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/** Game-team attendance. The caller supplies the signed-in account and scopes every collection to one game and team. */
public final class Attendance {
    public static final int REQUIRED_SKATERS = 7;

    private Attendance() {}

    public enum Rsvp { GOING, OUT }

    /** Decode persisted replies. The retired undecided value is equivalent to an unanswered game. */
    public static Optional<Rsvp> storedReply(String value) {
        return "UNDECIDED".equalsIgnoreCase(value) ? Optional.empty() : Optional.of(Rsvp.valueOf(value));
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

    public static void validate(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses) {
        if (!rosteredSkaters.containsAll(responses.keySet()) || responses.values().stream().anyMatch(Objects::isNull))
            throw new IllegalArgumentException("RSVP must belong to a rostered skater");
    }

    public static Map<Long, Rsvp> reply(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, long signedInAccount,
                                        Rsvp choice, Instant startsAt, Instant now) {
        validate(rosteredSkaters, responses);
        Objects.requireNonNull(choice);
        if (!rosteredSkaters.contains(signedInAccount)) throw new IllegalStateException("Only own rostered skaters can RSVP");
        if (responses.get(signedInAccount) == choice) return responses;
        if (!now.isBefore(startsAt)) throw new IllegalStateException("This game has started");
        Map<Long, Rsvp> updated = new HashMap<>(responses);
        updated.put(signedInAccount, choice);
        return Map.copyOf(updated);
    }

    /** The host supplies confirmed game-specific placements only. An account is counted at most once. */
    public static int going(Set<Long> rosteredSkaters, Map<Long, Rsvp> responses, Collection<Member> confirmedSubs) {
        validate(rosteredSkaters, responses);
        Set<Long> going = new HashSet<>();
        responses.forEach((id, reply) -> { if (reply == Rsvp.GOING) going.add(id); });
        confirmedSubs.stream().filter(member -> !member.goalie()).map(Member::accountId).forEach(going::add);
        return going.size();
    }
}
