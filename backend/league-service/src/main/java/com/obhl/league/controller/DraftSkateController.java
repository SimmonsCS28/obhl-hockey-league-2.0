package com.obhl.league.controller;

import java.io.IOException;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.obhl.league.service.DraftRefusedException;
import com.obhl.league.service.DraftSkateService;
import com.obhl.league.service.ExcelParserService;

import lombok.RequiredArgsConstructor;

/**
 * The draft skate. The gateway sends a commissioner here through /api/league, after checking that
 * the skate is theirs, and a GM through the public /api/v1/auth/draft-skate, where the token is the check.
 */
@RestController
@RequestMapping("/draft-skate")
@RequiredArgsConstructor
public class DraftSkateController {

    private final DraftSkateService skates;
    private final ExcelParserService excelParserService;

    @ExceptionHandler(DraftRefusedException.class)
    public ResponseEntity<?> refused(DraftRefusedException e) {
        return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getMessage()));
    }

    // ===== The commissioner =====

    /** {@code skate} is empty when the league has none going. */
    public record Current(DraftSkateService.Skate skate) {}

    @GetMapping
    public Current current(@RequestParam Long leagueId) {
        return new Current(skates.current(leagueId));
    }

    @PostMapping("/registration")
    public ResponseEntity<?> addFile(@RequestParam Long leagueId, @RequestParam("file") MultipartFile file) {
        String name = file.getOriginalFilename() == null ? "registration" : file.getOriginalFilename();
        try {
            return ResponseEntity.ok(skates.addFile(leagueId, name, excelParserService.parseNewToLeague(file)));
        } catch (IOException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PutMapping("/{id}/rookies")
    public DraftSkateService.Skate editRookies(@PathVariable Long id, @RequestBody Map<Long, DraftSkateService.RookieEdit> edits) {
        return skates.editRookies(id, edits);
    }

    @DeleteMapping("/{id}/rookies/{rookieId}")
    public DraftSkateService.Skate removeRookie(@PathVariable Long id, @PathVariable Long rookieId) {
        return skates.removeRookie(id, rookieId);
    }

    @PostMapping("/{id}/link")
    public DraftSkateService.Skate replaceLink(@PathVariable Long id) {
        return skates.replaceLink(id);
    }

    @PostMapping("/{id}/gms/{gmId}/reopen")
    public DraftSkateService.Skate reopenGm(@PathVariable Long id, @PathVariable Long gmId) {
        return skates.reopenGm(id, gmId);
    }

    @DeleteMapping("/{id}/gms/{gmId}")
    public DraftSkateService.Skate removeGm(@PathVariable Long id, @PathVariable Long gmId) {
        return skates.removeGm(id, gmId);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> discard(@PathVariable Long id) {
        skates.discard(id);
        return ResponseEntity.noContent().build();
    }

    // ===== A GM, with a link =====

    public record Join(String token, String name) {}

    public record Ratings(String token, Map<Long, Integer> ratings) {}

    @GetMapping("/join")
    public Map<String, String> leagueOf(@RequestParam("t") String token) {
        return Map.of("league", skates.leagueOf(token));
    }

    @PostMapping("/join")
    public Map<String, String> join(@RequestBody Join request) {
        return Map.of("token", skates.join(request.token(), request.name()));
    }

    @GetMapping("/sheet")
    public DraftSkateService.Sheet sheet(@RequestParam("t") String token) {
        return skates.sheet(token);
    }

    @PutMapping("/sheet")
    public DraftSkateService.Sheet rate(@RequestBody Ratings request) {
        return skates.rate(request.token(), request.ratings() == null ? Map.of() : request.ratings());
    }

    public record AddSkater(String token, DraftSkateService.NewSkater skater) {}

    @PostMapping("/sheet/skaters")
    public DraftSkateService.Sheet addSkater(@RequestBody AddSkater request) {
        return skates.addSkater(request.token(), request.skater());
    }

    @PostMapping("/sheet/finalize")
    public DraftSkateService.Sheet finalizeSheet(@RequestBody Ratings request) {
        return skates.finalizeSheet(request.token());
    }
}
