package com.obhl.league.service;

import java.util.HashMap;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import lombok.RequiredArgsConstructor;

/** Who holds a league's referee role, so nobody has to mark referees by hand for a draft. */
@Component
@RequiredArgsConstructor
public class LeagueReferees {

    private final JdbcTemplate jdbc;

    /**
     * {@code byEmail} has every address a referee is known by, with their name. An email settles
     * who somebody is; a name does not, because two players can share one.
     */
    public record Referees(Map<String, String> byEmail) {

        public static final Referees NONE = new Referees(Map.of());

        public boolean has(String email) {
            return email != null && byEmail.containsKey(email.trim().toLowerCase());
        }

        /** An address of a referee with this name, or null. */
        String emailOf(String name) {
            return byEmail.entrySet().stream().filter(e -> e.getValue().equals(name))
                    .map(Map.Entry::getKey).sorted().findFirst().orElse(null);
        }
    }

    /** The role is per league and lasts across seasons. It is set in Users & Roles. */
    public Referees of(long leagueId) {
        Map<String, String> byEmail = new HashMap<>();
        jdbc.query("""
                WITH refs AS (
                    SELECT p.id, p.user_id, p.email_lower, lower(trim(p.first_name)||' '||trim(p.last_name)) AS name
                      FROM league_roles r JOIN people p ON p.id=r.person_id
                     WHERE r.role_code='REF' AND r.league_definition_id=?)
                SELECT email_lower, name FROM refs
                UNION SELECT lower(trim(u.email)), refs.name FROM refs JOIN users u ON u.id=refs.user_id
                UNION SELECT lower(trim(x.email)), refs.name FROM refs JOIN players x ON x.person_id=refs.id
                """, rs -> {
            if (rs.getString(1) != null && !rs.getString(1).isBlank()) {
                byEmail.put(rs.getString(1), rs.getString(2) == null ? "" : rs.getString(2));
            }
        }, leagueId);
        return new Referees(byEmail);
    }
}
