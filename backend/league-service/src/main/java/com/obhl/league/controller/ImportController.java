package com.obhl.league.controller;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.obhl.league.service.DraftRefusedException;
import com.obhl.league.service.ExcelParserService;
import com.obhl.league.service.LeagueReferees;
import com.obhl.league.service.ProfileAges;

import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/import")
@RequiredArgsConstructor
@CrossOrigin(originPatterns = "*", allowCredentials = "false")
public class ImportController {

    private final ExcelParserService excelParserService;
    private final LeagueReferees leagueReferees;
    private final ProfileAges profileAges;

    @PostMapping("/registration")
    public ResponseEntity<?> importRegistrationFile(
            @RequestParam("file") MultipartFile file, @RequestParam Long leagueId) {
        try {
            List<Map<String, Object>> players = excelParserService.parseRegistrationFile(file, leagueId,
                    leagueReferees.of(leagueId));
            profileAges.fillIn(players);
            return ResponseEntity.ok(players);
        } catch (IOException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @ExceptionHandler(DraftRefusedException.class)
    public ResponseEntity<?> refused(DraftRefusedException e) {
        return ResponseEntity.status(e.getStatus()).body(Map.of("error", e.getMessage()));
    }
}
