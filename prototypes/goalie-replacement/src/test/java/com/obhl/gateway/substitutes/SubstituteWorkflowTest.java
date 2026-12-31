package com.obhl.gateway.substitutes;

import com.obhl.gateway.substitutes.SubstituteWorkflow.Candidate;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Game;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Kind;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Phase;
import com.obhl.gateway.substitutes.SubstituteWorkflow.State;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static com.obhl.gateway.substitutes.SubstituteWorkflow.*;
import static org.junit.jupiter.api.Assertions.*;

class SubstituteWorkflowTest {
    private static final Instant NOW = Instant.parse("2026-12-14T20:00:00Z");
    private static final Instant CUTOFF = NOW.plus(Duration.ofHours(2));
    private static final Duration WINDOW = Duration.ofMinutes(10);
    private static final UUID REQUEST = UUID.fromString("00000000-0000-0000-0000-000000000001");
    private static final long HOME_GM = 11, AWAY_GM = 22, COORDINATOR = 33;
    private static final Game GAME = new Game(101, 202, HOME_GM, AWAY_GM, COORDINATOR, CUTOFF.plusSeconds(300), CUTOFF);
    private static final List<Candidate> POOL = List.of(
            new Candidate(41, 7, "Lower", true, false),
            new Candidate(42, 6, "Higher", true, false),
            new Candidate(43, 8, "Home league", true, false));
    private static final Set<Long> IDS = Set.of(41L, 42L, 43L);

    private State empty(Kind kind) {
        return open(REQUEST, kind, GAME, 7, "Home league", NOW);
    }

    private State shortlist() {
        return release(empty(Kind.GOALIE), COORDINATOR, IDS, NOW);
    }

    private State offered() {
        return advance(shortlist(), POOL, WINDOW, NOW);
    }

    @Test
    void ranksByDistanceBeforeLeagueAndIncludesCandidatesFromBothDirections() {
        List<Candidate> candidates = new ArrayList<>(POOL);
        candidates.add(new Candidate(40, null, "Home league", true, false));
        candidates.add(new Candidate(44, 6, "Lower", true, false));
        candidates.add(new Candidate(45, 7, "Home league", false, false));
        candidates.add(new Candidate(46, 7, "Home league", true, true));
        assertEquals(List.of(41L,43L,42L,44L,40L),
                rank(candidates, 7, "  HOME league ").stream().map(Candidate::accountId).toList());
        assertEquals(List.of(41L,42L,43L,44L,40L),
                rank(candidates, 7, null).stream().map(Candidate::accountId).toList());
    }

    @Test
    void skaterVacanciesCannotUseTheSequentialGoalieWorkflow() {
        assertThrows(IllegalArgumentException.class, () -> empty(Kind.PLAYER));
    }

    @Test
    void goalieRequiresCoordinatorAndAdvancesWithoutEitherGm() {
        State goalie = empty(Kind.GOALIE);
        assertSame(goalie, advance(goalie, POOL, WINDOW, NOW));
        assertThrows(IllegalStateException.class, () -> release(goalie, HOME_GM, IDS, NOW));
        State released = release(goalie, COORDINATOR, Set.of(42L, 41L), NOW);
        State first = advance(released, POOL, WINDOW, NOW);
        assertEquals(41, first.offer().accountId());
        assertThrows(IllegalStateException.class, () -> revoke(first, AWAY_GM, first.offer().id(), POOL, WINDOW, NOW));
        State next = respond(first, 41, first.offer().id(), false, POOL, WINDOW, NOW);
        assertEquals(42, next.offer().accountId());
        State filled = respond(next, 42, next.offer().id(), true, POOL, WINDOW, NOW);
        assertEquals(new Assignment(101, 202, Kind.GOALIE, 42, next.offer().id()), filled.assignment());
        assertTrue(filled.homeApprovals().isEmpty() && filled.awayApprovals().isEmpty());
    }

    @Test
    void offerCannotBeClaimedByAnotherActorOrReplayedAndFilledStateIsTerminal() {
        State offer = offered();
        assertThrows(IllegalStateException.class, () -> respond(offer, 42, offer.offer().id(), true, POOL, WINDOW, NOW));
        assertThrows(IllegalStateException.class, () -> respond(offer, 41, REQUEST, true, POOL, WINDOW, NOW));
        State next = respond(offer, 41, offer.offer().id(), false, POOL, WINDOW, NOW);
        assertNotEquals(offer.offer().id(), next.offer().id());
        assertThrows(IllegalStateException.class, () -> respond(next, 41, offer.offer().id(), true, POOL, WINDOW, NOW));
        assertThrows(IllegalStateException.class, () -> respond(next, 41, next.offer().id(), true, POOL, WINDOW, NOW));
        State filled = respond(next, 43, next.offer().id(), true, POOL, WINDOW, NOW);
        assertEquals(Phase.FILLED, filled.phase());
        assertEquals(new Assignment(101, 202, Kind.GOALIE, 43, next.offer().id()), filled.assignment());
        assertNull(filled.offer());
        assertSame(filled, advance(filled, List.of(), WINDOW, GAME.startsAt()));
        assertThrows(IllegalStateException.class, () -> close(filled, COORDINATOR, NOW));
        assertThrows(IllegalStateException.class, () -> respond(filled, 43, next.offer().id(), true, POOL, WINDOW, NOW));
    }

    @Test
    void expirationRetiresOneOfferAndOffersNeverExtendWhenPolled() {
        State first = offered();
        Instant deadline = NOW.plus(WINDOW);
        assertEquals(deadline, first.offer().expiresAt());
        assertSame(first, advance(first, POOL, WINDOW, deadline.minusNanos(1)));
        assertThrows(IllegalStateException.class, () -> respond(first, 41, first.offer().id(), true, POOL, WINDOW, deadline));
        assertThrows(IllegalStateException.class, () -> revoke(first, COORDINATOR, first.offer().id(), POOL, WINDOW, deadline));
        State next = advance(first, POOL, WINDOW, deadline);
        assertEquals(43, next.offer().accountId());
        assertEquals(Set.of(41L, 43L), next.attempted());
        assertEquals(deadline.plus(WINDOW), next.offer().expiresAt());
        assertEquals(first.version() + 1, next.version());
    }

    @Test
    void withdrawingCoordinatorReleaseInvalidatesOfferEvenIfTheNameIsLaterReleased() {
        State first = offered();
        State withdrawn = release(first, COORDINATOR, Set.of(42L, 43L), NOW);
        assertNull(withdrawn.offer());
        assertEquals(Phase.OPEN, withdrawn.phase());
        State restored = release(withdrawn, COORDINATOR, IDS, NOW);
        State next = advance(restored, POOL, WINDOW, NOW);
        assertEquals(43, next.offer().accountId());
        assertThrows(IllegalStateException.class, () -> respond(next, 41, first.offer().id(), true, POOL, WINDOW, NOW));
    }

    @Test
    void liveEligibilityAndScheduleConflictAreRecheckedOnOfferAndAcceptance() {
        State approved = shortlist();
        List<Candidate> available = List.of(
                new Candidate(41, 7, "Lower", false, false), new Candidate(43, 8, "Home league", true, true), POOL.get(1));
        State offer = advance(approved, available, WINDOW, NOW);
        assertEquals(42, offer.offer().accountId());
        for (List<Candidate> changed : List.of(
                List.of(new Candidate(42, 6, "Higher", true, true), POOL.get(0)),
                List.of(new Candidate(42, 6, "Higher", false, false), POOL.get(0)), List.of(POOL.get(0)))) {
            assertThrows(IllegalStateException.class, () -> respond(offer, 42, offer.offer().id(), true, changed, WINDOW, NOW));
            assertEquals(41, advance(offer, changed, WINDOW, NOW).offer().accountId());
        }
    }

    @Test
    void revokeSkipsAttemptedCandidatesAndExhaustionWaitsForNewNames() {
        State first = offered();
        assertThrows(IllegalStateException.class, () -> revoke(first, 999, first.offer().id(), POOL, WINDOW, NOW));
        State second = revoke(first, COORDINATOR, first.offer().id(), POOL, WINDOW, NOW);
        assertThrows(IllegalStateException.class, () -> revoke(second, COORDINATOR, first.offer().id(), POOL, WINDOW, NOW));
        State third = respond(second, 43, second.offer().id(), false, POOL, WINDOW, NOW);
        assertEquals(42, third.offer().accountId());
        State exhausted = advance(third, POOL, WINDOW, third.offer().expiresAt());
        assertEquals(Phase.OPEN, exhausted.phase());
        assertEquals(IDS, exhausted.attempted());
        assertSame(exhausted, advance(exhausted, POOL, WINDOW, NOW.plus(WINDOW)));
    }

    @Test
    void cutoffClampsLastOfferAndBlocksEveryLateResponseAndApproval() {
        Instant lastMoment = CUTOFF.minusSeconds(1);
        State last = advance(shortlist(), POOL, WINDOW, lastMoment);
        assertEquals(CUTOFF, last.offer().expiresAt());
        for (Instant late : List.of(CUTOFF, CUTOFF.plusSeconds(1), GAME.startsAt())) {
            assertThrows(IllegalStateException.class, () -> open(REQUEST, Kind.GOALIE, GAME, 7, "", late));
            assertThrows(IllegalStateException.class, () -> release(last, COORDINATOR, IDS, late));
            assertThrows(IllegalStateException.class, () -> respond(last, 41, last.offer().id(), true, POOL, WINDOW, late));
            State expired = advance(last, POOL, WINDOW, late);
            assertEquals(Phase.CLOSED, expired.phase());
            assertNull(expired.offer());
            assertNull(expired.assignment());
        }
        assertThrows(IllegalArgumentException.class, () -> new Game(1, 2, 3, 4, 5, NOW, NOW));
    }

    @Test
    void closedRequestIsTerminalAndOffersAreScopedToARequest() {
        State offer = offered();
        assertThrows(IllegalStateException.class, () -> close(offer, HOME_GM, NOW));
        State closed = close(offer, COORDINATOR, NOW);
        assertNull(closed.offer());
        assertSame(closed, advance(closed, POOL, WINDOW, NOW));
        assertThrows(IllegalStateException.class, () -> respond(closed, 41, offer.offer().id(), true, POOL, WINDOW, NOW));
        State separate = open(UUID.fromString("00000000-0000-0000-0000-000000000002"), Kind.GOALIE, GAME, 7, "", NOW);
        separate = release(separate, COORDINATOR, IDS, NOW);
        assertNotEquals(offer.offer().id(), advance(separate, POOL, WINDOW, NOW).offer().id());
    }

    @Test
    void approvalSnapshotsAreImmutableAndConflictingRosterRowsAreRejected() {
        Set<Long> names = new HashSet<>(IDS);
        State signed = release(empty(Kind.GOALIE), COORDINATOR, names, NOW);
        names.clear();
        assertEquals(IDS, signed.goalieRelease());
        assertThrows(UnsupportedOperationException.class, () -> signed.goalieRelease().clear());
        assertThrows(IllegalArgumentException.class, () -> rank(List.of(POOL.get(0), POOL.get(0)), 7, "A"));
        assertThrows(IllegalArgumentException.class, () -> advance(shortlist(), POOL, Duration.ZERO, NOW));
        assertThrows(IllegalArgumentException.class, () -> open(REQUEST, Kind.GOALIE, GAME, 11, "", NOW));
    }
}
