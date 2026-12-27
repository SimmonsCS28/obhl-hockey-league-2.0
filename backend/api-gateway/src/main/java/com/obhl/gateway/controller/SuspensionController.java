package com.obhl.gateway.controller;

import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.SuspensionService;
import com.obhl.gateway.service.SuspensionService.Listed;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.List;
import java.util.Map;

/** For whoever runs the league: who is suspended, and what was decided after a hearing. */
@RestController
@RequestMapping("/api/v1/suspensions")
public class SuspensionController {
    /** How many games they miss after this one. Leaving it out goes back to what the rules say. */
    public record Decision(Integer games) {}

    private static final String RUNS_LEAGUE =
            "hasRole('ADMIN') or @membershipService.managesLeague(authentication.name,";

    private final SuspensionService suspensions;
    private final MembershipService memberships;

    public SuspensionController(SuspensionService suspensions, MembershipService memberships) {
        this.suspensions = suspensions;
        this.memberships = memberships;
    }

    @GetMapping
    @PreAuthorize(RUNS_LEAGUE + "@membershipService.leagueId(#league))")
    public List<Listed> inLeague(@RequestParam String league) {
        return suspensions.inLeague(memberships.leagueId(league));
    }

    @PutMapping("/games/{gameId}/players/{playerId}")
    @PreAuthorize(
            RUNS_LEAGUE
                    + "@membershipService.leagueForSeason(@membershipService.seasonForGame(#gameId)))")
    public ResponseEntity<Void> decide(
            @PathVariable long gameId,
            @PathVariable long playerId,
            @RequestBody Decision decision,
            Principal principal) {
        suspensions.decide(principal.getName(), gameId, playerId, decision.games());
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(Map.of("error", ex.getReason() == null ? "Request failed." : ex.getReason()));
    }
}
