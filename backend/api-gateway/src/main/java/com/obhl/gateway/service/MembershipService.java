package com.obhl.gateway.service;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.*;

/** Roster roles belong to a competition. Ongoing appointments belong to its host league. */
@Service
public class MembershipService {
    private final JdbcTemplate jdbc;

    public MembershipService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Membership(
            long id,
            long seasonId,
            long sessionId,
            String sessionName,
            String leagueCode,
            String status,
            List<String> roles,
            List<Long> teamIds) {}

    public List<Membership> forUsername(String username) {
        return jdbc.query(
                """
SELECT m.id, s.id, coalesce(c.id,0), coalesce(c.name,s.name), l.code, coalesce(m.status,'active'),
       ARRAY(SELECT role_code FROM competition_roles cr WHERE cr.person_id=p.id AND cr.season_id=s.id ORDER BY role_code),
       ARRAY(SELECT DISTINCT team_id FROM membership_teams WHERE membership_id=m.id ORDER BY team_id)
FROM people p JOIN users u ON u.id=p.user_id CROSS JOIN seasons s
JOIN league_definitions l ON l.id=s.league_definition_id LEFT JOIN calendar_sessions c ON c.id=s.session_id
LEFT JOIN league_memberships m ON m.person_id=p.id AND m.season_id=s.id
WHERE u.username=? AND (m.id IS NOT NULL OR EXISTS
    (SELECT FROM league_roles lr WHERE lr.person_id=p.id AND lr.league_definition_id=l.id))
ORDER BY s.start_date DESC,l.code
""",
                (rs, n) ->
                        new Membership(
                                rs.getLong(1),
                                rs.getLong(2),
                                rs.getLong(3),
                                rs.getString(4),
                                rs.getString(5),
                                rs.getString(6),
                                List.of((String[]) rs.getArray(7).getArray()),
                                List.of((Long[]) rs.getArray(8).getArray())),
                username);
    }

    public List<String> roles(String username, Long seasonId) {
        var result =
                new ArrayList<>(
                        jdbc.queryForList(
                                "SELECT role_code FROM obhl_roles_for(?,?)",
                                String.class,
                                username,
                                seasonId));
        if (result.contains("REF")) result.add("REFEREE");
        return result;
    }

    public boolean canScoreGame(String username, long gameId) {
        return Boolean.TRUE.equals(
                jdbc.queryForObject(
                        """
SELECT EXISTS (
    SELECT FROM games g CROSS JOIN LATERAL obhl_roles_for(?,g.season_id) r
    WHERE g.id=? AND r.role_code IN ('ADMIN','LEAGUE_ADMIN','SCOREKEEPER'))
""",
                        Boolean.class,
                        username,
                        gameId));
    }

    public boolean isActive(String username) {
        return Boolean.TRUE.equals(
                jdbc.queryForObject(
                        "SELECT EXISTS(SELECT 1 FROM users WHERE username=? AND is_active)",
                        Boolean.class,
                        username));
    }

    public Optional<Long> playerForAccount(String username, long seasonId) {
        return jdbc
                .queryForList(
                        """
SELECT r.id FROM players r JOIN people p ON p.id=r.person_id JOIN users u ON u.id=p.user_id
WHERE u.username=? AND r.season_id=?
""",
                        Long.class,
                        username,
                        seasonId)
                .stream()
                .findFirst();
    }

    public List<Long> eligibleUsers(Long seasonId, String role) {
        if (seasonId == null) return List.of();
        return jdbc.queryForList(
                """
SELECT DISTINCT p.user_id FROM competition_roles r JOIN people p ON p.id=r.person_id
JOIN users u ON u.id=p.user_id WHERE r.season_id=? AND u.is_active AND (?::text IS NULL OR r.role_code=?)
""",
                Long.class,
                seasonId,
                role,
                role);
    }

    /**
     * Each account's league roles, and the leagues they hold them in. A role somebody has for one
     * season counts until that season ends. Players and GMs are left out: nearly everybody is one.
     */
    public Map<Long, Map<String, List<String>>> rolesByLeague() {
        Map<Long, Map<String, List<String>>> result = new HashMap<>();
        jdbc.query(
                """
SELECT p.user_id,h.role_code,l.code FROM (
    SELECT person_id,league_definition_id,role_code FROM league_roles
    UNION
    SELECT r.person_id,s.league_definition_id,r.role_code FROM competition_roles r JOIN seasons s ON s.id=r.season_id
    WHERE s.type='LEAGUE' AND s.status NOT IN ('completed','cancelled') AND r.role_code NOT IN ('PLAYER','GM')) h
JOIN people p ON p.id=h.person_id JOIN league_definitions l ON l.id=h.league_definition_id
WHERE p.user_id IS NOT NULL ORDER BY p.user_id,h.role_code,l.code
""",
                (org.springframework.jdbc.core.RowCallbackHandler)
                        rs ->
                                result.computeIfAbsent(rs.getLong(1), id -> new LinkedHashMap<>())
                                        .computeIfAbsent(rs.getString(2), role -> new ArrayList<>())
                                        .add(rs.getString(3)));
        return result;
    }

    /** Everybody in a season, turned-off accounts too, for the Users & Roles league filter. */
    public List<Long> everyoneIn(Long seasonId) {
        if (seasonId == null) return List.of();
        return jdbc.queryForList(
                """
SELECT DISTINCT p.user_id FROM competition_roles r JOIN people p ON p.id=r.person_id
WHERE r.season_id=? AND p.user_id IS NOT NULL
""",
                Long.class,
                seasonId);
    }

    /** The accounts that are a GM now, in any league. A finished season does not count. */
    public Set<Long> currentGms() {
        return new HashSet<>(
                jdbc.queryForList(
                        """
SELECT p.user_id FROM competition_roles r JOIN people p ON p.id=r.person_id JOIN seasons s ON s.id=r.season_id
WHERE r.role_code='GM' AND s.type='LEAGUE' AND p.user_id IS NOT NULL
""",
                        Long.class));
    }

    public long leagueForSeason(long seasonId) {
        return jdbc.queryForObject(
                "SELECT league_definition_id FROM seasons WHERE id=?", Long.class, seasonId);
    }

    public long seasonForGame(long gameId) {
        return jdbc.queryForObject("SELECT season_id FROM games WHERE id=?", Long.class, gameId);
    }

    public boolean usesLocalRefs(long seasonId) {
        return Boolean.TRUE.equals(
                jdbc.queryForObject(
                        """
SELECT l.code <> 'B' FROM seasons s JOIN league_definitions l ON l.id=s.league_definition_id WHERE s.id=?
""",
                        Boolean.class,
                        seasonId));
    }

    public long leagueId(String code) {
        return jdbc
                .queryForList("SELECT id FROM league_definitions WHERE code=?", Long.class, code)
                .stream()
                .findFirst()
                .orElseThrow(
                        () ->
                                new ResponseStatusException(
                                        HttpStatus.BAD_REQUEST, "Unknown league"));
    }

    public boolean managesPoll(String username, long pollId) {
        return jdbc
                .queryForList(
                        "SELECT league_definition_id FROM member_polls WHERE id=?",
                        Long.class,
                        pollId)
                .stream()
                .anyMatch(id -> managesLeague(username, id));
    }

    public boolean managesLeague(String username, long leagueId) {
        return Boolean.TRUE.equals(
                jdbc.queryForObject(
                        """
                        SELECT EXISTS (SELECT FROM league_roles r JOIN people p ON p.id=r.person_id
                            JOIN users u ON u.id=p.user_id WHERE u.username=? AND u.is_active
                            AND r.league_definition_id=? AND r.role_code='LEAGUE_ADMIN')
                        """,
                        Boolean.class,
                        username,
                        leagueId));
    }

    public List<String> appointments(long userId, long leagueId) {
        return jdbc.queryForList(
                """
                SELECT r.role_code FROM league_roles r JOIN people p ON p.id=r.person_id
                WHERE p.user_id=? AND r.league_definition_id=? ORDER BY r.role_code
                """,
                String.class,
                userId,
                leagueId);
    }

    @Transactional
    public void setAppointments(long userId, long leagueId, Set<String> roles, String actor) {
        Set<String> valid =
                Set.of(
                        "LEAGUE_ADMIN",
                        "REF",
                        "SCOREKEEPER",
                        "GOALIE",
                        "REF_COORDINATOR",
                        "SCOREKEEPER_COORDINATOR",
                        "GOALIE_COORDINATOR");
        if (roles == null
                || !valid.containsAll(roles)
                || (leagueId == leagueId("B")
                        && (roles.contains("REF") || roles.contains("REF_COORDINATOR"))))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown appointment");
        Long person =
                jdbc.queryForObject(
                        "SELECT id FROM people WHERE user_id=? FOR UPDATE", Long.class, userId);
        recordAppointmentActor(actor);
        var existing = appointments(userId, leagueId);
        for (String role : existing) {
            if (!roles.contains(role))
                jdbc.update(
                        "DELETE FROM league_roles WHERE person_id=? AND league_definition_id=? AND"
                            + " role_code=?",
                        person,
                        leagueId,
                        role);
        }
        for (String role : roles) {
            if (!existing.contains(role))
                jdbc.update(
                        "INSERT INTO league_roles(person_id,league_definition_id,role_code)"
                            + " VALUES(?,?,?)",
                        person,
                        leagueId,
                        role);
        }
    }

    /** Associate grant changes with the authenticated account for this transaction only. */
    public void recordAppointmentActor(String username) {
        jdbc.queryForObject(
                "SELECT set_config('obhl.appointment_actor_id',id::text,true) FROM users WHERE"
                    + " username=?",
                String.class,
                username);
    }

    public boolean canManageTeam(String username, long teamId) {
        if (Boolean.TRUE.equals(
                jdbc.queryForObject(
                        """
SELECT EXISTS (SELECT FROM teams t CROSS JOIN LATERAL obhl_roles_for(?,t.season_id) r
    WHERE t.id=? AND r.role_code IN ('ADMIN','LEAGUE_ADMIN'))
""",
                        Boolean.class,
                        username,
                        teamId))) return true;
        return Boolean.TRUE.equals(
                jdbc.queryForObject(
                        """
SELECT EXISTS(SELECT 1 FROM membership_teams mt JOIN league_memberships m ON m.id=mt.membership_id
JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
JOIN competition_roles r ON r.person_id=m.person_id AND r.season_id=m.season_id AND r.role_code='GM'
WHERE u.username=? AND u.is_active AND mt.team_id=? AND mt.assignment_role='GM')
""",
                        Boolean.class,
                        username,
                        teamId));
    }

    public record Manager(long personId, String firstName, String email) {}

    /** A team's GMs who can be emailed. League admins can manage it too, but are not told about its players. */
    public List<Manager> managers(long teamId) {
        return jdbc.query(
                """
SELECT DISTINCT p.id,p.first_name,p.email_lower FROM membership_teams mt JOIN league_memberships m ON m.id=mt.membership_id
JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
JOIN membership_roles r ON r.membership_id=m.id AND r.role_code='GM'
WHERE u.is_active AND m.status='active' AND mt.team_id=? AND mt.assignment_role='GM'
  AND p.email_lower NOT LIKE '%@obhl.invalid' ORDER BY p.id
""",
                (rs, index) -> new Manager(rs.getLong(1), rs.getString(2), rs.getString(3)),
                teamId);
    }

    public List<String> localRoles(long userId, long seasonId) {
        return jdbc.queryForList(
                """
SELECT r.role_code FROM membership_roles r JOIN league_memberships m ON m.id=r.membership_id
JOIN people p ON p.id=m.person_id WHERE p.user_id=? AND m.season_id=?
""",
                String.class,
                userId,
                seasonId);
    }

    public record Update(String status, Set<String> roles, Set<Long> teamIds) {}

    @Transactional
    public void save(long userId, long seasonId, Update update, String actor) {
        if (!Set.of("active", "inactive").contains(update.status() == null ? "" : update.status())
                || update.roles() == null
                || update.teamIds() == null)
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Provide status, roles and teamIds");
        var allowed =
                Set.of(
                        "PLAYER",
                        "GOALIE",
                        "REF",
                        "SCOREKEEPER",
                        "GM",
                        "GOALIE_COORDINATOR",
                        "REF_COORDINATOR",
                        "SCOREKEEPER_COORDINATOR");
        if (!allowed.containsAll(update.roles()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown league role");
        if (!Boolean.TRUE.equals(
                jdbc.queryForObject(
                        "SELECT EXISTS(SELECT 1 FROM seasons WHERE id=? AND type='LEAGUE')",
                        Boolean.class,
                        seasonId)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Select a league session");
        for (Long team : update.teamIds())
            if (!Boolean.TRUE.equals(
                    jdbc.queryForObject(
                            "SELECT EXISTS(SELECT 1 FROM teams WHERE id=? AND season_id=?)",
                            Boolean.class,
                            team,
                            seasonId)))
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "Team belongs to another league session");
        var persons =
                jdbc.queryForList("SELECT id FROM people WHERE user_id=?", Long.class, userId);
        if (persons.isEmpty())
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found");
        Long id =
                jdbc.queryForObject(
                        "INSERT INTO league_memberships(person_id,season_id) VALUES(?,?) ON"
                                + " CONFLICT(person_id,season_id) DO UPDATE SET updated_at=now()"
                                + " RETURNING id",
                        Long.class,
                        persons.getFirst(),
                        seasonId);
        jdbc.update(
                """
INSERT INTO membership_audit(membership_id,actor_user_id,previous_value,new_value)
SELECT m.id,u.id,jsonb_build_object('status',m.status,'roles',(SELECT jsonb_agg(role_code) FROM membership_roles WHERE membership_id=m.id),
  'teams',(SELECT jsonb_agg(team_id) FROM membership_teams WHERE membership_id=m.id)),
  jsonb_build_object('status',?::text,'roles',?::jsonb,'teams',?::jsonb)
FROM league_memberships m,users u WHERE m.id=? AND u.username=?
""",
                update.status(),
                json(update.roles()),
                json(update.teamIds()),
                id,
                actor);
        jdbc.update(
                "UPDATE league_memberships SET status=?,updated_at=now() WHERE id=?",
                update.status(),
                id);
        jdbc.update("DELETE FROM membership_roles WHERE membership_id=?", id);
        jdbc.update("DELETE FROM membership_teams WHERE membership_id=?", id);
        for (String role : update.roles())
            jdbc.update("INSERT INTO membership_roles VALUES(?,?)", id, role);
        for (Long team : update.teamIds())
            for (String role : List.of("PLAYER", "GM"))
                if (update.roles().contains(role))
                    jdbc.update("INSERT INTO membership_teams VALUES(?,?,?)", id, team, role);
    }

    private String json(Object value) {
        try {
            return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(value);
        } catch (Exception ex) {
            throw new IllegalArgumentException(ex);
        }
    }
}
