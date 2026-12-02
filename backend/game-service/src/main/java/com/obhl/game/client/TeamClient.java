package com.obhl.game.client;

import java.util.Map;

import org.springframework.cloud.openfeign.FeignClient;

import com.obhl.game.config.FeignClientConfig;

@FeignClient(name = "api-gateway", url = "${application.config.api-gateway-url:http://localhost:8000}", configuration = FeignClientConfig.class)
public interface TeamClient {

        @org.springframework.web.bind.annotation.GetMapping("/api/v1/teams")
        java.util.List<com.obhl.game.dto.TeamResponse> getTeams(
                        @org.springframework.web.bind.annotation.RequestParam("seasonId") Long seasonId);
}
