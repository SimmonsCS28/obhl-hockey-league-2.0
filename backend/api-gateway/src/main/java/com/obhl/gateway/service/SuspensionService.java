package com.obhl.gateway.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Who is sitting out. Live scoring records which rule a player broke and for how many games
 * (League Rules 15). Which games those are is read from the schedule every time, so postponing or
 * moving one never leaves the wrong game covered.
 */
@Service
public class SuspensionService {
    /**
     * Why someone is out of a game. night is when it happened. games is how many they miss and game
     * is which of them this is. Both are null when they are out until the league decides.
     */
    public record Suspension(String reason, LocalDate night, Integer games, Integer game) {}

    /**
     * For the league's list. games is what applies now: the league's decision, or else ruleGames,
     * what the rules say.
     */
    public record Listed(
            long gameId,
            long playerId,
            String firstName,
            String lastName,
            String team,
            LocalDate night,
            String reason,
            Integer games,
            Integer ruleGames,
            boolean decidedByLeague,
            int served,
            boolean over) {}

    // Every suspension on record. The league can also suspend someone on its own, or lift one (0 games).
    private static final String SUSPENSIONS =
            """
SELECT p.game_id,p.player_id,o.person_id,o.first_name,o.last_name,o.team_id,e.game_date,e.season_id,s.status AS season_status,
       s.league_definition_id AS league_id,s.type,COALESCE(p.suspension_reason,'LEAGUE_DECISION') AS reason,
       COALESCE(p.ruled_games,p.suspended_games) AS games,p.suspended_games AS rule_games,p.ruled_games IS NOT NULL AS decided
FROM penalty_tracking p JOIN games e ON e.id=p.game_id JOIN seasons s ON s.id=e.season_id JOIN players o ON o.id=p.player_id
WHERE p.suspension_reason IS NOT NULL OR p.ruled_games IS NOT NULL
""";

    // Games that person's team has in the same league after the suspension x, this season or a later
    // one. A postponed or cancelled game is not one of them.
    private static final String GAMES_SINCE =
            """
SELECT count(*)::int FROM players c JOIN seasons cs ON cs.id=c.season_id AND cs.type=x.type AND cs.status<>'cancelled'
    JOIN games n ON n.season_id=c.season_id AND c.team_id IN (n.home_team_id,n.away_team_id)
WHERE c.person_id=x.person_id AND cs.league_definition_id=x.league_id AND n.game_date>x.game_date
  AND n.status NOT IN ('postponed','cancelled')
""";

    /**
     * Joins the suspension that keeps skater r out of game g in season s, if there is one. A match
     * penalty or a fight counts in every league. A second suspension ends with its season.
     */
    static final String COVERING =
            """
LEFT JOIN LATERAL (SELECT x.reason AS out_reason,x.game_date AS out_since,x.games AS out_games,
        CASE WHEN x.games IS NOT NULL THEN x.number END AS out_number
    FROM (SELECT x.*,(%s AND (n.game_date,n.id)<=(g.game_date,g.id)) AS number FROM (%s) x
        WHERE x.person_id=r.person_id AND x.game_date<g.game_date) x
    WHERE CASE WHEN x.games IS NOT NULL THEN x.number BETWEEN 1 AND x.games AND x.league_id=s.league_definition_id AND x.type=s.type
        ELSE x.reason IN ('MATCH_PENALTY','FIGHTING') OR x.season_id=g.season_id END
    ORDER BY x.games IS NOT NULL,x.games-x.number DESC LIMIT 1) sits ON g.status NOT IN ('postponed','cancelled')
"""
                    .formatted(GAMES_SINCE.strip(), SUSPENSIONS.strip());

    private static final String LISTED =
            """
SELECT * FROM (SELECT x.*,t.name AS team,(%s AND n.game_date<now() AT TIME ZONE 'UTC') AS served
    FROM (%s) x LEFT JOIN teams t ON t.id=x.team_id WHERE x.league_id=?) x ORDER BY game_date DESC,last_name,first_name
"""
                    .formatted(GAMES_SINCE.strip(), SUSPENSIONS.strip());

    private final JdbcTemplate db;
    private final RestTemplate http;
    private final String gameService;
    private final String serviceKey;

    public SuspensionService(
            JdbcTemplate db,
            RestTemplate http,
            @Value("${game.service.url:http://localhost:8002}") String gameService,
            @Value("${internal.service.key}") String serviceKey) {
        this.db = db;
        this.http = http;
        this.gameService = gameService;
        this.serviceKey = serviceKey;
    }

    /** Everything not finished yet, and what has finished in a season still being played. */
    public List<Listed> inLeague(long leagueId) {
        return db.query(LISTED, SuspensionService::listed, leagueId).stream()
                .filter(Objects::nonNull)
                .toList();
    }

    /**
     * What the league decided, counted in games after the one where it happened. Zero lifts the
     * suspension, and null goes back to what the rules say. Callers must already have checked that
     * this person runs the league.
     */
    public void decide(String username, long gameId, long playerId, Integer games) {
        if (games != null && (games < 0 || games > 99))
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Choose how many games, from 0 to 99.");
        Long team =
                db
                        .queryForList(
                                """
SELECT r.team_id FROM players r JOIN games g ON g.id=? AND g.season_id=r.season_id AND r.team_id IN (g.home_team_id,g.away_team_id)
WHERE r.id=?
""",
                                Long.class,
                                gameId,
                                playerId)
                        .stream()
                        .findFirst()
                        .orElseThrow(
                                () ->
                                        new ResponseStatusException(
                                                HttpStatus.NOT_FOUND,
                                                "That player's team is not in this game."));
        Map<String, Object> ruling = new HashMap<>();
        ruling.put("teamId", team);
        ruling.put("games", games);
        ruling.put(
                "ruledBy",
                db.queryForObject("SELECT id FROM users WHERE username=?", Long.class, username));
        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Internal-Service-Key", serviceKey);
        http.exchange(
                gameService + "/api/v1/internal/suspensions/games/{game}/players/{player}",
                HttpMethod.PUT,
                new HttpEntity<>(ruling, headers),
                Void.class,
                gameId,
                playerId);
    }

    /** Reads what COVERING joined, or null when nothing keeps them out. */
    static Suspension covering(ResultSet rs) throws SQLException {
        String reason = rs.getString("out_reason");
        return reason == null
                ? null
                : new Suspension(
                        reason,
                        night(rs, "out_since"),
                        rs.getObject("out_games", Integer.class),
                        rs.getObject("out_number", Integer.class));
    }

    /** Null once it is over and so is its season. */
    private static Listed listed(ResultSet rs, int index) throws SQLException {
        String reason = rs.getString("reason");
        Integer games = rs.getObject("games", Integer.class);
        int served = rs.getInt("served");
        boolean running = AttendanceRules.running(rs.getString("season_status"));
        boolean over =
                games != null
                        ? served >= games
                        : !running && "SECOND_SUSPENSION".equals(reason);
        if (over && !running) return null;
        return new Listed(
                        rs.getLong("game_id"),
                        rs.getLong("player_id"),
                        rs.getString("first_name"),
                        rs.getString("last_name"),
                        rs.getString("team"),
                        night(rs, "game_date"),
                        reason,
                        games,
                        rs.getObject("rule_games", Integer.class),
                        rs.getBoolean("decided"),
                        served,
                        over);
    }

    private static LocalDate night(ResultSet rs, String column) throws SQLException {
        return AttendanceRules.night(
                rs.getObject(column, LocalDateTime.class).toInstant(ZoneOffset.UTC));
    }
}
