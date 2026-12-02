package com.obhl.game.controller;

import java.util.List;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.obhl.game.dto.GameDto;
import com.obhl.game.dto.GameEventDto;
import com.obhl.game.dto.PenaltyValidationResponse;
import com.obhl.game.service.GameEventService;
import com.obhl.game.service.GameService;
import com.obhl.game.service.PenaltyValidator;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("${api.v1.prefix}/games")
@RequiredArgsConstructor
public class GameController {

    private final GameService gameService;
    private final GameEventService gameEventService;
    private final PenaltyValidator penaltyValidator;
    private final com.obhl.game.service.CsvParserService csvParserService;
    private final com.obhl.game.service.ScheduleGeneratorService scheduleGeneratorService;
    private final com.obhl.game.service.schedule.TournamentScheduleService tournamentScheduleService;
    private final com.obhl.game.service.scoring.TournamentStandingsService tournamentStandingsService;
    private final com.obhl.game.service.scoring.TournamentAwardService tournamentAwardService;
    private final com.obhl.game.service.schedule.TournamentBracketService tournamentBracketService;

    @org.springframework.web.bind.annotation.ExceptionHandler(org.springframework.dao.DataIntegrityViolationException.class)
    public ResponseEntity<?> invalidGameData() {
        return ResponseEntity.status(HttpStatus.CONFLICT).body("Check that the teams and game belong to the same competition");
    }

    @GetMapping
    public ResponseEntity<List<GameDto.Response>> getGames(
            @RequestParam(required = false) Long seasonId,
            @RequestParam(required = false) Long teamId,
            @RequestParam(required = false) String status) {

        if (seasonId != null && teamId != null) {
            return ResponseEntity.ok(gameService.getGamesBySeasonAndTeam(seasonId, teamId));
        } else if (seasonId != null) {
            return ResponseEntity.ok(gameService.getGamesBySeason(seasonId));
        } else if (teamId != null) {
            return ResponseEntity.ok(gameService.getGamesByTeam(teamId));
        } else if (status != null) {
            return ResponseEntity.ok(gameService.getGamesByStatus(status));
        }

        return ResponseEntity.ok(gameService.getAllGames());
    }

    @GetMapping("/{gameId}")
    public ResponseEntity<GameDto.Response> getGame(@PathVariable Long gameId) {
        return gameService.getGameById(gameId)
                .map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }

    @PostMapping
    public ResponseEntity<?> createGame(@Valid @RequestBody GameDto.Create gameDto) {
        GameDto.Response created = gameService.createGame(gameDto);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PatchMapping("/{gameId}")
    public ResponseEntity<?> updateGame(
            @PathVariable Long gameId,
            @Valid @RequestBody GameDto.Update updateDto) {
        try {
            GameDto.Response updated = gameService.updateGame(gameId, updateDto);
            return ResponseEntity.ok(updated);
        } catch (RuntimeException e) {
            return ResponseEntity.notFound().build();
        }
    }

    @DeleteMapping("/{gameId}")
    public ResponseEntity<Void> deleteGame(@PathVariable Long gameId) {
        try {
            gameService.deleteGame(gameId);
            return ResponseEntity.noContent().build();
        } catch (RuntimeException e) {
            return ResponseEntity.notFound().build();
        }
    }

    // Score and Finalization Endpoints
    @PatchMapping("/{gameId}/score")
    public ResponseEntity<?> updateGameScore(
            @PathVariable Long gameId,
            @RequestBody GameDto.ScoreUpdate scoreUpdate) {
        try {
            GameDto.Response updated = gameService.updateGameScore(gameId, scoreUpdate);
            return ResponseEntity.ok(updated);
        } catch (RuntimeException e) {
            return ResponseEntity.notFound().build();
        }
    }

    // Schedule Management Endpoints
    /** Chocolate Milk awards for one game — one per bench. */
    @GetMapping("/{gameId}/awards")
    public ResponseEntity<?> gameAwards(@PathVariable Long gameId) {
        return ResponseEntity.ok(tournamentAwardService.forGame(gameId));
    }

    /** Every award of a tournament, for the public pages. */
    @GetMapping("/tournament-awards")
    public ResponseEntity<?> seasonAwards(@RequestParam Long seasonId) {
        return ResponseEntity.ok(tournamentAwardService.forSeason(seasonId));
    }

    /**
     * Records one bench's Chocolate Milk pick. Upserts, so a captain changing their mind replaces
     * their pick rather than creating a second winner.
     */
    @PostMapping("/{gameId}/awards")
    public ResponseEntity<?> awardChocolateMilk(
            @PathVariable Long gameId,
            @RequestBody java.util.Map<String, Object> body) {
        try {
            java.util.function.Function<String, Long> num = k -> body.get(k) == null
                    ? null : ((Number) body.get(k)).longValue();
            return ResponseEntity.ok(tournamentAwardService.award(
                    gameId, num.apply("awardedByTeamId"), num.apply("playerId"),
                    num.apply("playerTeamId"), (String) body.get("note")));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(java.util.Map.of("error", e.getMessage()));
        }
    }

    /**
     * Who has won and who is out — both computed from results rather than stored, like standings.
     * Returns nulls/empties until the tournament has actually decided.
     */
    @GetMapping("/tournament-result")
    public ResponseEntity<?> tournamentResult(@RequestParam Long seasonId) {
        java.util.Map<String, Object> out = new java.util.HashMap<>();
        out.put("championTeamId", tournamentBracketService.resolveChampion(seasonId));
        out.put("eliminatedTeamIds", tournamentBracketService.eliminatedTeams(seasonId));
        return ResponseEntity.ok(out);
    }

    /**
     * Tournament standings, computed on read from completed group-stage games.
     *
     * <p>Never read from the denormalised standings columns on the team row — those are
     * league-shaped and are deliberately not written for tournament games.
     */
    @GetMapping("/tournament-standings")
    public ResponseEntity<?> tournamentStandings(@RequestParam Long seasonId) {
        return ResponseEntity.ok(tournamentStandingsService.getStandings(seasonId));
    }

    /**
     * Builds a tournament's fixture list without saving it.
     *
     * <p>Preview and save are separate on purpose — the organiser reads 18 rows before a weekend's
     * ice is committed to them. Slot count is validated here rather than partway through, so a
     * format that does not fit the available ice fails before anything is written.
     */
    @PostMapping("/tournament-schedule/preview")
    public ResponseEntity<?> previewTournamentSchedule(
            @RequestBody com.obhl.game.service.schedule.TournamentScheduleService.GenerateRequest request) {
        try {
            return ResponseEntity.ok(tournamentScheduleService.preview(request));
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(java.util.Map.of("error", String.valueOf(e.getMessage())));
        }
    }

    /** Persists a previewed schedule, replacing any previously generated (unplayed) tournament games. */
    @PostMapping("/tournament-schedule")
    public ResponseEntity<?> saveTournamentSchedule(
            @RequestBody com.obhl.game.service.schedule.TournamentScheduleService.GenerateRequest request) {
        try {
            var result = tournamentScheduleService.save(request);
            return result.ok()
                    ? ResponseEntity.ok(result)
                    : ResponseEntity.badRequest().body(result);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(java.util.Map.of("error", String.valueOf(e.getMessage())));
        }
    }

    @PostMapping("/upload-slots")
    public ResponseEntity<?> uploadGameSlots(
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file) {
        try {
            // Validate file type
            if (file.isEmpty()) {
                return ResponseEntity.badRequest().body("File is empty");
            }

            String filename = file.getOriginalFilename();
            if (filename == null || !filename.endsWith(".csv")) {
                return ResponseEntity.badRequest().body("File must be a CSV");
            }

            // Parse and validate
            java.util.List<com.obhl.game.dto.GameSlot> slots = csvParserService.parseGameSlots(file);
            csvParserService.validateGameSlots(slots);

            return ResponseEntity.ok(slots);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @PostMapping("/{gameId}/finalize")
    public ResponseEntity<?> finalizeGame(
            @PathVariable Long gameId,
            @RequestBody GameDto.FinalizeRequest finalizeRequest) {
        try {
            GameDto.Response finalized = gameService.finalizeGame(gameId, finalizeRequest);
            return ResponseEntity.ok(finalized);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @PostMapping("/{gameId}/start")
    public ResponseEntity<?> startGame(@PathVariable Long gameId) {
        try {
            GameDto.Response started = gameService.startGame(gameId);
            return ResponseEntity.ok(started);
        } catch (RuntimeException e) {
            return ResponseEntity.notFound().build();
        }
    }

    @PostMapping("/{gameId}/unfinalize")
    public ResponseEntity<?> unfinalizeGame(@PathVariable Long gameId) {
        try {
            GameDto.Response unfinalized = gameService.unfinalizeGame(gameId);
            return ResponseEntity.ok(unfinalized);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @PostMapping("/{gameId}/revert-to-scheduled")
    public ResponseEntity<?> revertToScheduled(@PathVariable Long gameId) {
        try {
            GameDto.Response reverted = gameService.revertToScheduled(gameId);
            return ResponseEntity.ok(reverted);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @PostMapping("/generate")
    public ResponseEntity<?> generateSchedule(@Valid @RequestBody com.obhl.game.dto.ScheduleGenerateRequest request) {
        try {
            int playoffWeeks = request.getPlayoffWeeks() != null ? request.getPlayoffWeeks() : 0;
            java.util.List<com.obhl.game.model.Game> games = scheduleGeneratorService.generateSchedule(
                    request.getSeasonId(),
                    request.getLeagueId(),
                    request.getTeamIds(),
                    request.getGameSlots(),
                    request.getMaxWeeks(),
                    playoffWeeks);

            return ResponseEntity.status(HttpStatus.CREATED).body(games);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @DeleteMapping("/season/{seasonId}")
    public ResponseEntity<?> resetSchedule(@PathVariable Long seasonId) {
        try {
            scheduleGeneratorService.resetSchedule(seasonId);
            return ResponseEntity.ok("Schedule reset successfully");
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    /**
     * Initialize the playoff bracket for a season.
     * Assigns seeded team matchups to the first playoff round's game slots.
     * Request body: { "teamIds": [id1, id2, ...] } ordered by standing (seed 1 first).
     */
    @PostMapping("/season/{seasonId}/initialize-bracket")
    public ResponseEntity<?> initializePlayoffBracket(
            @PathVariable Long seasonId,
            @RequestBody java.util.Map<String, Object> body) {
        try {
            @SuppressWarnings("unchecked")
            java.util.List<Object> rawIds = (java.util.List<Object>) body.get("teamIds");
            java.util.List<Long> teamIds = rawIds.stream()
                    .map(id -> id instanceof Number ? ((Number) id).longValue() : Long.parseLong(id.toString()))
                    .toList();
            java.util.List<GameDto.Response> updated = gameService.initializePlayoffBracket(seasonId, teamIds);
            return ResponseEntity.ok(updated);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    /**
     * Designate which playoff-week slot hosts a bracket game. Body:
     * { "round": "SEMIFINAL", "position": 1 } — or { "round": null } to make it a consolation game.
     */
    @PatchMapping("/{gameId}/bracket-slot")
    public ResponseEntity<?> designateBracketSlot(
            @PathVariable Long gameId,
            @RequestBody java.util.Map<String, Object> body) {
        try {
            Object roundRaw = body.get("round");
            Object posRaw = body.get("position");
            String round = roundRaw == null ? null : roundRaw.toString();
            // Written out rather than nested ternaries on purpose: mixing an `int` branch with a
            // `null` branch promotes the whole conditional to `int`, so an absent "position" would
            // be unboxed from null and throw — which is exactly the consolation case.
            Integer position = null;
            if (posRaw instanceof Number) {
                position = ((Number) posRaw).intValue();
            } else if (posRaw != null) {
                position = Integer.parseInt(posRaw.toString());
            }
            return ResponseEntity.ok(gameService.designateBracketSlot(gameId, round, position));
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body(java.util.Map.of(
                    "error", e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }

    // Game Events Endpoints (nested under games)
    @PostMapping("/{gameId}/events")
    public ResponseEntity<?> createGameEvent(
            @PathVariable Long gameId,
            @Valid @RequestBody GameEventDto.Create eventDto) {
        // Ensure gameId matches
        eventDto.setGameId(gameId);
        GameEventDto.Response created = gameEventService.createEvent(eventDto);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/{gameId}/events")
    public ResponseEntity<List<GameEventDto.Response>> getGameEvents(@PathVariable Long gameId) {
        return ResponseEntity.ok(gameEventService.getEventsByGame(gameId));
    }

    @PatchMapping("/{gameId}/events/{eventId}")
    public ResponseEntity<?> updateGameEvent(
            @PathVariable Long gameId,
            @PathVariable Long eventId,
            @Valid @RequestBody GameEventDto.Update updateDto) {
        Optional<GameEventDto.Response> existing = gameEventService.getEventById(eventId);
        if (existing.isEmpty() || !existing.get().getGameId().equals(gameId)) {
            return ResponseEntity.notFound().build();
        }
        GameEventDto.Response updated = gameEventService.updateEvent(eventId, updateDto);
        return ResponseEntity.ok(updated);
    }

    @DeleteMapping("/{gameId}/events/{eventId}")
    public ResponseEntity<Void> deleteGameEvent(
            @PathVariable Long gameId,
            @PathVariable Long eventId) {
        Optional<GameEventDto.Response> event = gameEventService.getEventById(eventId);
        if (event.isEmpty() || !event.get().getGameId().equals(gameId)) {
            return ResponseEntity.notFound().build();
        }
        gameEventService.deleteEvent(eventId);
        return ResponseEntity.noContent().build();
    }

    // Penalty Validation Endpoint (nested under games)
    @PostMapping("/{gameId}/penalties/validate")
    public ResponseEntity<PenaltyValidationResponse> validatePenalty(
            @PathVariable Long gameId,
            @RequestBody GameDto.PenaltyValidationRequest request) {
        PenaltyValidationResponse response = penaltyValidator.validatePenalty(
                request.getPlayerId(), gameId, request.getTeamId());
        return ResponseEntity.ok(response);
    }

    // Shift Assignment Endpoints
    @GetMapping("/season/{seasonId}/game-days")
    public ResponseEntity<List<com.obhl.game.dto.GameDayDTO>> getGameDays(@PathVariable Long seasonId) {
        return ResponseEntity.ok(gameService.getGameDaysBySeason(seasonId));
    }

    @GetMapping("/goalie/{userId}/assignments")
    public ResponseEntity<List<?>> getGoalieAssignments(@PathVariable Long userId) {
        return ResponseEntity.ok(gameService.getGoalieAssignments(userId));
    }

    @GetMapping("/referee/{userId}/assignments")
    public ResponseEntity<List<?>> getRefereeAssignments(@PathVariable Long userId) {
        return ResponseEntity.ok(gameService.getRefereeAssignments(userId));
    }

    @GetMapping("/scorekeeper/{userId}/assignments")
    public ResponseEntity<List<?>> getScorekeeperAssignments(@PathVariable Long userId) {
        return ResponseEntity.ok(gameService.getScorekeeperAssignments(userId));
    }

    @GetMapping("/season/{seasonId}/referee/available")
    public ResponseEntity<List<?>> getAvailableRefereeGames(@PathVariable Long seasonId) {
        return ResponseEntity.ok(gameService.getAvailableRefereeGames(seasonId));
    }

    @GetMapping("/season/{seasonId}/scorekeeper/available")
    public ResponseEntity<List<?>> getAvailableScorekeeperGames(@PathVariable Long seasonId) {
        return ResponseEntity.ok(gameService.getAvailableScorekeeperGames(seasonId));
    }

    @PostMapping("/{gameId}/referee/{userId}")
    public ResponseEntity<Void> assignReferee(@PathVariable Long gameId, @PathVariable Long userId) {
        gameService.assignReferee(gameId, userId);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{gameId}/referee/{userId}")
    public ResponseEntity<Void> removeReferee(@PathVariable Long gameId, @PathVariable Long userId) {
        gameService.removeReferee(gameId, userId);
        return ResponseEntity.ok().build();
    }

    @PostMapping("/{gameId}/scorekeeper/{userId}")
    public ResponseEntity<Void> assignScorekeeper(@PathVariable Long gameId, @PathVariable Long userId) {
        gameService.assignScorekeeper(gameId, userId);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/{gameId}/scorekeeper/{userId}")
    public ResponseEntity<Void> removeScorekeeper(@PathVariable Long gameId, @PathVariable Long userId) {
        gameService.removeScorekeeper(gameId, userId);
        return ResponseEntity.ok().build();
    }

    // Players Endpoint (for future use)
    @GetMapping("/{gameId}/players")
    public ResponseEntity<List<?>> getGamePlayers(@PathVariable Long gameId) {
        // TODO: Implement when player service is ready
        return ResponseEntity.ok(List.of());
    }
}
