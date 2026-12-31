package com.obhl.gateway.substitutes;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/** Sequential goalie callouts for a single game. Skater attendance and placement use PlayerCoverage. */
public final class SubstituteWorkflow {
    private SubstituteWorkflow() {}

    public enum Kind { PLAYER, GOALIE }
    public enum Phase { OPEN, OFFERED, FILLED, CLOSED }

    public record Game(long gameId, long teamId, long homeGmId, long awayGmId, long coordinatorId,
                       Instant startsAt, Instant cutoff) {
        public Game {
            if (gameId <= 0 || teamId <= 0 || homeGmId < 0 || awayGmId < 0 || coordinatorId < 0)
                throw new IllegalArgumentException("Invalid game or participant identifier");
            if (!Objects.requireNonNull(cutoff).isBefore(Objects.requireNonNull(startsAt)))
                throw new IllegalArgumentException("Cutoff must be before game start");
        }
    }

    /** Eligibility includes opt-in, registration, role and availability. Conflict includes overlapping assignments. */
    public record Candidate(long accountId, Integer rating, String league, boolean eligible, boolean conflict) {
        public Candidate {
            if (accountId <= 0) throw new IllegalArgumentException("Invalid account identifier");
            if (rating != null) validateRating(rating);
            league = normalizeLeague(league);
        }
    }

    public record Offer(UUID id, long accountId, Instant expiresAt) {
        public Offer {
            Objects.requireNonNull(id);
            Objects.requireNonNull(expiresAt);
            if (accountId <= 0) throw new IllegalArgumentException("Invalid offer recipient");
        }
    }

    public record Assignment(long gameId, long teamId, Kind kind, long accountId, UUID offerId) {}

    public record State(UUID requestId, Kind kind, Game game, int targetRating, String targetLeague,
                        long version, Phase phase, Set<Long> homeApprovals, Set<Long> awayApprovals,
                        Set<Long> goalieRelease, Set<Long> attempted, Offer offer, Assignment assignment) {
        public State {
            Objects.requireNonNull(requestId);
            Objects.requireNonNull(kind);
            Objects.requireNonNull(game);
            Objects.requireNonNull(phase);
            validateRating(targetRating);
            targetLeague = normalizeLeague(targetLeague);
            homeApprovals = checkedIds(homeApprovals);
            awayApprovals = checkedIds(awayApprovals);
            goalieRelease = checkedIds(goalieRelease);
            attempted = checkedIds(attempted);
            if (version < 0 || (phase == Phase.OFFERED) != (offer != null)
                    || (phase == Phase.FILLED) != (assignment != null))
                throw new IllegalArgumentException("Invalid request state");
            // The empty legacy GM fields remain in the persisted goalie snapshot shape.
            if (kind != Kind.GOALIE || game.coordinatorId() == 0 || !homeApprovals.isEmpty() || !awayApprovals.isEmpty())
                throw new IllegalArgumentException("Sequential goalie callouts require a goalie coordinator");
            if (offer != null && (!attempted.contains(offer.accountId()) || offer.expiresAt().isAfter(game.cutoff())
                    || !goalieRelease.contains(offer.accountId())))
                throw new IllegalArgumentException("Active offer must have an approved, attempted recipient before cutoff");
            if (assignment != null && (assignment.gameId() != game.gameId() || assignment.teamId() != game.teamId()
                    || assignment.kind() != kind || assignment.offerId() == null || !attempted.contains(assignment.accountId())
                    || !goalieRelease.contains(assignment.accountId())))
                throw new IllegalArgumentException("Assignment must match the approved game vacancy");
        }

        private State next(Phase nextPhase, Set<Long> home, Set<Long> away, Set<Long> released,
                           Set<Long> contacted, Offer current, Assignment filled) {
            return new State(requestId, kind, game, targetRating, targetLeague, Math.incrementExact(version),
                    nextPhase, home, away, released, contacted, current, filled);
        }

        private State move(Phase nextPhase, Set<Long> contacted, Offer current, Assignment filled) {
            return next(nextPhase, homeApprovals, awayApprovals, goalieRelease, contacted, current, filled);
        }

        private boolean approved(long accountId) {
            return goalieRelease.contains(accountId);
        }
    }

    public static State open(UUID requestId, Kind kind, Game game, int targetRating, String targetLeague, Instant now) {
        requireTime(game, now);
        return new State(requestId, kind, game, targetRating, targetLeague,
                0, Phase.OPEN, Set.of(), Set.of(), Set.of(), Set.of(), null, null);
    }

    /** Replaces the coordinator's named goalie pool. No GM approvals apply to a goalie vacancy. */
    public static State release(State state, long coordinatorId, Set<Long> namedCandidates, Instant now) {
        requireMutable(state, now);
        if (state.kind() != Kind.GOALIE || coordinatorId != state.game().coordinatorId())
            throw new IllegalStateException("Only this game's goalie coordinator can release its goalie shortlist");
        Set<Long> released = checkedIds(namedCandidates);
        if (state.goalieRelease().equals(released)) return state;
        Offer offer = state.offer();
        if (offer != null && !released.contains(offer.accountId())) offer = null;
        return state.next(offer == null ? Phase.OPEN : Phase.OFFERED, Set.of(), Set.of(), released, state.attempted(), offer, null);
    }

    /** Rating distance wins across all leagues. Same league breaks a rating tie. Account ID gives stable final ordering. */
    public static List<Candidate> rank(Collection<Candidate> candidates, int targetRating, String targetLeague) {
        validateRating(targetRating);
        String league = normalizeLeague(targetLeague);
        return roster(candidates).values().stream().filter(SubstituteWorkflow::available)
                .sorted(Comparator.comparingInt((Candidate candidate) -> candidate.rating() == null
                                ? Integer.MAX_VALUE : Math.abs(candidate.rating() - targetRating))
                        .thenComparing(candidate -> league.isEmpty() || !league.equalsIgnoreCase(candidate.league()))
                        .thenComparingLong(Candidate::accountId))
                .toList();
    }

    /** Poll/tick safely. An existing valid offer keeps its original deadline. */
    public static State advance(State state, Collection<Candidate> liveCandidates, Duration offerWindow, Instant now) {
        Objects.requireNonNull(now);
        if (state.phase() == Phase.FILLED || state.phase() == Phase.CLOSED) return state;
        if (!now.isBefore(state.game().cutoff())) return state.move(Phase.CLOSED, state.attempted(), null, null);
        List<Candidate> ranked = rank(liveCandidates, state.targetRating(), state.targetLeague());
        validateWindow(offerWindow);
        Offer current = state.offer();
        if (current != null && now.isBefore(current.expiresAt())
                && ranked.stream().anyMatch(candidate -> candidate.accountId() == current.accountId()))
            return state;
        return selectNext(state, ranked, offerWindow, now);
    }

    /** The offer identifier is a correlation key. Only the matching authenticated recipient can use it. */
    public static State respond(State state, long accountId, UUID offerId, boolean accept,
                                Collection<Candidate> liveCandidates, Duration offerWindow, Instant now) {
        requireMutable(state, now);
        Offer active = requireOffer(state, offerId, now);
        if (active.accountId() != accountId) throw new IllegalStateException("Offer belongs to another recipient");
        List<Candidate> ranked = rank(liveCandidates, state.targetRating(), state.targetLeague());
        validateWindow(offerWindow);
        if (!accept) return selectNext(state, ranked, offerWindow, now);
        if (!state.approved(accountId) || ranked.stream().noneMatch(candidate -> candidate.accountId() == accountId))
            throw new IllegalStateException("Recipient is no longer approved and available for this game");
        Assignment assignment = new Assignment(state.game().gameId(), state.game().teamId(), state.kind(), accountId, offerId);
        return state.move(Phase.FILLED, state.attempted(), null, assignment);
    }

    public static State revoke(State state, long actorId, UUID offerId,
                               Collection<Candidate> liveCandidates, Duration offerWindow, Instant now) {
        requireMutable(state, now);
        requireManager(state, actorId);
        requireOffer(state, offerId, now);
        validateWindow(offerWindow);
        return selectNext(state, rank(liveCandidates, state.targetRating(), state.targetLeague()), offerWindow, now);
    }

    public static State close(State state, long actorId, Instant now) {
        Objects.requireNonNull(now);
        requireManager(state, actorId);
        if (state.phase() == Phase.FILLED) throw new IllegalStateException("Assignment already finalized");
        if (state.phase() == Phase.CLOSED) return state;
        return state.move(Phase.CLOSED, state.attempted(), null, null);
    }

    private static State selectNext(State state, List<Candidate> ranked, Duration offerWindow, Instant now) {
        for (Candidate candidate : ranked) {
            long recipient = candidate.accountId();
            if (!state.approved(recipient) || state.attempted().contains(recipient)) continue;
            Set<Long> contacted = new HashSet<>(state.attempted());
            contacted.add(recipient);
            // Each request can offer a given account only once. Delivery retries can reuse this stable key.
            String key = state.requestId() + "/" + recipient;
            UUID offerId = UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8));
            Duration remaining = Duration.between(now, state.game().cutoff());
            Instant expires = offerWindow.compareTo(remaining) >= 0 ? state.game().cutoff() : now.plus(offerWindow);
            return state.move(Phase.OFFERED, contacted, new Offer(offerId, recipient, expires), null);
        }
        return state.offer() == null ? state : state.move(Phase.OPEN, state.attempted(), null, null);
    }

    private static Offer requireOffer(State state, UUID offerId, Instant now) {
        if (state.offer() == null || !state.offer().id().equals(offerId))
            throw new IllegalStateException("Offer is no longer active");
        if (!now.isBefore(state.offer().expiresAt())) throw new IllegalStateException("Offer has expired");
        return state.offer();
    }

    private static void requireManager(State state, long actorId) {
        if (actorId != state.game().coordinatorId()) throw new IllegalStateException("Only the goalie coordinator can manage this request");
    }

    private static void requireMutable(State state, Instant now) {
        requireTime(state.game(), now);
        if (state.phase() == Phase.FILLED || state.phase() == Phase.CLOSED)
            throw new IllegalStateException("Request has finished");
    }

    private static void requireTime(Game game, Instant now) {
        if (!Objects.requireNonNull(now).isBefore(game.cutoff())) throw new IllegalStateException("Game cutoff has passed");
    }

    private static void validateWindow(Duration window) {
        if (Objects.requireNonNull(window).isZero() || window.isNegative())
            throw new IllegalArgumentException("Offer window must be positive");
    }

    private static Map<Long, Candidate> roster(Collection<Candidate> candidates) {
        Map<Long, Candidate> byAccount = new HashMap<>();
        for (Candidate candidate : candidates) {
            if (byAccount.putIfAbsent(candidate.accountId(), candidate) != null)
                throw new IllegalArgumentException("Duplicate candidate account in roster snapshot");
        }
        return byAccount;
    }

    private static boolean available(Candidate candidate) {
        return candidate.eligible() && !candidate.conflict();
    }

    private static void validateRating(int rating) {
        if (rating < 1 || rating > 10) throw new IllegalArgumentException("Rating must be between 1 and 10");
    }

    private static String normalizeLeague(String league) {
        return league == null ? "" : league.strip();
    }

    private static Set<Long> checkedIds(Set<Long> ids) {
        Set<Long> copy = Set.copyOf(ids);
        if (copy.stream().anyMatch(id -> id <= 0)) throw new IllegalArgumentException("Invalid account identifier");
        return copy;
    }
}
