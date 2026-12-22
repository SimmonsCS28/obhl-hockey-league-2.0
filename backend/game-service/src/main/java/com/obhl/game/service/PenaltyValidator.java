package com.obhl.game.service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import lombok.RequiredArgsConstructor;
import com.obhl.game.dto.GameDto;
import com.obhl.game.dto.PenaltyValidationResponse;
import com.obhl.game.model.Game;
import com.obhl.game.model.GameEvent;
import com.obhl.game.model.PenaltyTracking;
import com.obhl.game.repository.GameEventRepository;
import com.obhl.game.repository.GameRepository;
import com.obhl.game.repository.PenaltyTrackingRepository;
import com.obhl.game.service.SuspensionRules.Outcome;
import com.obhl.game.service.SuspensionRules.Penalized;
import com.obhl.game.service.SuspensionRules.Penalty;

/** Keeps each player's ejections and suspensions in line with the penalties saved for them. */
@Service
@RequiredArgsConstructor
public class PenaltyValidator {

    private static final Set<String> CALLED_OFF = Set.of("postponed", "cancelled");

    private final PenaltyTrackingRepository penaltyTrackingRepository;
    private final GameRepository gameRepository;
    private final GameEventRepository gameEventRepository;

    /**
     * What one more penalty for this player would mean. Nothing is recorded here: that happens when
     * the penalty itself is saved, so asking twice or failing to save cannot count against anyone.
     */
    @Transactional(readOnly = true)
    public PenaltyValidationResponse validatePenalty(Long gameId, GameDto.PenaltyValidationRequest request) {
        GameEvent added = new GameEvent();
        added.setGameId(gameId);
        added.setTeamId(request.getTeamId());
        added.setPlayerId(request.getPlayerId());
        added.setDescription(request.getDescription());
        added.setPenaltyMinutes(request.getPenaltyMinutes());

        Outcome outcome = season(request.getPlayerId(), find(gameId).getSeasonId(), added).get(gameId);
        String type = outcome.suspended() ? "EJECTION_AND_SUSPENSION" : outcome.ejected() ? "EJECTION" : "NORMAL";
        return new PenaltyValidationResponse(
                outcome.ejected(), outcome.suspended(), outcome.penalties(), message(outcome), type);
    }

    /**
     * Call after a penalty is added, corrected or removed. One change can lengthen or lift a later
     * suspension, so the player's whole season is worked out again.
     */
    @Transactional
    public void recount(Long playerId, Long gameId, Long teamId) {
        Game game = find(gameId);
        // Two scorers saving at once would otherwise both count before either had finished. Always
        // in date order, and never an earlier game, so they cannot end up waiting for each other.
        gameRepository.lockFrom(game.getSeasonId(), teamId, game.getGameDate());
        Map<Long, Outcome> outcomes = season(playerId, game.getSeasonId(), null);
        Map<Long, PenaltyTracking> records = records(playerId);
        outcomes.keySet().forEach(id -> records.computeIfAbsent(id, missing -> newRecord(playerId, id)));
        records.forEach((id, record) -> {
            Outcome outcome = outcomes.get(id);
            record.setPenaltyCount(outcome == null ? 0 : outcome.penalties());
            record.setIsEjected(outcome != null && outcome.ejected());
            record.setIsSuspendedNextGame(outcome != null && outcome.suspended());
            record.setSuspensionReason(outcome == null || !outcome.suspended() ? null : outcome.reason().name());
            record.setSuspendedGames(outcome == null ? null : outcome.games());
        });
        penaltyTrackingRepository.saveAll(records.values());
    }

    /**
     * What the league decided, counted in games after this one. It replaces what the rules say:
     * zero lifts the suspension, and null goes back to the rules.
     */
    @Transactional
    public void rule(Long playerId, Long gameId, Long teamId, Integer games, Long ruledBy) {
        Game game = find(gameId);
        gameRepository.lockFrom(game.getSeasonId(), teamId, game.getGameDate());
        PenaltyTracking record = penaltyTrackingRepository.findByPlayerIdAndGameId(playerId, gameId)
                .orElseGet(() -> newRecord(playerId, gameId));
        record.setRuledGames(games);
        record.setRuledBy(games == null ? null : ruledBy);
        record.setRuledAt(games == null ? null : LocalDateTime.now());
        penaltyTrackingRepository.save(record);
        recount(playerId, gameId, teamId);
    }

    private Map<Long, Outcome> season(Long playerId, Long seasonId, GameEvent added) {
        List<GameEvent> penalties = new ArrayList<>(gameEventRepository.findPenalties(playerId, seasonId));
        if (added != null) penalties.add(added);
        Map<Long, PenaltyTracking> records = records(playerId);
        // One team's games, unless they were traded.
        Map<Long, List<Game>> schedules = penalties.stream().map(GameEvent::getTeamId).distinct()
                .collect(Collectors.toMap(team -> team, team -> gameRepository.findBySeasonIdAndTeam(seasonId, team)));
        Map<Long, List<GameEvent>> byGame = penalties.stream().collect(Collectors.groupingBy(GameEvent::getGameId));

        return SuspensionRules.season(byGame.keySet().stream()
                .map(this::find)
                .sorted(Comparator.comparing(Game::getGameDate))
                .map(game -> {
                    List<GameEvent> events = byGame.get(game.getId());
                    Long previous = schedules.get(events.get(0).getTeamId()).stream()
                            .filter(g -> g.getGameDate().isBefore(game.getGameDate()))
                            .filter(g -> !CALLED_OFF.contains(g.getStatus()))
                            .reduce((earlier, later) -> later)
                            .map(Game::getId)
                            .orElse(null);
                    PenaltyTracking record = records.get(game.getId());
                    return new Penalized(game.getId(), previous,
                            events.stream().map(e -> new Penalty(e.getDescription(), e.getPenaltyMinutes())).toList(),
                            record == null ? null : record.getRuledGames());
                })
                .toList());
    }

    private Map<Long, PenaltyTracking> records(Long playerId) {
        return penaltyTrackingRepository.findByPlayerId(playerId).stream()
                .collect(Collectors.toMap(PenaltyTracking::getGameId, record -> record, (a, b) -> a, HashMap::new));
    }

    private static PenaltyTracking newRecord(Long playerId, Long gameId) {
        PenaltyTracking record = new PenaltyTracking();
        record.setPlayerId(playerId);
        record.setGameId(gameId);
        return record;
    }

    private Game find(Long gameId) {
        return gameRepository.findById(gameId)
                .orElseThrow(() -> new IllegalArgumentException("Game not found: " + gameId));
    }

    /** What the scorekeeper reads. */
    private static String message(Outcome outcome) {
        int count = outcome.penalties();
        if (!outcome.ejected()) {
            return String.format("Penalty recorded. Player now has %d penalties in this game.", count);
        }
        if (!outcome.suspended()) {
            return "⚠️ EJECTION: Checking from behind. Player must be ejected from this game.";
        }
        String why = switch (outcome.reason()) {
            case THREE_PENALTIES -> String.format("Player has %d penalties in this game.", count);
            case FOUR_IN_TWO_GAMES -> String.format(
                    "Player has %d penalties in this game and %d in the previous game (total: %d).",
                    count, outcome.carried(), count + outcome.carried());
            case GAME_MISCONDUCT -> "Player has a game misconduct.";
            case TWO_MAJORS -> "Player has two major penalties in this game.";
            case SECOND_SUSPENSION -> "This is the player's second suspension this season.";
            case MATCH_PENALTY -> "Player has a match penalty.";
            case FIGHTING -> "Player has a fighting penalty.";
        };
        String cost = switch (outcome.reason()) {
            case SECOND_SUSPENSION -> "is removed from the league for the season.";
            case MATCH_PENALTY -> "may not play in any league game until they have met with the league.";
            case FIGHTING -> "may not play in any league game until the league lifts it.";
            default -> outcome.games() == 1
                    ? "is suspended for the next game."
                    : "is suspended for the next " + outcome.games() + " games.";
        };
        String repeat = outcome.time() < 2 ? ""
                : outcome.time() == 2 ? " This is the second time this season."
                : " This has now happened " + outcome.time() + " times this season, so the OBHL Board also votes on"
                        + " whether they can keep playing.";
        return "🚨 EJECTION + SUSPENSION: " + why + " Player must be ejected from this game AND " + cost + repeat;
    }
}
