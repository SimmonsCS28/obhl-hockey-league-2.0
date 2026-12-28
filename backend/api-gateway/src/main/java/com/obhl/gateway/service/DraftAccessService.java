package com.obhl.gateway.service;

import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * Who may set up, run and finalize a league's draft: the commissioner appointed to that league,
 * and nobody else. The site-wide ADMIN role does not count, on purpose. An admin who should run a
 * draft is appointed like anyone else, in Users &amp; Roles.
 *
 * <p>The league always comes from the stored draft or season, never from what the caller says it
 * is, so a commissioner of one league cannot name their own league to reach another one's draft.
 */
@Service("draftAccess")
public class DraftAccessService {
    private final MembershipService memberships;
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper = new ObjectMapper();

    public DraftAccessService(MembershipService memberships, JdbcTemplate jdbc) {
        this.memberships = memberships;
        this.jdbc = jdbc;
    }

    public record League(long id, String code, String name) {}

    /** The leagues this person commissions, including one with no seasons yet. */
    public List<League> leagues(String username) {
        return jdbc.query(
                """
                SELECT l.id,l.code,l.name FROM league_definitions l
                JOIN league_roles r ON r.league_definition_id=l.id AND r.role_code='LEAGUE_ADMIN'
                JOIN people p ON p.id=r.person_id JOIN users u ON u.id=p.user_id
                WHERE u.username=? AND u.is_active ORDER BY l.code
                """,
                (rs, n) -> new League(rs.getLong(1), rs.getString(2), rs.getString(3)),
                username);
    }

    public boolean league(String username, Long leagueId) {
        return leagueId != null && memberships.managesLeague(username, leagueId);
    }

    /** An existing draft. One that cannot be tied to a league belongs to nobody. */
    public boolean draft(String username, long draftId) {
        return only(
                username,
                "SELECT s.league_definition_id FROM draft_saves d JOIN seasons s ON s.id=d.season_id"
                        + " WHERE d.id=? AND s.type='LEAGUE'",
                draftId);
    }

    /** The draft skate where GMs rate the new players. It has its league itself, not through a season. */
    public boolean skate(String username, long skateId) {
        return only(username, "SELECT league_definition_id FROM draft_skates WHERE id=?", skateId);
    }

    /** A draft about to be created, judged by the season in its body. */
    public boolean draftBody(String username, String json) {
        Long seasonId = number(json, "seasonId");
        return seasonId != null
                && only(
                        username,
                        "SELECT league_definition_id FROM seasons WHERE id=? AND type='LEAGUE'",
                        seasonId);
    }

    /** A season about to be created. It has no id yet, so this one goes by the league it names. */
    public boolean seasonBody(String username, String json) {
        return league(username, number(json, "leagueDefinitionId"));
    }

    private boolean only(String username, String sql, long id) {
        return jdbc.queryForList(sql, Long.class, id).stream()
                .anyMatch(leagueId -> league(username, leagueId));
    }

    private Long number(String json, String field) {
        try {
            JsonNode value = mapper.readTree(json == null ? "" : json).path(field);
            return value.canConvertToLong() && value.isIntegralNumber() ? value.asLong() : null;
        } catch (JsonProcessingException e) {
            return null;
        }
    }
}
