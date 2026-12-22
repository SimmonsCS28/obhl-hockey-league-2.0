package com.obhl.gateway.controller;

import com.obhl.gateway.service.AttendanceService;
import com.obhl.gateway.service.AttendanceService.Answer;
import com.obhl.gateway.service.AttendanceService.AnswersClosed;
import com.obhl.gateway.service.AttendanceService.GameDay;
import com.obhl.gateway.service.AttendanceService.MyGame;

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

    /** The page shows the answer that stands, so a late tap never looks saved. */
    @ExceptionHandler(AnswersClosed.class)
    public ResponseEntity<Map<String, Object>> closed(AnswersClosed ex) {
        Map<String, Object> body = new HashMap<>();
        body.put("error", ex.getMessage());
        body.put("reply", ex.saved());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(Map.of("error", ex.getReason() == null ? "Request failed." : ex.getReason()));
    }
}
