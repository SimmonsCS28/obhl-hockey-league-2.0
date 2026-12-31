package com.obhl.gateway.service;

import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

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

    /** {@code signedUp} is false for a goalie who is only kept as a sub because they played here before. */
    public record Goalie(long userId, String name, String email, Integer rating, boolean signedUp, boolean fullTime) {}

    /** By last name, so nobody jumps around the list when they change between full-time and sub. */
    public List<Goalie> of(Long seasonId) {
        return jdbc.query("""
                SELECT g.user_id, coalesce(nullif(trim(coalesce(u.first_name,'')||' '||coalesce(u.last_name,'')),''),u.username),
                       u.email, r.skill_rating, coalesce(r.is_active,false), g.is_fulltime
                  FROM season_goalies g JOIN users u ON u.id=g.user_id
                  LEFT JOIN people p ON p.user_id=u.id
                  LEFT JOIN players r ON r.person_id=p.id AND r.season_id=g.season_id
                 WHERE g.season_id=? ORDER BY lower(u.last_name) NULLS LAST, lower(u.first_name) NULLS LAST, g.user_id
                """, (rs, i) -> new Goalie(rs.getLong(1), rs.getString(2), rs.getString(3),
                        rs.getObject(4) == null ? null : rs.getInt(4), rs.getBoolean(5), rs.getBoolean(6)), seasonId);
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
        put(seasonId, userId, fullTime);
        return true;
    }
}
