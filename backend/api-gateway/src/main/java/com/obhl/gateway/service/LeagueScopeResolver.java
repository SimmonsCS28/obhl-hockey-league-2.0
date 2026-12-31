package com.obhl.gateway.service;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/** Derives authority only on routes that consume the same resource or collection scope. */
@Service
public class LeagueScopeResolver {
    private final JdbcTemplate jdbc;

    public LeagueScopeResolver(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    private record Resource(Pattern path, String sql) {
        Resource(String path, String sql) {
            this(Pattern.compile(path + "(?:/|$)"), sql);
        }
    }

    private static final List<Resource> RESOURCES =
            List.of(
                    new Resource("/games/(\\d+)", "SELECT season_id FROM games WHERE id=?"),
                    new Resource("/players/(\\d+)", "SELECT season_id FROM players WHERE id=?"),
                    new Resource(
                            "/(?:teams|team)/(\\d+)", "SELECT season_id FROM teams WHERE id=?"),
                    new Resource(
                            "/(?:coordinator/assignments|shifts)/(\\d+)",
                            "SELECT g.season_id FROM shift_assignments a JOIN games g ON"
                                    + " g.id=a.game_id WHERE a.id=?"),
                    new Resource(
                            "/slots/(\\d+)-(?:REF|SCOREKEEPER)-[12]/signup",
                            "SELECT season_id FROM games WHERE id=?"),
                    new Resource(
                            "/shifts/(?:referee|scorekeeper)/(\\d+)",
                            "SELECT season_id FROM games WHERE id=?"),
                    new Resource(
                            "/(?:seasons|games/season)/(\\d+)",
                            "SELECT id FROM seasons WHERE id=?"));

    private static final Set<String> BODY_PATHS =
            Set.of(
                    "/api/v1/games",
                    "/api/v1/games/generate",
                    "/api/v1/goalie/availability",
                    "/api/v1/teams",
                    "/api/v1/coordinator/propose",
                    "/api/v1/coordinator/admin-assign");
    private static final Set<String> SEASON_LISTS =
            Set.of(
                    "/api/v1/open-slots",
                    "/api/v1/users",
                    "/api/v1/goalie/availability",
                    "/api/v1/goalies/performance",
                    "/api/v1/games/upload-slots",
                    "/api/v1/shifts/referee/available",
                    "/api/v1/shifts/scorekeeper/available",
                    "/api/v1/shifts/goalie/game-days",
                    "/api/v1/coordinator/availability",
                    "/api/v1/coordinator/notification-settings",
                    "/api/v1/coordinator/assignments",
                    "/api/v1/coordinator/staff-teams",
                    "/api/v1/coordinator/goalie-availability",
                    "/api/v1/coordinator/goalie-nights-out",
                    "/api/v1/coordinator/goalie/auto-propose",
                    "/api/v1/coordinator/goalie/season-roster",
                    "/api/v1/coordinator/goalie/send-confirmations",
                    "/api/v1/coordinator/publish");

    public boolean needsBody(String path) {
        return BODY_PATHS.contains(path)
                || path.matches("/api/v1/(?:games|teams|players)/\\d+(?:/.*)?");
    }

    public Long resolve(HttpServletRequest request, JsonNode body) {
        String path = request.getRequestURI();
        Set<Long> scopes = new HashSet<>();
        boolean resourceRoute = false;
        for (Resource resource : RESOURCES) {
            var match = resource.path().matcher(path);
            if (match.find()) {
                resourceRoute = true;
                lookup(scopes, resource.sql(), Long.parseLong(match.group(1)));
            }
        }
        if (resourceRoute
                || SEASON_LISTS.contains(path)
                || BODY_PATHS.contains(path)
                || path.matches("/api/v1/(?:users/[0-9]+|goalies/[0-9]+/career)")) {
            String season = request.getParameter("seasonId");
            if (season != null) scopes.add(Long.valueOf(season));
        }
        if (path.startsWith("/api/v1/coordinator/") && request.getParameter("gameId") != null) {
            lookup(
                    scopes,
                    "SELECT season_id FROM games WHERE id=?",
                    Long.parseLong(request.getParameter("gameId")));
        }
        if (body != null && needsBody(path)) {
            if (body.hasNonNull("seasonId"))
                scopes.add(Long.valueOf(body.get("seasonId").asText()));
            for (String key : List.of("gameId", "playerId", "teamId", "homeTeamId", "awayTeamId")) {
                if (!body.hasNonNull(key)) continue;
                String table =
                        key.equals("gameId")
                                ? "games"
                                : key.equals("playerId") ? "players" : "teams";
                lookup(
                        scopes,
                        "SELECT season_id FROM " + table + " WHERE id=?",
                        Long.parseLong(body.get(key).asText()));
            }
        }
        if (scopes.size() > 1)
            throw new IllegalArgumentException("Request combines different league sessions");
        return scopes.stream().findFirst().orElse(null);
    }

    private void lookup(Set<Long> scopes, String sql, long id) {
        List<Long> matches = jdbc.queryForList(sql, Long.class, id);
        if (matches.size() != 1 || matches.getFirst() == null)
            throw new IllegalArgumentException("Unknown competition resource");
        scopes.add(matches.getFirst());
    }
}
