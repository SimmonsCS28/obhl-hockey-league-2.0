package com.obhl.game.service;

import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import com.obhl.game.dto.PenaltyValidationResponse;
import com.obhl.game.model.Game;
import com.obhl.game.model.PenaltyTracking;
import com.obhl.game.repository.GameEventRepository;
import com.obhl.game.repository.GameRepository;
import com.obhl.game.repository.PenaltyTrackingRepository;

@Service
@RequiredArgsConstructor
@Slf4j
public class PenaltyValidator {

    private static final int GAME_LIMIT = 3;
    private static final int TWO_GAME_LIMIT = 4;

    private final PenaltyTrackingRepository penaltyTrackingRepository;
    private final GameRepository gameRepository;
    private final GameEventRepository gameEventRepository;

    /**
     * What one more penalty for this player would mean. Nothing is recorded here: that happens when
     * the penalty itself is saved, so asking twice or failing to save cannot count against anyone.
     */
    @Transactional(readOnly = true)
    public PenaltyValidationResponse validatePenalty(Long playerId, Long gameId, Long teamId) {
        Game game = gameRepository.findById(gameId)
                .orElseThrow(() -> new IllegalArgumentException("Game not found: " + gameId));
        int count = savedPenalties(playerId, gameId) + 1;
        int previous = previousGamePenalties(playerId, game, teamId);

        if (!sitsOut(count, previous)) {
            return new PenaltyValidationResponse(false, false, count,
                    String.format("Penalty recorded. Player now has %d penalties in this game.", count),
                    "NORMAL");
        }
        String reason = count >= GAME_LIMIT
                ? String.format("Player has %d penalties in this game.", count)
                : String.format("Player has %d penalties in this game and %d in the previous game (total: %d).",
                        count, previous, count + previous);
        return new PenaltyValidationResponse(true, true, count,
                "🚨 EJECTION + SUSPENSION: " + reason
                        + " Player must be ejected from this game AND is suspended for the next game.",
                "EJECTION_AND_SUSPENSION");
    }

    /**
     * Brings the player's record for a game in line with the penalties saved for it. Call it after
     * a penalty is added, corrected or removed. The team's next game is checked again as well,
     * because two games in a row count together.
     */
    @Transactional
    public void recount(Long playerId, Long gameId, Long teamId) {
        // Two scorers saving at once would otherwise both count before either had finished.
        Game game = gameRepository.lockForScoring(gameId)
                .orElseThrow(() -> new IllegalArgumentException("Game not found: " + gameId));
        record(playerId, game, teamId);
        gameRepository.findBySeasonIdAndTeam(game.getSeasonId(), teamId).stream()
                .filter(g -> g.getGameDate().isAfter(game.getGameDate()))
                .findFirst()
                .flatMap(next -> gameRepository.lockForScoring(next.getId()))
                .ifPresent(next -> record(playerId, next, teamId));
    }

    private void record(Long playerId, Game game, Long teamId) {
        int count = savedPenalties(playerId, game.getId());
        PenaltyTracking tracking = penaltyTrackingRepository
                .findByPlayerIdAndGameId(playerId, game.getId())
                .orElse(null);
        if (tracking == null) {
            if (count == 0) return;
            tracking = new PenaltyTracking();
            tracking.setPlayerId(playerId);
            tracking.setGameId(game.getId());
        }
        boolean out = sitsOut(count, previousGamePenalties(playerId, game, teamId));
        tracking.setPenaltyCount(count);
        tracking.setIsEjected(out);
        tracking.setIsSuspendedNextGame(out);
        penaltyTrackingRepository.save(tracking);
    }

    /**
     * League rules 15(c) and 15(d): three penalties in a game, or four across two games in a row,
     * cost the rest of that game and the next one. Meeting both still costs only one more game.
     */
    private static boolean sitsOut(int count, int previous) {
        return count >= GAME_LIMIT || (count > 0 && count + previous >= TWO_GAME_LIMIT);
    }

    private int savedPenalties(Long playerId, Long gameId) {
        return (int) gameEventRepository.countByPlayerIdAndGameIdAndEventTypeIgnoreCase(playerId, gameId, "penalty");
    }

    private int previousGamePenalties(Long playerId, Game game, Long teamId) {
        return gameRepository.findBySeasonIdAndTeam(game.getSeasonId(), teamId).stream()
                .filter(g -> g.getGameDate().isBefore(game.getGameDate()))
                .reduce((earlier, later) -> later)
                .map(g -> savedPenalties(playerId, g.getId()))
                .orElse(0);
    }

    /**
     * Check if a player is currently suspended
     */
    public boolean isPlayerSuspended(Long playerId) {
        List<PenaltyTracking> recentGames = penaltyTrackingRepository
                .findByPlayerIdOrderByCreatedAtDesc(playerId);

        if (!recentGames.isEmpty()) {
            PenaltyTracking mostRecent = recentGames.get(0);
            return mostRecent.getIsSuspendedNextGame();
        }

        return false;
    }

    /**
     * Clear suspension flag after the next game is played
     */
    @Transactional
    public void clearSuspension(Long playerId, Long gameId) {
        // Find the previous game where suspension was set
        List<PenaltyTracking> recentGames = penaltyTrackingRepository
                .findByPlayerIdOrderByCreatedAtDesc(playerId);

        for (PenaltyTracking tracking : recentGames) {
            if (tracking.getIsSuspendedNextGame()) {
                tracking.setIsSuspendedNextGame(false);
                penaltyTrackingRepository.save(tracking);
                log.info("Cleared suspension for player {} after serving in game {}", playerId, gameId);
                break;
            }
        }
    }
}
