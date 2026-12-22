package com.obhl.gateway.substitutes;

import com.obhl.gateway.substitutes.PlayerCoverage.*;
import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Game;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.LongStream;

import static com.obhl.gateway.substitutes.PlayerCoverage.*;
import static org.junit.jupiter.api.Assertions.*;

class PlayerCoverageTest {
    private static final Instant NOW = Instant.parse("2026-12-15T22:00:00Z");
    private static final Instant CUTOFF = NOW.plusSeconds(3600);
    private static final long HOME = 10, AWAY = 11, COORDINATOR = 12;
    private static final long PAT = 50, JAMIE = 51, ERIN = 52;
    private static final Target DEFENSE = new Target(6, "Defense");
    private static final List<Candidate> POOL = List.of(
            new Candidate(PAT, 6, "Defense", "C", true, false),
            new Candidate(JAMIE, 6, "Defense", "B", true, false),
            new Candidate(ERIN, 6, "defense", "D", true, false));

    private static State fresh(long gameId, long teamId, boolean homeTeam) {
        List<Member> members = new ArrayList<>(LongStream.rangeClosed(1, 8).mapToObj(id -> new Member(id, false)).toList());
        members.add(new Member(9, true));
        return create(new Game(gameId, teamId, HOME, AWAY, COORDINATOR, CUTOFF.plusSeconds(600), CUTOFF), homeTeam, members);
    }

    private static State tally(int n) {
        State state = fresh(200, 300, true);
        for (long member = 1; member <= n; member++) state = rsvp(state, member, Rsvp.GOING, NOW);
        return state;
    }

    private static State interested(int n) {
        State state = invite(tally(n), HOME, DEFENSE, POOL, NOW);
        for (Candidate candidate : POOL) {
            long id = candidate.accountId();
            state = respond(state, id, state.invitations().get(id).id(), Response.INTERESTED, POOL, NOW);
        }
        return state;
    }

    private static State vote(State state, long actor, long who, Decision decision) {
        return decide(state, actor, who, decision, POOL, NOW);
    }

    @Test
    void tracksOnlyOwnRosteredSkatersGoingAndDistinguishesOutFromNoResponse() {
        State none = fresh(200, 300, true);
        assertEquals(0, going(none));
        assertFalse(none.attendance().containsKey(1L));
        State marked = rsvp(none, 1, Rsvp.OUT, NOW);
        assertEquals(Rsvp.OUT, marked.attendance().get(1L));
        assertEquals(0, going(marked));
        State attending = rsvp(marked, 1, Rsvp.GOING, NOW);
        assertSame(attending, rsvp(attending, 1, Rsvp.GOING, NOW));
        assertEquals(1, going(attending));
        assertEquals(0, going(rsvp(attending, 1, Rsvp.OUT, NOW)));
        assertThrows(IllegalStateException.class, () -> rsvp(none, 9, Rsvp.GOING, NOW)); // rostered goalie
        assertThrows(IllegalStateException.class, () -> rsvp(none, PAT, Rsvp.GOING, NOW));
        assertEquals(0, going(fresh(201, 300, true)));
        assertEquals(0, going(fresh(200, 301, false)));
    }

    @Test
    void formerSkatersSavedGoingDoesNotBlockARequiredSub() {
        State saved = interested(7);
        // Skater 7 left after replying. The two GMs now have six current skaters going.
        State current = new State(saved.game(), saved.homeTeam(), Set.of(1L, 2L, 3L, 4L, 5L, 6L, 8L),
                saved.attendance(), saved.invitations(), saved.responses(), saved.homeDecisions(),
                saved.awayDecisions(), saved.selections(), saved.version());
        assertEquals(Rsvp.GOING, current.attendance().get(7L));
        assertEquals(6, going(current));
        assertThrows(IllegalStateException.class, () -> rsvp(current, 7, Rsvp.OUT, NOW));

        State homeApproved = vote(current, HOME, PAT, Decision.APPROVED);
        assertTrue(homeApproved.selections().isEmpty());
        State bothApproved = vote(homeApproved, AWAY, PAT, Decision.APPROVED);
        assertEquals(Selection.JOINTLY_APPROVED, bothApproved.selections().get(PAT));
        assertEquals(7, going(bothApproved));
    }

    @Test
    void invitesAllExactRatingPositionMatchesAcrossLeaguesAtAnyCountAndOnlyOnce() {
        List<Candidate> many = new ArrayList<>(POOL);
        many.add(new Candidate(53, 5, "Defense", "C", true, false));
        many.add(new Candidate(54, 6, "Forward", "C", true, false));
        many.add(new Candidate(55, 6, "Defense", "C", false, false));
        many.add(new Candidate(56, 6, "Defense", "C", true, true));
        many.add(new Candidate(57, null, "Defense", "C", true, false));
        many.add(new Candidate(58, 6, "Goalie", "C", true, false));
        many.add(new Candidate(1, 6, "Defense", "C", true, false)); // team's own skater
        State seven = tally(7);
        State opened = invite(seven, HOME, DEFENSE, many, NOW);
        assertEquals(Set.of(PAT, JAMIE, ERIN), opened.invitations().keySet());
        assertSame(opened, invite(opened, HOME, DEFENSE, many, NOW));
        assertThrows(IllegalStateException.class, () -> invite(seven, AWAY, DEFENSE, many, NOW));
        assertThrows(IllegalArgumentException.class, () -> new Target(6, "Goalie"));
        State other = invite(fresh(200, 301, false), AWAY, DEFENSE, many, NOW);
        assertNotEquals(opened.invitations().get(PAT).id(), other.invitations().get(PAT).id());
        State otherGame = invite(fresh(201, 300, true), HOME, DEFENSE, many, NOW);
        assertNotEquals(opened.invitations().get(PAT).id(), otherGame.invitations().get(PAT).id());
    }

    @Test
    void interestIsPersonalFirstAndSeparateFromApprovalsAndSeats() {
        State invited = invite(tally(6), HOME, DEFENSE, POOL, NOW);
        assertThrows(IllegalStateException.class, () -> vote(invited, HOME, PAT, Decision.APPROVED));
        assertThrows(IllegalStateException.class, () -> vote(invited, AWAY, PAT, Decision.DENIED));
        assertThrows(IllegalStateException.class, () -> respond(invited, JAMIE, invited.invitations().get(PAT).id(),
                Response.INTERESTED, POOL, NOW));
        State yes = respond(invited, PAT, invited.invitations().get(PAT).id(), Response.INTERESTED, POOL, NOW);
        assertSame(yes, respond(yes, PAT, invited.invitations().get(PAT).id(), Response.INTERESTED, POOL, NOW));
        assertEquals(6, going(yes));
        assertTrue(yes.selections().isEmpty());
        State one = vote(yes, HOME, PAT, Decision.APPROVED);
        State pass = respond(one, PAT, invited.invitations().get(PAT).id(), Response.PASS, List.of(), NOW);
        assertTrue(pass.homeDecisions().isEmpty());
        assertThrows(IllegalStateException.class, () -> vote(pass, AWAY, PAT, Decision.APPROVED));
        State again = respond(pass, PAT, invited.invitations().get(PAT).id(), Response.INTERESTED, POOL, NOW);
        assertTrue(vote(again, AWAY, PAT, Decision.APPROVED).selections().isEmpty());
    }

    @Test
    void votesMustNameSameInterestedSkaterAndCannotCrossGameTeams() {
        State interested = interested(6);
        State split = vote(vote(interested, HOME, PAT, Decision.APPROVED), AWAY, JAMIE, Decision.APPROVED);
        assertTrue(split.selections().isEmpty());
        assertThrows(IllegalStateException.class, () -> vote(split, COORDINATOR, PAT, Decision.APPROVED));
        State filled = vote(split, AWAY, PAT, Decision.APPROVED);
        assertEquals(Map.of(PAT, Selection.JOINTLY_APPROVED), filled.selections());
        assertEquals(7, going(filled));
        assertFalse(forfeited(filled));
        assertSame(filled, vote(filled, AWAY, PAT, Decision.APPROVED));
        assertThrows(IllegalStateException.class, () -> vote(filled, HOME, JAMIE, Decision.APPROVED));
        assertThrows(IllegalStateException.class, () -> rsvp(filled, PAT, Rsvp.GOING, NOW));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(filled, HOME, PAT, true, POOL, NOW));
    }

    @Test
    void severalVolunteersFillFiveToSevenAndFurtherGmDecisionsCannotAddAnEighth() {
        State five = interested(5);
        State first = vote(vote(five, AWAY, PAT, Decision.APPROVED), HOME, PAT, Decision.APPROVED);
        State second = vote(vote(first, HOME, JAMIE, Decision.APPROVED), AWAY, JAMIE, Decision.APPROVED);
        assertEquals(7, going(second));
        assertEquals(Set.of(PAT, JAMIE), second.selections().keySet());
        assertThrows(IllegalStateException.class, () -> vote(second, HOME, ERIN, Decision.APPROVED));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(second, HOME, ERIN, true, POOL, NOW));
        assertSame(second, vote(second, HOME, PAT, Decision.APPROVED));
        // A rostered skater returning after a confirmed agreement keeps their own attendance rights.
        assertEquals(8, going(rsvp(second, 6, Rsvp.GOING, NOW)));
    }

    @Test
    void rechecksAttendanceSkillPositionOptInAndConflictsBeforeSecondGmDecisionOrForfeit() {
        State one = vote(interested(6), HOME, PAT, Decision.APPROVED);
        State full = rsvp(one, 7, Rsvp.GOING, NOW);
        assertThrows(IllegalStateException.class, () -> vote(full, AWAY, PAT, Decision.APPROVED));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(full, HOME, PAT, true, POOL, NOW));
        for (Candidate changed : List.of(
                new Candidate(PAT, 5, "Defense", "C", true, false),
                new Candidate(PAT, 6, "Forward", "C", true, false),
                new Candidate(PAT, 6, "Defense", "C", false, false),
                new Candidate(PAT, 6, "Defense", "C", true, true))) {
            List<Candidate> current = List.of(changed);
            assertThrows(IllegalStateException.class, () -> decide(one, AWAY, PAT, Decision.APPROVED, current, NOW));
            assertThrows(IllegalStateException.class, () -> fieldAtForfeit(one, HOME, PAT, true, current, NOW));
        }
        assertThrows(IllegalStateException.class, () -> decide(one, AWAY, PAT, Decision.APPROVED, List.of(), NOW));
        State availableAgain = rsvp(full, 7, Rsvp.OUT, NOW);
        assertEquals(7, going(vote(availableAgain, AWAY, PAT, Decision.APPROVED)));
    }

    @Test
    void denialOrSilenceDoesNotForfeitOrSelectAndOrdinaryApprovalCannotOverrideANamedDenial() {
        State pending = interested(6);
        assertFalse(forfeited(pending));
        assertTrue(pending.selections().isEmpty());
        State denied = vote(vote(pending, AWAY, PAT, Decision.DENIED), HOME, PAT, Decision.APPROVED);
        assertEquals(6, going(denied));
        assertFalse(forfeited(denied));
        assertTrue(denied.selections().isEmpty());
        assertSame(denied, vote(denied, AWAY, PAT, Decision.DENIED));
        State agreedInstead = vote(denied, AWAY, PAT, Decision.APPROVED);
        assertEquals(Selection.JOINTLY_APPROVED, agreedInstead.selections().get(PAT));
        assertFalse(forfeited(agreedInstead));
    }

    @Test
    void deliberateForfeitRequiresOwningGmConfirmationInterestAndAvailableSeat() {
        State invited = invite(tally(5), HOME, DEFENSE, POOL, NOW);
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(invited, HOME, PAT, true, POOL, NOW));
        State denied = vote(interested(5), AWAY, PAT, Decision.DENIED);
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(denied, HOME, PAT, false, POOL, NOW));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(denied, AWAY, PAT, true, POOL, NOW));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(denied, COORDINATOR, PAT, true, POOL, NOW));
        State forfeit = fieldAtForfeit(denied, HOME, PAT, true, POOL, NOW);
        assertTrue(forfeited(forfeit));
        assertEquals(Map.of(PAT, Selection.FIELDED_AT_FORFEIT), forfeit.selections());
        assertEquals(6, going(forfeit));
        assertSame(forfeit, fieldAtForfeit(forfeit, HOME, PAT, true, List.of(), NOW));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(forfeit, HOME, JAMIE, true, POOL, NOW));
        assertThrows(IllegalStateException.class, () -> vote(forfeit, AWAY, PAT, Decision.APPROVED));
        State away = invite(fresh(200, 301, false), AWAY, DEFENSE, POOL, NOW);
        State awayInterested = respond(away, JAMIE, away.invitations().get(JAMIE).id(), Response.INTERESTED, POOL, NOW);
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(awayInterested, HOME, JAMIE, true, POOL, NOW));
        assertTrue(forfeited(fieldAtForfeit(awayInterested, AWAY, JAMIE, true, POOL, NOW)));
    }

    @Test
    void cutoffBlocksPlacementAndGameStartBlocksFreshRsvps() {
        State pending = interested(6);
        assertThrows(IllegalStateException.class, () -> decide(pending, HOME, PAT, Decision.APPROVED, POOL, CUTOFF));
        assertThrows(IllegalStateException.class, () -> fieldAtForfeit(pending, HOME, PAT, true, POOL, CUTOFF));
        assertThrows(IllegalStateException.class, () -> invite(pending, HOME, DEFENSE, POOL, CUTOFF));
        assertThrows(IllegalStateException.class, () -> rsvp(pending, 7, Rsvp.GOING, pending.game().startsAt()));
    }

    @Test
    void disallowsAmbiguousGameAndPerTeamRosterInputs() {
        Game same = new Game(1, 2, HOME, HOME, COORDINATOR, CUTOFF.plusSeconds(600), CUTOFF);
        assertThrows(IllegalArgumentException.class, () -> create(same, true, List.of()));
        assertThrows(IllegalArgumentException.class, () -> create(tally(1).game(), true,
                List.of(new Member(1, true), new Member(1, false))));
        assertThrows(IllegalArgumentException.class, () -> invite(tally(1), HOME, DEFENSE,
                List.of(POOL.get(0), POOL.get(0)), NOW));
        assertThrows(UnsupportedOperationException.class, () -> tally(1).attendance().clear());
    }
}
