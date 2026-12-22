package com.obhl.game.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.obhl.game.dto.GameDto;
import com.obhl.game.service.PenaltyValidator;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

/** For the gateway only, which checks who may decide. Not under /games, which it forwards as is. */
@RestController
@RequestMapping("${api.v1.prefix}/internal/suspensions")
@RequiredArgsConstructor
public class SuspensionController {
    private final PenaltyValidator penaltyValidator;

    @PutMapping("/games/{gameId}/players/{playerId}")
    public ResponseEntity<Void> rule(
            @PathVariable Long gameId, @PathVariable Long playerId, @Valid @RequestBody GameDto.Ruling ruling) {
        penaltyValidator.rule(playerId, gameId, ruling.getTeamId(), ruling.getGames(), ruling.getRuledBy());
        return ResponseEntity.noContent().build();
    }
}
