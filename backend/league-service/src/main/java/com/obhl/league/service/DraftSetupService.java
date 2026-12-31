package com.obhl.league.service;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.obhl.league.dto.SeasonDto;

import lombok.RequiredArgsConstructor;

/**
 * What the draft setup wizard needs to know before anybody touches a board, and the rule that
 * keeps one draft from landing on top of another.
 *
 * <p>Who may call any of this is decided in the api-gateway, which is the only way in.
 */
@Service
@RequiredArgsConstructor
public class DraftSetupService {

    private final JdbcTemplate jdbc;
    private final SeasonService seasonService;
    private final LeagueReferees leagueReferees;

    /** A draft that was started and not finished. {@code onBoard} is false while still in setup. */
    public record OpenDraft(Long id, Long seasonId, String seasonName, boolean onBoard, LocalDateTime updatedAt) {}

    /** {@code state} is open, drafted or has_teams. Only an open season can be drafted. */
    public record SeasonOption(Long id, String name, LocalDate startDate, LocalDate endDate, String status,
            String sessionName, int teams, String state) {}

    public record Session(Long id, String name, LocalDate startDate, LocalDate endDate, boolean taken) {}

    /** {@code lastTeamCount} is how many teams the league had last time, or 0. */
    public record LeagueStatus(OpenDraft openDraft, List<SeasonOption> seasons, List<Session> sessions,
            int lastTeamCount) {}

    public record Person(String firstName, String lastName, String email, String position, Integer skillRating,
            boolean isRef) {}

    public record PastPlayer(String name, String email) {}

    /** {@code teams} is empty when the site has no teams on record for that season. */
    public record PastSeason(String name, List<List<PastPlayer>> teams) {}

    public record NewSeason(Long leagueDefinitionId, String name, LocalDate startDate, LocalDate endDate,
            Long sessionId, String sessionName) {}

    /**
     * An unfinished save only counts while its season could still be drafted. Leftovers from
     * seasons that are over, or whose draft was finished from a different save, are ignored:
     * otherwise one abandoned save would lock a league out for good.
     */
    private static final String OPEN_DRAFT = """
            SELECT d.id, d.season_id, s.name, coalesce(d.draft_data->>'isLive','false')='true', d.updated_at
              FROM draft_saves d JOIN seasons s ON s.id=d.season_id
             WHERE s.league_definition_id=? AND d.status='saved'
               AND s.status NOT IN ('completed','cancelled')
               AND NOT EXISTS (SELECT FROM draft_saves x WHERE x.season_id=d.season_id AND x.status='complete')
             ORDER BY d.updated_at DESC LIMIT 1
            """;

    @Transactional(readOnly = true)
    public LeagueStatus status(long leagueId) {
        List<SeasonOption> seasons = jdbc.query("""
                SELECT s.id, s.name, s.start_date, s.end_date, s.status, c.name,
                       (SELECT count(*) FROM teams t WHERE t.season_id=s.id),
                       EXISTS (SELECT FROM draft_saves d WHERE d.season_id=s.id AND d.status='complete')
                  FROM seasons s LEFT JOIN calendar_sessions c ON c.id=s.session_id
                 WHERE s.type='LEAGUE' AND s.league_definition_id=? AND s.status NOT IN ('completed','cancelled')
                 ORDER BY s.start_date DESC, s.id DESC
                """, (rs, n) -> new SeasonOption(rs.getLong(1), rs.getString(2),
                        rs.getObject(3, LocalDate.class), rs.getObject(4, LocalDate.class), rs.getString(5),
                        rs.getString(6), rs.getInt(7),
                        rs.getBoolean(8) ? "drafted" : rs.getInt(7) > 0 ? "has_teams" : "open"), leagueId);
        List<Session> sessions = jdbc.query("""
                SELECT c.id, c.name, c.start_date, c.end_date,
                       EXISTS (SELECT FROM seasons s WHERE s.session_id=c.id AND s.type='LEAGUE' AND s.league_definition_id=?)
                  FROM calendar_sessions c WHERE c.end_date >= current_date ORDER BY c.start_date DESC, c.id DESC
                """, (rs, n) -> new Session(rs.getLong(1), rs.getString(2),
                        rs.getObject(3, LocalDate.class), rs.getObject(4, LocalDate.class), rs.getBoolean(5)), leagueId);
        int lastTeamCount = jdbc.queryForList("""
                SELECT count(t.id)::int FROM seasons s JOIN teams t ON t.season_id=s.id
                 WHERE s.type='LEAGUE' AND s.league_definition_id=?
                 GROUP BY s.id ORDER BY s.start_date DESC, s.id DESC LIMIT 1
                """, Integer.class, leagueId).stream().findFirst().orElse(0);
        return new LeagueStatus(openDraft(leagueId), seasons, sessions, lastTeamCount);
    }

    private OpenDraft openDraft(long leagueId) {
        return jdbc.query(OPEN_DRAFT, (rs, n) -> new OpenDraft(rs.getLong(1), rs.getLong(2), rs.getString(3),
                rs.getBoolean(4), rs.getObject(5, LocalDateTime.class)), leagueId).stream().findFirst().orElse(null);
    }

    /**
     * Refuses unless this season can take a brand new draft. Call it inside the transaction that
     * inserts the draft: it holds a lock on the league until then, so two people pressing Start
     * at once cannot both get through.
     */
    @Transactional
    public void requireNewDraftAllowed(Long seasonId) {
        Long leagueId = lockLeague(seasonId);
        requireNotDrafted(seasonId);
        OpenDraft open = openDraft(leagueId);
        if (open != null) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "A draft for " + open.seasonName()
                    + " is already in progress. Open that one, or discard it first.");
        }
    }

    /** The half of the rule that also applies at finalize: never add a second set of teams. */
    @Transactional
    public void requireNotDrafted(Long seasonId) {
        lockLeague(seasonId);
        String name = jdbc.queryForObject("SELECT name FROM seasons WHERE id=?", String.class, seasonId);
        if (Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT FROM draft_saves WHERE season_id=? AND status='complete')", Boolean.class, seasonId))) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "The draft for " + name + " is already finished.");
        }
        Integer teams = jdbc.queryForObject("SELECT count(*) FROM teams WHERE season_id=?", Integer.class, seasonId);
        if (teams != null && teams > 0) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, name + " already has " + teams
                    + " teams, so it cannot be drafted.");
        }
    }

    /** NO KEY UPDATE: blocks another draft check on this league, but not rows that point at it. */
    private Long lockLeague(Long seasonId) {
        List<Long> league = seasonId == null ? List.of() : jdbc.queryForList("""
                SELECT l.id FROM league_definitions l JOIN seasons s ON s.league_definition_id=l.id
                 WHERE s.id=? AND s.type='LEAGUE' FOR NO KEY UPDATE OF l
                """, Long.class, seasonId);
        if (league.isEmpty()) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Pick a league season first.");
        }
        return league.getFirst();
    }

    /** Creates the season, and the calendar session it belongs to when that does not exist yet. */
    @Transactional
    public SeasonDto.Response createSeason(NewSeason request) {
        String name = request.name() == null ? "" : request.name().trim();
        if (request.leagueDefinitionId() == null || name.isEmpty() || name.length() > 100
                || request.startDate() == null || request.endDate() == null
                || !request.endDate().isAfter(request.startDate())) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST,
                    "Give the season a name, a start date, and an end date after it.");
        }
        SeasonDto.Create create = new SeasonDto.Create();
        create.setLeagueDefinitionId(request.leagueDefinitionId());
        create.setSessionId(request.sessionId() != null ? request.sessionId() : sessionFor(request));
        create.setName(name);
        create.setStartDate(request.startDate());
        create.setEndDate(request.endDate());
        // Always upcoming. Finalizing the draft is what makes a season the active one.
        create.setStatus("upcoming");
        create.setIsActive(false);
        try {
            return seasonService.createSeason(create);
        } catch (DataIntegrityViolationException e) {
            throw new DraftRefusedException(HttpStatus.CONFLICT,
                    "This league already has a season with that name or in that part of the year. Pick it from the list instead.");
        }
    }

    private Long sessionFor(NewSeason request) {
        String name = request.sessionName() == null ? "" : request.sessionName().trim();
        String code = name.toLowerCase().replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
        if (code.isEmpty() || name.length() > 80) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Name the time of year, such as Winter 2027.");
        }
        List<Long> existing = jdbc.queryForList(
                "SELECT id FROM calendar_sessions WHERE lower(name)=lower(?) OR code=? ORDER BY start_date DESC LIMIT 1",
                Long.class, name, code);
        if (!existing.isEmpty()) {
            return existing.getFirst();
        }
        try {
            return jdbc.queryForObject(
                    "INSERT INTO calendar_sessions(code,name,start_date,end_date) VALUES(?,?,?,?) RETURNING id",
                    Long.class, code, name, request.startDate(), request.endDate());
        } catch (DuplicateKeyException e) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "Somebody just added " + name + ". Try again.");
        }
    }

    /**
     * One row per person, taken from their latest season in any league, with the latest rating they
     * got in this one. Every league rates on its own scale, so another league's rating is left out,
     * and so is a tournament's. A 0 is not a rating. The first argument is the league. The last two
     * columns are only what the rows are sorted by.
     */
    private static final String PERSON = """
            SELECT DISTINCT ON (lower(trim(p.email))) p.first_name, p.last_name, lower(trim(p.email)), p.position,
                   (SELECT r.skill_rating FROM players r JOIN seasons rs ON rs.id=r.season_id
                     WHERE lower(trim(r.email))=lower(trim(p.email)) AND r.skill_rating > 0
                       AND rs.type='LEAGUE' AND rs.league_definition_id=?
                     ORDER BY rs.start_date DESC, rs.id DESC, r.id DESC LIMIT 1),
                   s.start_date, p.id
              FROM players p LEFT JOIN seasons s ON s.id=p.season_id
            """;
    private static final String PERSON_ORDER = " ORDER BY lower(trim(p.email)), s.start_date DESC NULLS LAST, p.id DESC";

    /** The GMs of this league's most recent season that had any. */
    @Transactional(readOnly = true)
    public List<Person> lastGms(long leagueId) {
        return people(leagueId, PERSON + """
                 WHERE nullif(trim(p.email),'') IS NOT NULL AND p.id IN (
                    SELECT t.gm_id FROM teams t WHERE t.season_id = (
                        SELECT x.id FROM seasons x WHERE x.type='LEAGUE' AND x.league_definition_id=?
                           AND EXISTS (SELECT FROM teams g WHERE g.season_id=x.id AND g.gm_id IS NOT NULL)
                         ORDER BY x.start_date DESC, x.id DESC LIMIT 1))
                """ + PERSON_ORDER, leagueId);
    }

    /** How far back to look. Nobody needs to be told about a streak longer than this. */
    private static final int PAST_SEASONS = 6;

    /**
     * Who played with whom in the seasons this league had before the one being drafted, latest
     * first. By start date, never by id: older seasons were added to the site after newer ones.
     */
    @Transactional(readOnly = true)
    public List<PastSeason> pastTeams(long leagueId, long seasonId) {
        List<PastSeason> past = new ArrayList<>();
        jdbc.query("""
                SELECT s.id, s.name FROM seasons s
                 WHERE s.type='LEAGUE' AND s.league_definition_id=? AND s.status<>'cancelled'
                   AND s.start_date < (SELECT x.start_date FROM seasons x WHERE x.id=? AND x.league_definition_id=?)
                 ORDER BY s.start_date DESC, s.id DESC LIMIT ?
                """, (rs, n) -> new SeasonName(rs.getLong(1), rs.getString(2)), leagueId, seasonId, leagueId, PAST_SEASONS)
                .forEach(season -> {
                    Map<Long, List<PastPlayer>> teams = new LinkedHashMap<>();
                    jdbc.query("""
                            SELECT t.id, trim(p.first_name)||' '||trim(p.last_name), lower(trim(p.email))
                              FROM players p JOIN teams t ON t.id=p.team_id AND t.season_id=p.season_id
                             WHERE p.season_id=? ORDER BY t.id, p.id
                            """, rs -> {
                                teams.computeIfAbsent(rs.getLong(1), id -> new ArrayList<>())
                                        .add(new PastPlayer(rs.getString(2), rs.getString(3)));
                            }, season.id());
                    past.add(new PastSeason(season.name(), List.copyOf(teams.values())));
                });
        return past;
    }

    private record SeasonName(long id, String name) {}

    /** People already on the site, by name, for a GM who is missing from the sign-up file. */
    @Transactional(readOnly = true)
    public List<Person> findPeople(long leagueId, String query) {
        String q = query == null ? "" : query.trim().toLowerCase().replaceAll("\\s+", " ");
        if (q.length() < 2) {
            return List.of();
        }
        return people(leagueId, PERSON + " WHERE nullif(trim(p.email),'') IS NOT NULL"
                + " AND position(? in lower(trim(p.first_name)||' '||trim(p.last_name))) > 0"
                + PERSON_ORDER + " LIMIT 15", q);
    }

    private List<Person> people(long leagueId, String sql, Object argument) {
        LeagueReferees.Referees referees = leagueReferees.of(leagueId);
        return jdbc.query(sql, (rs, n) -> new Person(rs.getString(1), rs.getString(2), rs.getString(3),
                rs.getString(4), (Integer) rs.getObject(5), referees.has(rs.getString(3))), leagueId, argument);
    }
}
