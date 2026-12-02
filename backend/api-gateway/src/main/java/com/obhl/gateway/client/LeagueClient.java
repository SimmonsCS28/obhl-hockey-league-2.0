package com.obhl.gateway.client;

import java.util.Map;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;

@FeignClient(name = "league-service", url = "${league.service.url:http://localhost:8001}")
public interface LeagueClient {

    @PostMapping("/api/v1/seasons")
    Map<String, Object> createSeason(@RequestBody Map<String, Object> season);

    @GetMapping("/api/v1/seasons/active")
    Map<String, Object> getActiveSeason();

    /** type = LEAGUE (league-service's default), TOURNAMENT, or ALL. */
    @GetMapping("/api/v1/seasons")
    java.util.List<Map<String, Object>> getSeasons(@org.springframework.web.bind.annotation.RequestParam("type") String type);

    @GetMapping("/api/v1/teams/{teamId}")
    Map<String, Object> getTeam(@PathVariable("teamId") Long teamId);

    // Announcements
    @GetMapping("/api/v1/announcements")
    java.util.List<com.obhl.gateway.dto.AnnouncementDTO> getAnnouncements(@org.springframework.web.bind.annotation.RequestParam(value = "activeOnly", required = false, defaultValue = "false") boolean activeOnly,
            @org.springframework.web.bind.annotation.RequestParam(value = "leagueDefinitionId", required = false) Long leagueDefinitionId);

    @PostMapping("/api/v1/announcements")
    com.obhl.gateway.dto.AnnouncementDTO createAnnouncement(@RequestBody com.obhl.gateway.dto.AnnouncementCreateDTO dto);

    @org.springframework.web.bind.annotation.PutMapping("/api/v1/announcements/{id}")
    com.obhl.gateway.dto.AnnouncementDTO updateAnnouncement(@PathVariable("id") Integer id, @RequestBody com.obhl.gateway.dto.AnnouncementCreateDTO dto);

    @org.springframework.web.bind.annotation.PatchMapping("/api/v1/announcements/{id}/toggle")
    com.obhl.gateway.dto.AnnouncementDTO toggleActive(@PathVariable("id") Integer id, @org.springframework.web.bind.annotation.RequestParam("active") boolean active);

    @org.springframework.web.bind.annotation.DeleteMapping("/api/v1/announcements/{id}")
    void deleteAnnouncement(@PathVariable("id") Integer id);
}
