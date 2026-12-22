package com.obhl.game.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.LocalDateTime;
import java.util.List;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;

import com.obhl.game.dto.GameEventDto;
import com.obhl.game.dto.PenaltyValidationResponse;
import com.obhl.game.model.Game;
import com.obhl.game.model.PenaltyTracking;
import com.obhl.game.repository.GameRepository;
import com.obhl.game.repository.PenaltyTrackingRepository;

/**
 * Who sits out the next game, worked out from the penalties saved in live scoring. Attendance
 * leaves these players out of a team's headcount, so a mistake here miscounts a real game.
 */
@DataJpaTest(properties = {
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
        "spring.jpa.show-sql=false"})
@Import({GameEventService.class, PenaltyValidator.class})
class PenaltySuspensionTest {

    private static final Long TEAM = 40L;
    private static final Long SKATER = 3L;
    private static final Long TEAMMATE = 4L;

    @Autowired private GameEventService events;
    @Autowired private PenaltyValidator validator;
    @Autowired private GameRepository games;
    @Autowired private PenaltyTrackingRepository records;

    private Long first;
    private Long second;
    private Long third;

    @BeforeEach
    void threeGamesInARow() {
        first = game(1);
        second = game(8);
        third = game(15);
    }

    @Test
    void threePenaltiesInOneGameCostTheNextGame() {
        penalize(SKATER, second, 2);
        assertFalse(suspendedAfter(SKATER, second));

        PenaltyValidationResponse warning = validator.validatePenalty(SKATER, second, TEAM);
        assertTrue(warning.isShouldEject());
        assertTrue(warning.isShouldSuspendNextGame());
        assertEquals("EJECTION_AND_SUSPENSION", warning.getWarningType());
        assertTrue(warning.getWarningMessage().contains("3 penalties in this game"), warning.getWarningMessage());

        penalize(SKATER, second, 1);
        assertTrue(suspendedAfter(SKATER, second));
        assertFalse(suspendedAfter(SKATER, first));
        assertFalse(suspendedAfter(SKATER, third), "It costs one game, so the third must not add another");
    }

    @Test
    void fourAcrossTwoGamesInARowCostTheNextGame() {
        penalize(SKATER, first, 2);
        penalize(SKATER, second, 1);
        assertFalse(suspendedAfter(SKATER, second));
        assertEquals("EJECTION_AND_SUSPENSION", validator.validatePenalty(SKATER, second, TEAM).getWarningType());
        penalize(SKATER, second, 1);
        assertTrue(suspendedAfter(SKATER, second));
        assertFalse(suspendedAfter(SKATER, first));
    }

    /** The rulebook's own example: one penalty, then three. One game out, not two. */
    @Test
    void meetingBothRulesMarksOnlyTheSecondGame() {
        penalize(SKATER, first, 1);
        penalize(SKATER, second, 3);
        assertEquals(1, records.findAll().stream().filter(PenaltyTracking::getIsSuspendedNextGame).count());
        assertTrue(suspendedAfter(SKATER, second));
    }

    @Test
    void gamesFurtherApartDoNotAddUp() {
        penalize(SKATER, first, 2);
        penalize(SKATER, third, 2);
        assertFalse(suspendedAfter(SKATER, third));
    }

    @Test
    void removingAMistakenPenaltyLiftsTheSuspension() {
        List<Long> saved = penalize(SKATER, second, 3);
        events.deleteEvent(saved.get(1));
        assertFalse(suspendedAfter(SKATER, second));
        assertFalse(record(SKATER, second).getIsEjected());
        assertEquals(2, record(SKATER, second).getPenaltyCount());

        penalize(SKATER, second, 1);
        assertTrue(suspendedAfter(SKATER, second), "A real third penalty still counts");
    }

    @Test
    void removingAPenaltyFromTheEarlierGameLiftsTheOneItCaused() {
        List<Long> saved = penalize(SKATER, first, 2);
        penalize(SKATER, second, 2);
        assertTrue(suspendedAfter(SKATER, second));
        events.deleteEvent(saved.get(0));
        assertFalse(suspendedAfter(SKATER, second));
    }

    @Test
    void movingAPenaltyToAnotherPlayerMovesItsConsequences() {
        List<Long> saved = penalize(SKATER, second, 3);
        penalize(TEAMMATE, second, 2);

        GameEventDto.Update correction = new GameEventDto.Update();
        correction.setTeamId(TEAM);
        correction.setPlayerId(TEAMMATE);
        correction.setPeriod(1);
        correction.setTimeMinutes(5);
        correction.setTimeSeconds(0);
        correction.setPenaltyMinutes(3);
        events.updateEvent(saved.get(2), correction);

        assertFalse(suspendedAfter(SKATER, second));
        assertTrue(suspendedAfter(TEAMMATE, second));
    }

    /** The scoring page asks first and saves second. Asking again, or a failed save, is not a penalty. */
    @Test
    void askingWithoutSavingCountsForNothing() {
        for (int i = 0; i < 5; i++) {
            assertEquals(1, validator.validatePenalty(SKATER, second, TEAM).getPenaltyCount());
        }
        assertEquals(0, records.count());
        assertFalse(validator.validatePenalty(SKATER, second, TEAM).isShouldEject());
    }

    @Test
    void goalsAndOtherPlayersDoNotCount() {
        penalize(SKATER, second, 2);
        penalize(TEAMMATE, second, 2);
        events.createEvent(event("goal", SKATER, second));
        assertEquals(2, record(SKATER, second).getPenaltyCount());
        assertFalse(suspendedAfter(SKATER, second));
        assertFalse(suspendedAfter(TEAMMATE, second));
    }

    private Long game(int day) {
        Game game = new Game();
        game.setSeasonId(7L);
        game.setHomeTeamId(TEAM);
        game.setAwayTeamId(41L);
        game.setGameDate(LocalDateTime.of(2026, 12, day, 1, 0));
        return games.save(game).getId();
    }

    /** The saved penalties' ids. */
    private List<Long> penalize(Long player, Long game, int times) {
        return IntStream.range(0, times)
                .mapToObj(i -> events.createEvent(event("penalty", player, game)).getId())
                .toList();
    }

    private static GameEventDto.Create event(String type, Long player, Long game) {
        GameEventDto.Create dto = new GameEventDto.Create();
        dto.setGameId(game);
        dto.setTeamId(TEAM);
        dto.setPlayerId(player);
        dto.setEventType(type);
        dto.setPeriod(1);
        dto.setTimeMinutes(5);
        dto.setTimeSeconds(0);
        dto.setPenaltyMinutes("penalty".equals(type) ? 3 : null);
        return dto;
    }

    private PenaltyTracking record(Long player, Long game) {
        return records.findByPlayerIdAndGameId(player, game).orElseThrow();
    }

    private boolean suspendedAfter(Long player, Long game) {
        return records.findByPlayerIdAndGameId(player, game).map(PenaltyTracking::getIsSuspendedNextGame).orElse(false);
    }
}
