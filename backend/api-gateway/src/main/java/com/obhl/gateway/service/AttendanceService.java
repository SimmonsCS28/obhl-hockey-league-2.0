package com.obhl.gateway.service;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;

/**
 * Who is playing in each league game. The roster is read every time, so a trade or a drop takes
 * effect at once. A league with attendance switched off has no games here at all.
 */
@Service
public class AttendanceService {
    public enum Reply { GOING, OUT }

    public record Answer(Reply reply) {}

    /** One of the signed-in skater's own games. A null reply means they have not answered. */
    public record MyGame(long gameId, long teamId, boolean open, Reply reply, int going, int needed) {}

    public record Side(long teamId, String name, int going) {}

    public record Skater(
            long playerId,
            String firstName,
            String lastName,
            Integer jerseyNumber,
            Reply reply,
            String answeredVia,
            Instant answeredAt) {}

    /** What a team's manager sees: names for their own team, and only a headcount for the opponent. */
    public record GameDay(
            long gameId, boolean open, int needed, Side team, Side opponent, List<Skater> skaters) {}

    /** The change arrived too late and was not saved. Carries the answer that stands. */
    public static final class AnswersClosed extends RuntimeException {
        private static final long serialVersionUID = 1;
        private final Reply saved;

        public AnswersClosed(Reply saved) {
            super("Answers are closed for this game. The change was not saved.");
            this.saved = saved;
        }

        public Reply saved() {
            return saved;
        }
    }

    private record Game(
            long id,
            long seasonId,
            String status,
            Instant startsAt,
            Long homeId,
            String homeName,
            Long awayId,
            String awayName) {
        boolean open() {
            return AttendanceRules.open(status, startsAt, Instant.now());
        }

        boolean has(long teamId) {
            return Objects.equals(homeId, teamId) || Objects.equals(awayId, teamId);
        }
    }

    private record Row(long gameId, long teamId, Skater skater) {}

    // game_date is UTC without a zone. A playoff game can be scheduled before both teams are known.
    private static final String GAMES =
            """
SELECT g.id,g.season_id,g.status,g.game_date,h.id AS home_id,h.name AS home_name,a.id AS away_id,a.name AS away_name
FROM games g JOIN seasons s ON s.id=g.season_id AND s.type='LEAGUE'
JOIN league_definitions l ON l.id=s.league_definition_id
JOIN app_settings o ON o.setting_key='attendance_league_'||l.code AND o.setting_value='on'
LEFT JOIN teams h ON h.id=g.home_team_id LEFT JOIN teams a ON a.id=g.away_team_id
""";

    // Goalies are left out: the Goalie Coordinator handles them.
    private static final String SKATERS =
            """
SELECT g.id AS game_id,g.game_date,r.team_id,r.id,r.first_name,r.last_name,r.jersey_number,
       a.reply,a.game_night,a.answered_via,a.updated_at
FROM games g JOIN players r ON r.season_id=g.season_id AND r.team_id IN (g.home_team_id,g.away_team_id)
     AND r.is_active AND r.position IS DISTINCT FROM 'G'
JOIN league_memberships m ON m.person_id=r.person_id AND m.season_id=r.season_id AND m.status='active'
LEFT JOIN game_attendance a ON a.game_id=g.id AND a.team_id=r.team_id AND a.player_id=r.id
WHERE g.id=ANY(?) ORDER BY r.last_name,r.first_name,r.id
""";

    private final JdbcTemplate db;
    private final MembershipService memberships;

    public AttendanceService(JdbcTemplate db, MembershipService memberships) {
        this.db = db;
        this.memberships = memberships;
    }

    /** The signed-in person's scheduled games from today on, in every league where they skate. */
    @Transactional(readOnly = true)
    public List<MyGame> mine(String username) {
        List<Long> self =
                db.queryForList(
                        """
SELECT r.id FROM players r JOIN people p ON p.id=r.person_id JOIN users u ON u.id=p.user_id WHERE u.username=?
""",
                        Long.class,
                        username);
        LocalDateTime today =
                LocalDate.now(AttendanceRules.LEAGUE_TZ)
                        .atStartOfDay(AttendanceRules.LEAGUE_TZ)
                        .withZoneSameInstant(ZoneOffset.UTC)
                        .toLocalDateTime();
        List<Game> games =
                db.query(
                        GAMES
                                + """
WHERE g.status='scheduled' AND g.game_date>=? AND EXISTS (SELECT FROM players r
    WHERE r.id=ANY(?) AND r.season_id=g.season_id AND r.team_id IN (g.home_team_id,g.away_team_id))
ORDER BY g.game_date,g.id
""",
                        AttendanceService::game,
                        today,
                        self.toArray(Long[]::new));
        if (games.isEmpty()) return List.of();
        Map<Long, List<Row>> rows =
                rows(games.stream().map(Game::id).toList()).stream()
                        .collect(Collectors.groupingBy(Row::gameId));
        return games.stream()
                .flatMap(
                        game -> {
                            List<Row> both = rows.getOrDefault(game.id(), List.of());
                            return both.stream()
                                    .filter(row -> self.contains(row.skater().playerId()))
                                    .map(row -> myGame(game, row, both));
                        })
                .toList();
    }

    /** Callers must already have checked that this person manages the team. */
    @Transactional(readOnly = true)
    public GameDay gameDay(long gameId, long teamId) {
        return gameDay(find(gameId, teamId), teamId);
    }

    @Transactional
    public MyGame answer(String username, long gameId, Answer answer) {
        Reply reply = require(answer);
        Game game = find(gameId);
        long self =
                memberships
                        .playerForAccount(username, game.seasonId())
                        .orElseThrow(AttendanceService::notASkater);
        save(username, game, null, self, reply, "PLAYER");
        List<Row> rows = rows(List.of(gameId));
        return myGame(game, row(rows, null, self), rows);
    }

    /** A manager answers for one of their skaters. Callers must already have checked the team. */
    @Transactional
    public GameDay answerFor(
            String username, long gameId, long teamId, long playerId, Answer answer) {
        Reply reply = require(answer);
        Game game = find(gameId, teamId);
        boolean own =
                memberships
                        .playerForAccount(username, game.seasonId())
                        .filter(self -> self == playerId)
                        .isPresent();
        save(username, game, teamId, playerId, reply, own ? "PLAYER" : "GM");
        return gameDay(game, teamId);
    }

    /** The latest answer wins, whoever gave it. */
    private void save(
            String username, Game game, Long teamId, long playerId, Reply reply, String via) {
        // Two taps for one skater queue here, so the second compares against the first one's result.
        // A trade waits too, and cannot land between reading the roster and saving.
        db.queryForList(
                "SELECT id FROM players WHERE id=? FOR NO KEY UPDATE", Long.class, playerId);
        Row row = row(rows(List.of(game.id())), teamId, playerId);
        if (!AttendanceRules.changes(row.skater().reply(), reply, game.open())) return;
        db.update(
                """
INSERT INTO game_attendance(game_id,team_id,player_id,reply,game_night,answered_by,answered_via)
VALUES (?,?,?,?,?,(SELECT id FROM users WHERE username=?),?)
ON CONFLICT (game_id,team_id,player_id) DO UPDATE SET reply=EXCLUDED.reply,game_night=EXCLUDED.game_night,
    answered_by=EXCLUDED.answered_by,answered_via=EXCLUDED.answered_via,updated_at=now()
""",
                game.id(),
                row.teamId(),
                playerId,
                reply.name(),
                AttendanceRules.night(game.startsAt()),
                username,
                via);
    }

    private GameDay gameDay(Game game, long teamId) {
        List<Row> rows = rows(List.of(game.id()));
        Side home = side(game.homeId(), game.homeName(), rows);
        Side away = side(game.awayId(), game.awayName(), rows);
        boolean isHome = Objects.equals(game.homeId(), teamId);
        return new GameDay(
                game.id(),
                game.open(),
                AttendanceRules.NEEDED_SKATERS,
                isHome ? home : away,
                isHome ? away : home,
                rows.stream().filter(row -> row.teamId() == teamId).map(Row::skater).toList());
    }

    private static Side side(Long teamId, String name, List<Row> rows) {
        return teamId == null ? null : new Side(teamId, name, going(rows, teamId));
    }

    private static MyGame myGame(Game game, Row mine, List<Row> rows) {
        return new MyGame(
                game.id(),
                mine.teamId(),
                game.open(),
                mine.skater().reply(),
                going(rows, mine.teamId()),
                AttendanceRules.NEEDED_SKATERS);
    }

    private static int going(List<Row> rows, long teamId) {
        return (int)
                rows.stream()
                        .filter(row -> row.teamId() == teamId)
                        .filter(row -> row.skater().reply() == Reply.GOING)
                        .count();
    }

    private static Row row(List<Row> rows, Long teamId, long playerId) {
        return rows.stream()
                .filter(row -> row.skater().playerId() == playerId)
                .filter(row -> teamId == null || row.teamId() == teamId)
                .findFirst()
                .orElseThrow(AttendanceService::notASkater);
    }

    private Game find(long gameId, long teamId) {
        Game game = find(gameId);
        if (!game.has(teamId))
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "That team is not playing in this game.");
        return game;
    }

    private Game find(long gameId) {
        return db.query(GAMES + "WHERE g.id=?", AttendanceService::game, gameId).stream()
                .findFirst()
                .orElseThrow(
                        () ->
                                new ResponseStatusException(
                                        HttpStatus.NOT_FOUND,
                                        "Attendance is not available for this game."));
    }

    private List<Row> rows(Collection<Long> gameIds) {
        return db.query(SKATERS, AttendanceService::row, (Object) gameIds.toArray(Long[]::new));
    }

    private static Game game(ResultSet rs, int index) throws SQLException {
        return new Game(
                rs.getLong("id"),
                rs.getLong("season_id"),
                rs.getString("status"),
                startsAt(rs),
                rs.getObject("home_id", Long.class),
                rs.getString("home_name"),
                rs.getObject("away_id", Long.class),
                rs.getString("away_name"));
    }

    private static Row row(ResultSet rs, int index) throws SQLException {
        String saved = rs.getString("reply");
        Reply reply =
                saved == null
                        ? null
                        : AttendanceRules.current(
                                Reply.valueOf(saved),
                                rs.getObject("game_night", LocalDate.class),
                                startsAt(rs));
        return new Row(
                rs.getLong("game_id"),
                rs.getLong("team_id"),
                new Skater(
                        rs.getLong("id"),
                        rs.getString("first_name"),
                        rs.getString("last_name"),
                        rs.getObject("jersey_number", Integer.class),
                        reply,
                        reply == null ? null : rs.getString("answered_via"),
                        reply == null
                                ? null
                                : rs.getObject("updated_at", OffsetDateTime.class).toInstant()));
    }

    private static Instant startsAt(ResultSet rs) throws SQLException {
        return rs.getObject("game_date", LocalDateTime.class).toInstant(ZoneOffset.UTC);
    }

    private static Reply require(Answer answer) {
        if (answer == null || answer.reply() == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose Going or Out.");
        return answer.reply();
    }

    private static ResponseStatusException notASkater() {
        return new ResponseStatusException(
                HttpStatus.FORBIDDEN, "Only this team's skaters can be marked Going or Out.");
    }
}
