package com.obhl.gateway.service;

import com.obhl.gateway.service.SuspensionService.Suspension;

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
import java.util.Optional;
import java.util.function.Predicate;
import java.util.stream.Collectors;

/**
 * Who is playing in each league game. The roster is read every time, so a trade or a drop takes
 * effect at once. A league with attendance switched off has no games here at all.
 */
@Service
public class AttendanceService {
    public enum Reply { GOING, OUT }

    /** gameNight is the Central date on the page where they tapped, so an old page cannot answer for a new night. */
    public record Answer(Reply reply, LocalDate gameNight) {}

    public record Club(long id, String name, String color) {}

    /**
     * One of the signed-in skater's own games. A null reply means they have not answered. While
     * suspended they cannot be Going. movedFrom is the night they answered for, when the game has
     * moved to another one since and asks again.
     */
    public record MyGame(
            long gameId,
            long teamId,
            String league,
            Club home,
            Club away,
            Instant startsAt,
            String rink,
            LocalDate gameNight,
            boolean open,
            Suspension suspension,
            Reply reply,
            LocalDate movedFrom,
            int going,
            int needed) {}

    /** Off when the league has not turned attendance on, or the season is over. Managers then see nothing at all. */
    public record TeamGames(boolean on, List<TeamGame> games) {}

    /** What the link in a reminder opens: one skater's own answer for one game. */
    public record Linked(String firstName, String lastName, MyGame game) {}

    /** A null opponent is a playoff game whose teams are not all set yet. */
    public record TeamGame(long gameId, Instant startsAt, String rink, String opponent) {}

    public record LeagueSwitch(String code, String name, boolean on, boolean emails) {}

    public record Side(long teamId, String name, int going) {}

    public record Skater(
            long playerId,
            String firstName,
            String lastName,
            Integer jerseyNumber,
            String position,
            boolean hasEmail,
            boolean remindersOff,
            Suspension suspension,
            Reply reply,
            String answeredVia,
            Instant answeredAt) {}

    /**
     * What a team's manager sees: names for their own team, and only a headcount for the opponent.
     * emails is whether players in this league get reminders.
     */
    public record GameDay(
            long gameId,
            LocalDate gameNight,
            boolean open,
            boolean emails,
            int needed,
            Side team,
            Side opponent,
            List<Skater> skaters) {}

    /** Too late, meant for another night, or Going while suspended. Carries what stands instead. */
    public static final class NotSaved extends RuntimeException {
        private static final long serialVersionUID = 1;
        private final Reply saved;
        private final LocalDate gameNight;
        private final boolean open;
        private final transient Suspension suspension;

        public NotSaved(
                String message,
                Reply saved,
                LocalDate gameNight,
                boolean open,
                Suspension suspension) {
            super(message);
            this.saved = saved;
            this.gameNight = gameNight;
            this.open = open;
            this.suspension = suspension;
        }

        public Reply saved() {
            return saved;
        }

        public LocalDate gameNight() {
            return gameNight;
        }

        public boolean open() {
            return open;
        }

        public Suspension suspension() {
            return suspension;
        }
    }

    record Game(
            long id,
            long seasonId,
            String seasonStatus,
            String status,
            Instant startsAt,
            String rink,
            String league,
            boolean emails,
            Club home,
            Club away) {
        boolean open() {
            return open(Instant.now());
        }

        boolean open(Instant now) {
            return AttendanceRules.open(seasonStatus, status, startsAt, now);
        }

        LocalDate night() {
            return AttendanceRules.night(startsAt);
        }

        boolean has(long teamId) {
            return is(home, teamId) || is(away, teamId);
        }

        static boolean is(Club club, long teamId) {
            return club != null && club.id() == teamId;
        }
    }

    /** answeredBy is the person who gave the answer that stands, or null for the link in a reminder. */
    record Row(
            long gameId,
            long teamId,
            long personId,
            String email,
            Skater skater,
            Long answeredBy,
            LocalDate movedFrom) {}

    /** A game with both teams' skaters, for the emails. */
    record Roster(Game game, List<Row> rows) {
        Club club(Row row) {
            return Game.is(game.home(), row.teamId()) ? game.home() : game.away();
        }

        int going(long teamId) {
            return AttendanceService.going(rows, teamId);
        }
    }

    private static final String SWITCH = "attendance_league_";
    private static final String EMAILS = "attendance_emails_";

    // game_date is UTC without a zone. A playoff game can be scheduled before both teams are known.
    private static final String GAMES =
            """
SELECT g.id,g.season_id,s.status AS season_status,g.status,g.game_date,g.rink,l.name AS league,e.setting_value IS NOT DISTINCT FROM 'on' AS emails,
       h.id AS home_id,h.name AS home_name,h.team_color AS home_color,a.id AS away_id,a.name AS away_name,a.team_color AS away_color
FROM games g JOIN seasons s ON s.id=g.season_id AND s.type='LEAGUE'
JOIN league_definitions l ON l.id=s.league_definition_id
JOIN app_settings o ON o.setting_key='attendance_league_'||l.code AND o.setting_value='on'
LEFT JOIN app_settings e ON e.setting_key='attendance_emails_'||l.code
LEFT JOIN teams h ON h.id=g.home_team_id LEFT JOIN teams a ON a.id=g.away_team_id
""";

    // Goalies are left out: the Goalie Coordinator handles them. Taking someone off a team in the
    // membership editor keeps their player row, so the team assignment decides who is on the list.
    // Someone added without an email address may have a made-up one ending in obhl.invalid.
    private static final String SKATERS =
            """
SELECT g.id AS game_id,g.game_date,r.team_id,r.id,r.first_name,r.last_name,r.jersey_number,r.position,
       a.reply,a.game_night,a.answered_via,a.updated_at,r.person_id,by.id AS answered_by_person,
       CASE WHEN p.email_lower NOT LIKE '%@obhl.invalid' THEN p.email_lower END AS email,
       no.email_lower IS NOT NULL AS reminders_off,sits.*
FROM games g JOIN seasons s ON s.id=g.season_id JOIN players r ON r.season_id=g.season_id AND r.team_id IN (g.home_team_id,g.away_team_id)
     AND r.is_active AND r.position IS DISTINCT FROM 'G'
JOIN league_memberships m ON m.person_id=r.person_id AND m.season_id=r.season_id AND m.status='active'
JOIN membership_teams t ON t.membership_id=m.id AND t.team_id=r.team_id AND t.assignment_role='PLAYER'
JOIN people p ON p.id=r.person_id
LEFT JOIN game_attendance a ON a.game_id=g.id AND a.team_id=r.team_id AND a.player_id=r.id
LEFT JOIN people by ON by.user_id=a.answered_by
LEFT JOIN attendance_reminders_off no ON no.email_lower=p.email_lower
"""
                    + SuspensionService.COVERING
                    + """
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
        List<Game> games =
                db.query(
                        GAMES
                                + """
WHERE g.status='scheduled' AND g.game_date>=? AND EXISTS (SELECT FROM players r
    WHERE r.id=ANY(?) AND r.season_id=g.season_id AND r.team_id IN (g.home_team_id,g.away_team_id))
ORDER BY g.game_date,g.id
""",
                        AttendanceService::game,
                        today(),
                        self.toArray(Long[]::new));
        games.removeIf(game -> !AttendanceRules.running(game.seasonStatus()));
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

    /**
     * A team's games from today on, for its manager to open one. Tonight's stays after it starts,
     * so they can still see who said what.
     */
    @Transactional(readOnly = true)
    public TeamGames teamGames(long teamId) {
        List<String> season =
                db.queryForList(
                        """
SELECT s.status FROM teams t JOIN seasons s ON s.id=t.season_id AND s.type='LEAGUE' JOIN league_definitions l ON l.id=s.league_definition_id
JOIN app_settings o ON o.setting_key=?||l.code AND o.setting_value='on' WHERE t.id=?
""",
                        String.class,
                        SWITCH,
                        teamId);
        if (season.stream().noneMatch(AttendanceRules::running))
            return new TeamGames(false, List.of());
        List<TeamGame> games =
                db
                        .query(
                                GAMES
                                        + """
WHERE g.status NOT IN ('postponed','cancelled') AND g.game_date>=? AND ? IN (g.home_team_id,g.away_team_id)
ORDER BY g.game_date,g.id
""",
                                AttendanceService::game,
                                today(),
                                teamId)
                        .stream()
                        .map(game -> teamGame(game, teamId))
                        .toList();
        return new TeamGames(true, games);
    }

    /** Games still to come, today or tomorrow, in leagues with emails on. Callers filter by start time first. */
    @Transactional(readOnly = true)
    public List<Roster> emailed(Predicate<Instant> wanted) {
        List<Game> games =
                db.query(
                        GAMES
                                + """
WHERE g.status='scheduled' AND e.setting_value='on' AND g.game_date>=? AND g.game_date<? ORDER BY g.game_date,g.id
""",
                        AttendanceService::game,
                        today(),
                        today().plusDays(3));
        games.removeIf(game -> !game.open() || !wanted.test(game.startsAt()));
        if (games.isEmpty()) return List.of();
        Map<Long, List<Row>> rows =
                rows(games.stream().map(Game::id).toList()).stream()
                        .collect(Collectors.groupingBy(Row::gameId));
        return games.stream()
                .map(game -> new Roster(game, rows.getOrDefault(game.id(), List.of())))
                .toList();
    }

    /** One game as it stands now. Empty when its league does not send emails, or attendance is off. */
    @Transactional(readOnly = true)
    public Optional<Roster> emailed(long gameId) {
        return db.query(GAMES + "WHERE g.id=?", AttendanceService::game, gameId).stream()
                .filter(Game::emails)
                .map(game -> new Roster(game, rows(List.of(gameId))))
                .findFirst();
    }

    /** Every league, whether its members see attendance, and whether they get emails about it. */
    @Transactional(readOnly = true)
    public List<LeagueSwitch> leagues() {
        return db.query(
                """
SELECT l.code,l.name,o.setting_value IS NOT DISTINCT FROM 'on' AS switched_on,e.setting_value IS NOT DISTINCT FROM 'on' AS emails
FROM league_definitions l LEFT JOIN app_settings o ON o.setting_key=?||l.code
LEFT JOIN app_settings e ON e.setting_key=?||l.code ORDER BY l.code
""",
                (rs, index) ->
                        new LeagueSwitch(
                                rs.getString("code"),
                                rs.getString("name"),
                                rs.getBoolean("switched_on"),
                                rs.getBoolean("emails")),
                SWITCH,
                EMAILS);
    }

    /**
     * Members see the change on their next page load. Turning it off keeps the saved answers, and
     * turns the emails off too, so turning it on again never starts them by surprise.
     */
    @Transactional
    public List<LeagueSwitch> turn(String username, String code, boolean on) {
        memberships.leagueId(code); // Refuses a league that does not exist.
        set(username, SWITCH + code, on);
        if (!on) set(username, EMAILS + code, false);
        return leagues();
    }

    /** Reminders to players and alerts to GMs. Only for a league where attendance is on. */
    @Transactional
    public List<LeagueSwitch> turnEmails(String username, String code, boolean on) {
        memberships.leagueId(code);
        if (on && leagues().stream().noneMatch(each -> each.code().equals(code) && each.on()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Turn on attendance first.");
        set(username, EMAILS + code, on);
        return leagues();
    }

    private void set(String username, String key, boolean on) {
        db.update(
                """
INSERT INTO app_settings(setting_key,setting_value,updated_by,updated_at)
VALUES (?,?,(SELECT id FROM users WHERE username=?),now())
ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_by=EXCLUDED.updated_by,updated_at=now()
""",
                key,
                on ? "on" : "off",
                username);
    }

    /** Callers must already have checked that this person manages the team. */
    @Transactional(readOnly = true)
    public GameDay gameDay(long gameId, long teamId) {
        return gameDay(find(gameId, teamId), teamId);
    }

    @Transactional
    public MyGame answer(String username, long gameId, Answer answer) {
        require(answer);
        long self =
                memberships
                        .playerForAccount(username, find(gameId).seasonId())
                        .orElseThrow(AttendanceService::notASkater);
        Game game = save(username, gameId, null, self, answer, "PLAYER");
        List<Row> rows = rows(List.of(gameId));
        return myGame(game, row(rows, null, self), rows);
    }

    /** Callers must already have checked the link. It keeps working until the night of the game is over. */
    @Transactional(readOnly = true)
    public Linked linked(long gameId, long playerId) {
        return linked(find(gameId), playerId);
    }

    @Transactional
    public Linked answerLinked(long gameId, long playerId, Answer answer) {
        require(answer);
        linked(gameId, playerId);
        return linked(save(null, gameId, null, playerId, answer, "EMAIL"), playerId);
    }

    /** Whether this skater's address gets reminders. Callers must already have checked the link. */
    @Transactional(readOnly = true)
    public boolean reminders(long playerId) {
        return db
                .queryForList(
                        """
SELECT NOT EXISTS (SELECT FROM attendance_reminders_off o WHERE o.email_lower=p.email_lower)
FROM players r JOIN people p ON p.id=r.person_id WHERE r.id=?
""",
                        Boolean.class,
                        playerId)
                .stream()
                .findFirst()
                .orElseThrow(AttendanceService::brokenLink);
    }

    /** For every league and season, until the same link turns them on again. */
    @Transactional
    public boolean turnReminders(long playerId, boolean on) {
        reminders(playerId); // Refuses a skater who is gone.
        db.update(
                on
                        ? """
DELETE FROM attendance_reminders_off WHERE email_lower=(SELECT p.email_lower FROM players r JOIN people p ON p.id=r.person_id WHERE r.id=?)
"""
                        : """
INSERT INTO attendance_reminders_off(email_lower) SELECT p.email_lower FROM players r JOIN people p ON p.id=r.person_id
WHERE r.id=? AND p.email_lower IS NOT NULL ON CONFLICT DO NOTHING
""",
                playerId);
        return reminders(playerId);
    }

    private Linked linked(Game game, long playerId) {
        List<Row> rows = rows(List.of(game.id()));
        Row mine =
                rows.stream()
                        .filter(row -> row.skater().playerId() == playerId)
                        .filter(row -> !game.night().isBefore(LocalDate.now(AttendanceRules.LEAGUE_TZ)))
                        .findFirst()
                        .orElseThrow(AttendanceService::brokenLink);
        return new Linked(
                mine.skater().firstName(), mine.skater().lastName(), myGame(game, mine, rows));
    }

    private static ResponseStatusException brokenLink() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "This link doesn't work anymore.");
    }

    /** A manager answers for one of their skaters. Callers must already have checked the team. */
    @Transactional
    public GameDay answerFor(
            String username, long gameId, long teamId, long playerId, Answer answer) {
        require(answer);
        boolean own =
                memberships
                        .playerForAccount(username, find(gameId, teamId).seasonId())
                        .filter(self -> self == playerId)
                        .isPresent();
        Game game = save(username, gameId, teamId, playerId, answer, own ? "PLAYER" : "GM");
        return gameDay(game, teamId);
    }

    /** The latest answer wins, whoever gave it. Returns the game as it was when the answer was saved. */
    private Game save(
            String username, long gameId, Long teamId, long playerId, Answer answer, String via) {
        // Two taps for one skater queue here, so the second compares against the first one's result.
        // A trade waits too, and cannot land between reading the roster and saving.
        db.queryForList(
                "SELECT id FROM players WHERE id=? FOR NO KEY UPDATE", Long.class, playerId);
        // Read the game only now. It may have been postponed, moved or called off while this waited,
        // and the lock keeps it as read until the answer is saved. Other skaters can still answer.
        Game game = find(gameId, GAMES + "WHERE g.id=? FOR SHARE OF g,s");
        Row row = row(rows(List.of(gameId)), teamId, playerId);
        if (!AttendanceRules.changes(
                row.skater().reply(),
                answer.reply(),
                answer.gameNight(),
                game.night(),
                game.open(),
                row.skater().suspension())) return game;
        db.update(
                """
INSERT INTO game_attendance(game_id,team_id,player_id,reply,game_night,answered_by,answered_via)
VALUES (?,?,?,?,?,(SELECT id FROM users WHERE username=?),?)
ON CONFLICT (game_id,team_id,player_id) DO UPDATE SET reply=EXCLUDED.reply,game_night=EXCLUDED.game_night,
    answered_by=EXCLUDED.answered_by,answered_via=EXCLUDED.answered_via,updated_at=now()
""",
                gameId,
                row.teamId(),
                playerId,
                answer.reply().name(),
                game.night(),
                username,
                via);
        return game;
    }

    private GameDay gameDay(Game game, long teamId) {
        List<Row> rows = rows(List.of(game.id()));
        Side home = side(game.home(), rows);
        Side away = side(game.away(), rows);
        boolean isHome = Game.is(game.home(), teamId);
        return new GameDay(
                game.id(),
                game.night(),
                game.open(),
                game.emails(),
                AttendanceRules.NEEDED_SKATERS,
                isHome ? home : away,
                isHome ? away : home,
                rows.stream().filter(row -> row.teamId() == teamId).map(Row::skater).toList());
    }

    private static TeamGame teamGame(Game game, long teamId) {
        Club opponent = Game.is(game.home(), teamId) ? game.away() : game.home();
        return new TeamGame(
                game.id(),
                game.startsAt(),
                game.rink(),
                opponent == null ? null : opponent.name());
    }

    private static Side side(Club club, List<Row> rows) {
        return club == null ? null : new Side(club.id(), club.name(), going(rows, club.id()));
    }

    /** The start of today in Central, the way game_date stores it. */
    private static LocalDateTime today() {
        return LocalDate.now(AttendanceRules.LEAGUE_TZ)
                .atStartOfDay(AttendanceRules.LEAGUE_TZ)
                .withZoneSameInstant(ZoneOffset.UTC)
                .toLocalDateTime();
    }

    private static MyGame myGame(Game game, Row mine, List<Row> rows) {
        return new MyGame(
                game.id(),
                mine.teamId(),
                game.league(),
                game.home(),
                game.away(),
                game.startsAt(),
                game.rink(),
                game.night(),
                game.open(),
                mine.skater().suspension(),
                mine.skater().reply(),
                mine.movedFrom(),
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
        return find(gameId, GAMES + "WHERE g.id=?");
    }

    private Game find(long gameId, String query) {
        return db.query(query, AttendanceService::game, gameId).stream()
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
                rs.getString("season_status"),
                rs.getString("status"),
                startsAt(rs),
                rs.getString("rink"),
                rs.getString("league"),
                rs.getBoolean("emails"),
                club(rs, "home"),
                club(rs, "away"));
    }

    private static Club club(ResultSet rs, String side) throws SQLException {
        Long id = rs.getObject(side + "_id", Long.class);
        return id == null
                ? null
                : new Club(id, rs.getString(side + "_name"), rs.getString(side + "_color"));
    }

    private static Row row(ResultSet rs, int index) throws SQLException {
        String saved = rs.getString("reply");
        LocalDate answeredFor = rs.getObject("game_night", LocalDate.class);
        Suspension suspension = SuspensionService.covering(rs);
        Reply reply =
                saved == null
                        ? null
                        : AttendanceRules.current(
                                Reply.valueOf(saved),
                                answeredFor,
                                startsAt(rs),
                                suspension != null);
        String email = rs.getString("email");
        boolean moved = saved != null && !AttendanceRules.night(startsAt(rs)).equals(answeredFor);
        return new Row(
                rs.getLong("game_id"),
                rs.getLong("team_id"),
                rs.getLong("person_id"),
                email,
                new Skater(
                        rs.getLong("id"),
                        rs.getString("first_name"),
                        rs.getString("last_name"),
                        rs.getObject("jersey_number", Integer.class),
                        rs.getString("position"),
                        email != null,
                        rs.getBoolean("reminders_off"),
                        suspension,
                        reply,
                        reply == null ? null : rs.getString("answered_via"),
                        reply == null
                                ? null
                                : rs.getObject("updated_at", OffsetDateTime.class).toInstant()),
                rs.getObject("answered_by_person", Long.class),
                moved ? answeredFor : null);
    }

    private static Instant startsAt(ResultSet rs) throws SQLException {
        return rs.getObject("game_date", LocalDateTime.class).toInstant(ZoneOffset.UTC);
    }

    private static void require(Answer answer) {
        if (answer == null || answer.reply() == null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose Going or Out.");
        if (answer.gameNight() == null)
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Say which night this answer is for.");
    }

    private static ResponseStatusException notASkater() {
        return new ResponseStatusException(
                HttpStatus.FORBIDDEN, "Only this team's skaters can be marked Going or Out.");
    }
}
