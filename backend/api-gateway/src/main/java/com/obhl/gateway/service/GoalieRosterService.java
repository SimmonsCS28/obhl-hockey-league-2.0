package com.obhl.gateway.service;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.model.SeasonGoalie;
import com.obhl.gateway.repository.SeasonGoalieRepository;

import lombok.RequiredArgsConstructor;

/**
 * Who the goalies are in a season. The weekly proposer schedules the full-time ones. A sub only
 * plays when somebody picks them for a game.
 */
@Service
@RequiredArgsConstructor
public class GoalieRosterService {

    private final SeasonGoalieRepository goalies;
    private final JdbcTemplate jdbc;

    /**
     * {@code signedUp} is false for a goalie who is only kept as a sub because they played here before.
     * A skater is on a team in this league and fills in: they have no goalie rating, and stay a sub.
     */
    public record Goalie(long userId, String name, String email, Integer rating, boolean signedUp, boolean fullTime,
            boolean skater, String team) {}

    /** By last name, so nobody jumps around the list when they change between full-time and sub. */
    public List<Goalie> of(Long seasonId) {
        return jdbc.query("""
                SELECT g.user_id, coalesce(nullif(trim(coalesce(u.first_name,'')||' '||coalesce(u.last_name,'')),''),u.username),
                       u.email, CASE WHEN r.position='G' THEN r.skill_rating END, coalesce(r.is_active,false), g.is_fulltime,
                       coalesce(r.position<>'G',false), t.name
                  FROM season_goalies g JOIN users u ON u.id=g.user_id
                  LEFT JOIN people p ON p.user_id=u.id
                  LEFT JOIN players r ON r.person_id=p.id AND r.season_id=g.season_id
                  LEFT JOIN teams t ON t.id=r.team_id
                 WHERE g.season_id=? ORDER BY lower(u.last_name) NULLS LAST, lower(u.first_name) NULLS LAST, g.user_id
                """, (rs, i) -> new Goalie(rs.getLong(1), rs.getString(2), rs.getString(3),
                        rs.getObject(4) == null ? null : rs.getInt(4), rs.getBoolean(5), rs.getBoolean(6),
                        rs.getBoolean(7), rs.getString(8)), seasonId);
    }

    /** Puts a goalie on the season as full-time or as a sub, whether they were on it yet or not. */
    public void put(Long seasonId, Long userId, boolean fullTime) {
        SeasonGoalie row = goalies.findBySeasonIdAndUserId(seasonId, userId).orElseGet(SeasonGoalie::new);
        row.setSeasonId(seasonId);
        row.setUserId(userId);
        row.setIsFulltime(fullTime);
        goalies.save(row);
    }

    /** For a goalie who is on the season already. False when they are not. */
    public boolean change(Long seasonId, Long userId, boolean fullTime) {
        if (goalies.findBySeasonIdAndUserId(seasonId, userId).isEmpty()) {
            return false;
        }
        // The proposer doesn't look at who plays for which team, so it could put them in goal in their own game.
        if (fullTime && skates(seasonId, userId)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "They skate on a team in this league, so they can only be a sub.");
        }
        put(seasonId, userId, fullTime);
        return true;
    }

    private boolean skates(Long seasonId, Long userId) {
        return jdbc.queryForObject("""
                SELECT count(*) FROM players r JOIN people p ON p.id=r.person_id
                 WHERE p.user_id=? AND r.season_id=? AND r.position<>'G'
                """, Integer.class, userId, seasonId) > 0;
    }
}
