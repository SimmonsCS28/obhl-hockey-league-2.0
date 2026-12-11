package com.obhl.gateway.substitutes;

import com.obhl.gateway.substitutes.SubstituteWorkflow.Game;
import com.obhl.attendance.Attendance;
import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** Immutable attendance, invitation and placement state for skaters on one side of one game. */
public final class PlayerCoverage {
    public static final int REQUIRED_SKATERS = Attendance.REQUIRED_SKATERS;

    private PlayerCoverage() {}

    public enum Response { INTERESTED, PASS }
    public enum Decision { APPROVED, DENIED }
    public enum Selection { JOINTLY_APPROVED, FIELDED_AT_FORFEIT }

    /** Supply the absent skater's canonical position and skill from the game roster. */
    public record Target(int rating, String position) {
        public Target {
            requireRating(rating);
            position = Objects.requireNonNull(position).strip();
            if (!skaterPosition(position)) throw new IllegalArgumentException("Select a skater position");
        }
    }

    /** Eligibility includes opt-in and role. Supply current game, booking and time conflicts on every write. */
    public record Candidate(long accountId, Integer rating, String position, String league, boolean eligible, boolean conflict) {
        public Candidate {
            requireAccount(accountId);
            if (rating != null) requireRating(rating);
            position = position == null ? "" : position.strip();
        }
    }

    public record Invitation(UUID id, Target target) {
        public Invitation {
            Objects.requireNonNull(id);
            Objects.requireNonNull(target);
        }
    }

    public record State(Game game, boolean homeTeam, Set<Long> rosteredSkaters, Map<Long, Rsvp> attendance,
                        Map<Long, Invitation> invitations, Map<Long, Response> responses,
                        Map<Long, Decision> homeDecisions, Map<Long, Decision> awayDecisions,
                        Map<Long, Selection> selections, long version) {
        public State {
            Objects.requireNonNull(game);
            if (game.homeGmId() <= 0 || game.awayGmId() <= 0 || game.homeGmId() == game.awayGmId())
                throw new IllegalArgumentException("The two game teams need distinct GMs");
            if (version < 0) throw new IllegalArgumentException("Invalid attendance version");
            rosteredSkaters = Set.copyOf(rosteredSkaters);
            rosteredSkaters.forEach(PlayerCoverage::requireAccount);
            attendance = Map.copyOf(attendance);
            invitations = Map.copyOf(invitations);
            responses = Map.copyOf(responses);
            homeDecisions = Map.copyOf(homeDecisions);
            awayDecisions = Map.copyOf(awayDecisions);
            selections = Map.copyOf(selections);
            Attendance.validate(rosteredSkaters, attendance);
            for (var entry : invitations.entrySet()) {
                long id = entry.getKey();
                requireAccount(id);
                if (rosteredSkaters.contains(id) || !key(game, id).equals(entry.getValue().id()))
                    throw new IllegalArgumentException("Invitation does not match the game, team or recipient");
            }
            if (!invitations.keySet().containsAll(responses.keySet()))
                throw new IllegalArgumentException("Responses require an invitation");
            for (long id : homeDecisions.keySet()) requireInterest(responses, id);
            for (long id : awayDecisions.keySet()) requireInterest(responses, id);
            if (selections.values().stream().filter(value -> value == Selection.FIELDED_AT_FORFEIT).count() > 1)
                throw new IllegalArgumentException("Only one deliberate game forfeit can be recorded");
            for (var entry : selections.entrySet()) {
                long id = entry.getKey();
                requireInterest(responses, id);
                boolean jointlyApproved = agreed(homeDecisions, awayDecisions, id);
                if ((entry.getValue() == Selection.JOINTLY_APPROVED) != jointlyApproved)
                    throw new IllegalArgumentException("Selection must reflect both GMs' actual named decisions");
            }
        }

        private State next(Map<Long, Rsvp> rsvps, Map<Long, Invitation> invited, Map<Long, Response> interest,
                           Map<Long, Decision> home, Map<Long, Decision> away, Map<Long, Selection> selected) {
            return new State(game, homeTeam, rosteredSkaters, rsvps, invited, interest,
                    home, away, selected, Math.incrementExact(version));
        }
    }

    public static State create(Game game, boolean homeTeam, Collection<Member> roster) {
        Set<Long> skaters = Attendance.skaters(roster);
        return new State(game, homeTeam, skaters, Map.of(), Map.of(), Map.of(), Map.of(), Map.of(), Map.of(), 0);
    }

    /** Only explicit Going responses and distinct, confirmed game-only skaters count. */
    public static int going(State state) {
        var confirmed = state.selections().keySet().stream().map(id -> new Member(id, false)).toList();
        return Attendance.going(state.rosteredSkaters(), state.attendance(), confirmed);
    }

    public static State rsvp(State state, long actorId, Rsvp response, Instant now) {
        Map<Long, Rsvp> updated = Attendance.reply(state.rosteredSkaters(), state.attendance(), actorId,
                response, state.game().startsAt(), now);
        if (updated == state.attendance()) return state;
        return state.next(updated, state.invitations(), state.responses(),
                state.homeDecisions(), state.awayDecisions(), state.selections());
    }

    /** The caller enqueues one notice per newly added invitation in the same transaction as this change. */
    public static State invite(State state, long owningGm, Target target, Collection<Candidate> liveCandidates, Instant now) {
        requireOwner(state, owningGm);
        requireBeforeCutoff(state, now);
        Objects.requireNonNull(target);
        Map<Long, Invitation> invitations = new HashMap<>(state.invitations());
        for (Candidate candidate : accounts(liveCandidates).values()) {
            if (!state.rosteredSkaters().contains(candidate.accountId()) && matches(target, candidate)) {
                invitations.putIfAbsent(candidate.accountId(), new Invitation(key(state.game(), candidate.accountId()), target));
            }
        }
        if (invitations.size() == state.invitations().size()) return state;
        return state.next(state.attendance(), invitations, state.responses(),
                state.homeDecisions(), state.awayDecisions(), state.selections());
    }

    public static State respond(State state, long actorId, UUID invitationId, Response response,
                                Collection<Candidate> liveCandidates, Instant now) {
        Objects.requireNonNull(response);
        Invitation invitation = state.invitations().get(actorId);
        if (invitation == null || !invitation.id().equals(invitationId)) throw new IllegalStateException("Invitation is not yours");
        if (state.responses().get(actorId) == response) return state;
        requireBeforeCutoff(state, now);
        if (state.selections().containsKey(actorId)) throw new IllegalStateException("Skater already selected for the game");
        if (response == Response.INTERESTED) requireAvailable(state, actorId, liveCandidates);
        // A withdrawn or newly restated interest cannot carry forward an earlier named decision.
        Map<Long, Decision> home = new HashMap<>(state.homeDecisions());
        Map<Long, Decision> away = new HashMap<>(state.awayDecisions());
        home.remove(actorId);
        away.remove(actorId);
        return state.next(state.attendance(), state.invitations(), with(state.responses(), actorId, response),
                home, away, state.selections());
    }

    /** The second affirmative decision confirms exactly this volunteer under the caller's game-wide write lock. */
    public static State decide(State state, long gmId, long candidateId, Decision decision,
                               Collection<Candidate> liveCandidates, Instant now) {
        Objects.requireNonNull(decision);
        boolean isHomeGm = gmId == state.game().homeGmId();
        if (!isHomeGm && gmId != state.game().awayGmId()) throw new IllegalStateException("Only this game's two GMs decide");
        Map<Long, Decision> mine = isHomeGm ? state.homeDecisions() : state.awayDecisions();
        if (mine.get(candidateId) == decision) return state;
        requireOpenInterest(state, candidateId, now);
        if (decision == Decision.APPROVED) {
            requireShort(state);
            requireAvailable(state, candidateId, liveCandidates);
        }
        Map<Long, Decision> home = isHomeGm ? with(mine, candidateId, decision) : state.homeDecisions();
        Map<Long, Decision> away = isHomeGm ? state.awayDecisions() : with(mine, candidateId, decision);
        Map<Long, Selection> selected = state.selections();
        if (agreed(home, away, candidateId)) selected = with(selected, candidateId, Selection.JOINTLY_APPROVED);
        return state.next(state.attendance(), state.invitations(), state.responses(), home, away, selected);
    }

    /** Deliberately field a volunteer without agreement and mark this team as forfeiting. A denial alone does neither. */
    public static State fieldAtForfeit(State state, long owningGm, long candidateId, boolean confirmed,
                                       Collection<Candidate> liveCandidates, Instant now) {
        requireOwner(state, owningGm);
        if (!confirmed) throw new IllegalStateException("Explicit confirmation of the game forfeit is required");
        if (state.selections().get(candidateId) == Selection.FIELDED_AT_FORFEIT) return state;
        requireOpenInterest(state, candidateId, now);
        requireShort(state);
        requireAvailable(state, candidateId, liveCandidates);
        return state.next(state.attendance(), state.invitations(), state.responses(), state.homeDecisions(),
                state.awayDecisions(), with(state.selections(), candidateId, Selection.FIELDED_AT_FORFEIT));
    }

    public static boolean forfeited(State state) {
        return state.selections().containsValue(Selection.FIELDED_AT_FORFEIT);
    }

    private static void requireOpenInterest(State state, long accountId, Instant now) {
        requireBeforeCutoff(state, now);
        if (forfeited(state)) throw new IllegalStateException("Game forfeit already finalized");
        if (state.selections().containsKey(accountId)) throw new IllegalStateException("Skater already selected");
        if (state.responses().get(accountId) != Response.INTERESTED) throw new IllegalStateException("Skater must volunteer first");
    }

    private static void requireAvailable(State state, long accountId, Collection<Candidate> candidates) {
        Candidate candidate = accounts(candidates).get(accountId);
        if (candidate == null || !matches(state.invitations().get(accountId).target(), candidate))
            throw new IllegalStateException("Skater no longer matches or is unavailable for this game");
    }

    private static boolean matches(Target target, Candidate candidate) {
        return candidate.eligible() && !candidate.conflict() && candidate.rating() != null
                && candidate.rating() == target.rating() && target.position().equalsIgnoreCase(candidate.position());
    }

    private static Map<Long, Candidate> accounts(Collection<Candidate> candidates) {
        Map<Long, Candidate> map = new HashMap<>();
        for (Candidate candidate : candidates) {
            if (map.putIfAbsent(candidate.accountId(), candidate) != null)
                throw new IllegalArgumentException("Duplicate account in candidate snapshot");
        }
        return map;
    }

    private static void requireShort(State state) {
        if (going(state) >= REQUIRED_SKATERS) throw new IllegalStateException("Team already has seven or more going skaters");
    }

    private static void requireBeforeCutoff(State state, Instant now) {
        if (!now.isBefore(state.game().cutoff())) throw new IllegalStateException("Substitute cutoff has passed");
    }

    private static void requireOwner(State state, long actorId) {
        if (actorId != (state.homeTeam() ? state.game().homeGmId() : state.game().awayGmId()))
            throw new IllegalStateException("Only the affected team's GM can do this");
    }

    private static boolean agreed(Map<Long, Decision> home, Map<Long, Decision> away, long accountId) {
        return home.get(accountId) == Decision.APPROVED && away.get(accountId) == Decision.APPROVED;
    }

    private static void requireInterest(Map<Long, Response> responses, long accountId) {
        if (responses.get(accountId) != Response.INTERESTED) throw new IllegalArgumentException("GM decision needs named interest");
    }

    private static boolean skaterPosition(String position) {
        return !position.isBlank() && !Set.of("G", "GOALIE", "GOALTENDER", "GOALKEEPER")
                .contains(position.toUpperCase(java.util.Locale.ROOT));
    }

    private static void requireAccount(long id) {
        if (id <= 0) throw new IllegalArgumentException("Invalid account identifier");
    }

    private static void requireRating(int rating) {
        if (rating < 1 || rating > 10) throw new IllegalArgumentException("Skill rating must be between 1 and 10");
    }

    private static UUID key(Game game, long member) {
        String id = "skater/" + game.gameId() + "/" + game.teamId() + "/" + member;
        return UUID.nameUUIDFromBytes(id.getBytes(StandardCharsets.UTF_8));
    }

    private static <T> Map<Long, T> with(Map<Long, T> source, long id, T value) {
        Map<Long, T> copy = new HashMap<>(source);
        copy.put(id, value);
        return copy;
    }
}
