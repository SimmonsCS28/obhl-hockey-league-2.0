package com.obhl.gateway.controller;

import com.obhl.gateway.service.AttendanceService;
import com.obhl.gateway.service.AttendanceService.Answer;
import com.obhl.gateway.service.AttendanceService.GameDay;
import com.obhl.gateway.service.AttendanceService.LeagueSwitch;
import com.obhl.gateway.service.AttendanceService.MyGame;
import com.obhl.gateway.service.AttendanceService.NotSaved;
import com.obhl.gateway.service.AttendanceService.TeamGames;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Not under /api/v1/games: every GET there is public, and that path also reaches the game proxy. */
@RestController
@RequestMapping("/api/v1/attendance")
@PreAuthorize("isAuthenticated()")
public class AttendanceController {
    private static final String MANAGES_TEAM =
            "@membershipService.canManageTeam(authentication.name,#teamId)";

    public record Switch(Boolean on) {}

    private final AttendanceService attendance;

    public AttendanceController(AttendanceService attendance) {
        this.attendance = attendance;
    }

    @GetMapping("/mine")
    public List<MyGame> mine(Principal principal) {
        return attendance.mine(principal.getName());
    }

    @PutMapping("/games/{gameId}/me")
    public MyGame answer(
            @PathVariable long gameId, @RequestBody Answer answer, Principal principal) {
        return attendance.answer(principal.getName(), gameId, answer);
    }

    @GetMapping("/teams/{teamId}/games")
    @PreAuthorize(MANAGES_TEAM)
    public TeamGames teamGames(@PathVariable long teamId) {
        return attendance.teamGames(teamId);
    }

    @GetMapping("/leagues")
    @PreAuthorize("hasRole('ADMIN')")
    public List<LeagueSwitch> leagues() {
        return attendance.leagues();
    }

    @PutMapping("/leagues/{code}")
    @PreAuthorize("hasRole('ADMIN')")
    public List<LeagueSwitch> turn(
            @PathVariable String code, @RequestBody Switch wanted, Principal principal) {
        if (wanted.on() == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose on or off.");
        return attendance.turn(principal.getName(), code, wanted.on());
    }

    @GetMapping("/games/{gameId}/teams/{teamId}")
    @PreAuthorize(MANAGES_TEAM)
    public GameDay gameDay(@PathVariable long gameId, @PathVariable long teamId) {
        return attendance.gameDay(gameId, teamId);
    }

    @PutMapping("/games/{gameId}/teams/{teamId}/players/{playerId}")
    @PreAuthorize(MANAGES_TEAM)
    public GameDay answerFor(
            @PathVariable long gameId,
            @PathVariable long teamId,
            @PathVariable long playerId,
            @RequestBody Answer answer,
            Principal principal) {
        return attendance.answerFor(principal.getName(), gameId, teamId, playerId, answer);
    }

    /** The page shows what stands, so a tap that did not count never looks saved. */
    @ExceptionHandler(NotSaved.class)
    public ResponseEntity<Map<String, Object>> notSaved(NotSaved ex) {
        Map<String, Object> body = new HashMap<>();
        body.put("error", ex.getMessage());
        body.put("reply", ex.saved());
        body.put("gameNight", ex.gameNight());
        body.put("open", ex.open());
        body.put("suspension", ex.suspension());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(Map.of("error", ex.getReason() == null ? "Request failed." : ex.getReason()));
    }
}
