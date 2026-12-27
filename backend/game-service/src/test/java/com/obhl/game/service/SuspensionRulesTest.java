package com.obhl.game.service;

import static com.obhl.game.service.SuspensionRules.Reason.*;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;

import com.obhl.game.service.SuspensionRules.Outcome;
import com.obhl.game.service.SuspensionRules.Penalized;
import com.obhl.game.service.SuspensionRules.Penalty;
import com.obhl.game.service.SuspensionRules.Reason;

/** League Rules 15, clause by clause. */
class SuspensionRulesTest {

    private static final Penalty MINOR = new Penalty("Tripping", 3);
    private static final Penalty MISCONDUCT = new Penalty("Misconduct", 10);
    private static final Penalty GAME = new Penalty("Game Misconduct", 10);
    private static final Penalty MATCH = new Penalty("Match Penalty", 5);
    private static final Penalty FIGHT = new Penalty("Fighting", 6);

    @Test
    void c_threeInAGameCostTheNextOne() {
        assertNone(only(MINOR, MINOR));
        assertCost(only(MINOR, MINOR, MINOR), THREE_PENALTIES, 1);
        assertCost(only(MINOR, MINOR, MISCONDUCT), THREE_PENALTIES, 1);
    }

    @Test
    void c_aGameMisconductIsNotOneOfTheThree() {
        assertCost(only(MINOR, MINOR, GAME), GAME_MISCONDUCT, 2);
        // So it does not make the next three in a game a repeat offence.
        List<Outcome> season = season(game(MINOR, MINOR, GAME), clean(), clean(), game(MINOR, MINOR, MINOR));
        assertCost(season.get(3), THREE_PENALTIES, 1);
    }

    @Test
    void d_fourAcrossTwoGamesInARowCostTheNextOne() {
        List<Outcome> season = season(game(MINOR, MINOR), game(MINOR, MINOR));
        assertNone(season.get(0));
        assertCost(season.get(1), FOUR_IN_TWO_GAMES, 1);
        assertNone(season(game(MINOR, MINOR), game(MINOR)).get(1));
        assertNone(season(game(MINOR, MINOR), clean(), game(MINOR, MINOR)).get(2));
    }

    /** The rulebook's own example: one, then three. One game out, not two. */
    @Test
    void d_isNotAddedToTheThreePenaltyRule() {
        List<Outcome> season = season(game(MINOR), game(MINOR, MINOR, MINOR));
        assertNone(season.get(0));
        assertCost(season.get(1), THREE_PENALTIES, 1);
        // Penalties that already cost a game are not used for another one.
        assertNone(season(game(MINOR, MINOR, MINOR), game(MINOR)).get(1));
    }

    @Test
    void e_repeatsCostThreeGamesThenFive() {
        List<Outcome> season = season(
                game(MINOR, MINOR, MINOR), clean(),
                game(MINOR, MINOR), game(MINOR, MINOR), clean(), clean(), clean(),
                game(MINOR, MINOR, MINOR), clean(), clean(), clean(), clean(), clean(),
                game(MINOR, MINOR, MINOR));
        assertCost(season.get(0), THREE_PENALTIES, 1);
        assertCost(season.get(3), FOUR_IN_TWO_GAMES, 3);
        assertCost(season.get(7), THREE_PENALTIES, 5);
        assertCost(season.get(13), THREE_PENALTIES, 5);
        assertEquals(List.of(1, 2, 3, 4),
                Stream.of(0, 3, 7, 13).map(i -> season.get(i).time()).toList());
    }

    @Test
    void f_aGameMisconductCostsTwoGames() {
        assertCost(only(GAME), GAME_MISCONDUCT, 2);
        assertNone(only(MISCONDUCT));
    }

    @Test
    void g_twoMajorsInAGameCostThree() {
        Penalty running = new Penalty("Slashing", 6), stopped = new Penalty("Boarding", 5);
        assertCost(only(running, stopped), TWO_MAJORS, 3);
        assertNone(only(running));
        assertNone(only(running, new Penalty("High-sticking", 4)));
        assertNone(season(game(running), game(stopped)).get(1));
    }

    @Test
    void h_aMatchPenaltyLastsUntilTheHearing() {
        assertCost(only(MATCH), MATCH_PENALTY, null);
        assertCost(only(MINOR, MINOR, MINOR, MATCH), MATCH_PENALTY, null);
    }

    @Test
    void i_aSecondSuspensionRemovesThemUnlessItIsForManyMinors() {
        assertCost(season(game(GAME), clean(), clean(), game(GAME)).get(3), SECOND_SUSPENSION, null);
        assertCost(season(game(MATCH), clean(), game(new Penalty("Hooking", 5), new Penalty("Hooking", 5))).get(2),
                SECOND_SUSPENSION, null);
        // Sitting out for 15(c), (d) or (e) is not one of the two, before or after.
        assertCost(season(game(MINOR, MINOR, MINOR), clean(), game(GAME)).get(2), GAME_MISCONDUCT, 2);
        assertCost(season(game(GAME), clean(), clean(), game(MINOR, MINOR, MINOR)).get(3), THREE_PENALTIES, 1);
    }

    @Test
    void j_fightingLastsUntilTheLeagueLiftsIt() {
        assertCost(only(FIGHT), FIGHTING, null);
        assertCost(only(GAME, FIGHT, MATCH), FIGHTING, null);
        assertCost(only(new Penalty("fisticuffs", 5)), FIGHTING, null);
    }

    @Test
    void a_checkingFromBehindEndsTheirGameOnly() {
        Outcome outcome = only(new Penalty("Check from Behind", 6));
        assertTrue(outcome.ejected());
        assertFalse(outcome.suspended());
    }

    @Test
    void theLongerOfTwoRulesApplies() {
        assertCost(only(MINOR, MINOR, MINOR, GAME), GAME_MISCONDUCT, 2);
        // A second time over the limit is three games, which is longer than a game misconduct.
        assertCost(season(game(MINOR, MINOR, MINOR), clean(), game(MINOR, MINOR, MINOR, GAME)).get(2),
                THREE_PENALTIES, 3);
    }

    @Test
    void oneTheLeagueLiftedIsNotHeldAgainstThemLater() {
        List<Outcome> twice = season(ruled(0, MINOR, MINOR, MINOR), clean(), game(MINOR, MINOR, MINOR));
        assertCost(twice.get(2), THREE_PENALTIES, 1);
        assertCost(season(ruled(0, GAME), clean(), game(GAME)).get(2), GAME_MISCONDUCT, 2);
        // One the league kept or shortened still counts.
        assertCost(season(ruled(1, GAME), clean(), game(GAME)).get(2), SECOND_SUSPENSION, null);
    }

    @Test
    void aPenaltyWithNoTypeOrLengthIsStillAPenalty() {
        Penalty blank = new Penalty(null, null);
        assertNone(only(blank));
        assertCost(only(blank, blank, blank), THREE_PENALTIES, 1);
    }

    private record Night(List<Penalty> penalties, Integer ruled) {}

    private static Night game(Penalty... penalties) {
        return new Night(List.of(penalties), null);
    }

    private static Night ruled(int games, Penalty... penalties) {
        return new Night(List.of(penalties), games);
    }

    private static Night clean() {
        return game();
    }

    private static Outcome only(Penalty... penalties) {
        return season(game(penalties)).get(0);
    }

    /** The outcome of each of the team's games in turn. Null for one without penalties. */
    private static List<Outcome> season(Night... nights) {
        List<Penalized> penalized = new ArrayList<>();
        for (int i = 0; i < nights.length; i++) {
            if (nights[i].penalties().isEmpty()) continue;
            penalized.add(new Penalized((long) i, i == 0 ? null : i - 1L, nights[i].penalties(), nights[i].ruled()));
        }
        var outcomes = SuspensionRules.season(penalized);
        List<Outcome> all = new ArrayList<>();
        for (int i = 0; i < nights.length; i++) all.add(outcomes.get((long) i));
        return all;
    }

    private static void assertCost(Outcome outcome, Reason reason, Integer games) {
        assertEquals(reason, outcome.reason());
        assertEquals(games, outcome.games());
        assertTrue(outcome.ejected());
    }

    private static void assertNone(Outcome outcome) {
        assertNull(outcome.reason());
        assertNull(outcome.games());
        assertFalse(outcome.ejected());
    }
}
