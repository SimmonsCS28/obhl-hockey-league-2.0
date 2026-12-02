package com.obhl.gateway.service;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

/** Identity is global; participation and every non-admin capability belong to one league session. */
@Service
public class MembershipService {
    private final JdbcTemplate jdbc;
    public MembershipService(JdbcTemplate jdbc) { this.jdbc = jdbc; }
    public record Membership(long id, long seasonId, long sessionId, String sessionName, String leagueCode,
        String status, List<String> roles, List<Long> teamIds) {}
    public List<Membership> forUsername(String username) {
        return jdbc.query("""
            SELECT m.id,m.season_id,s.session_id,c.name,l.code,m.status FROM league_memberships m
            JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
            JOIN seasons s ON s.id=m.season_id JOIN calendar_sessions c ON c.id=s.session_id
            JOIN league_definitions l ON l.id=s.league_definition_id WHERE u.username=?
            ORDER BY s.start_date DESC,l.code
            """, (rs,n) -> new Membership(rs.getLong(1),rs.getLong(2),rs.getLong(3),rs.getString(4),rs.getString(5),rs.getString(6),
                jdbc.queryForList("SELECT role_code FROM membership_roles WHERE membership_id=? ORDER BY role_code",String.class,rs.getLong(1)),
                jdbc.queryForList("SELECT DISTINCT team_id FROM membership_teams WHERE membership_id=? ORDER BY team_id",Long.class,rs.getLong(1))),username);
    }
    public List<String> roles(String username, Long seasonId) {
        List<String> result = new ArrayList<>(List.of("USER"));
        boolean admin = Boolean.TRUE.equals(jdbc.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
            WHERE u.username=? AND u.is_active AND r.name='ADMIN')
            """,Boolean.class,username));
        if(admin) result.add("ADMIN");
        if(seasonId != null) result.addAll(jdbc.queryForList("""
            SELECT r.role_code FROM membership_roles r JOIN league_memberships m ON m.id=r.membership_id
            JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
            WHERE u.username=? AND u.is_active AND m.status='active' AND m.season_id=?
            """,String.class,username,seasonId));
        if(result.contains("REF")) result.add("REFEREE");
        return result;
    }
    public boolean isActive(String username) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM users WHERE username=? AND is_active)",Boolean.class,username));
    }
    public Optional<Long> playerForAccount(String username,long seasonId) {
        return jdbc.queryForList("""
            SELECT r.id FROM players r JOIN people p ON p.id=r.person_id JOIN users u ON u.id=p.user_id
            WHERE u.username=? AND r.season_id=?
            """,Long.class,username,seasonId).stream().findFirst();
    }
    public List<Long> eligibleUsers(Long seasonId,String role) {
        if(seasonId==null) return List.of();
        return jdbc.queryForList("""
            SELECT DISTINCT p.user_id FROM people p JOIN users u ON u.id=p.user_id
            JOIN league_memberships m ON m.person_id=p.id JOIN membership_roles r ON r.membership_id=m.id
            WHERE m.season_id=? AND m.status='active' AND u.is_active AND (?::text IS NULL OR r.role_code=?)
            """,Long.class,seasonId,role,role);
    }
    public boolean canManageTeam(String username,long teamId) {
        if(roles(username,null).contains("ADMIN")) return true;
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM membership_teams mt JOIN league_memberships m ON m.id=mt.membership_id
            JOIN people p ON p.id=m.person_id JOIN users u ON u.id=p.user_id
            JOIN membership_roles r ON r.membership_id=m.id AND r.role_code='GM'
            WHERE u.username=? AND u.is_active AND m.status='active' AND mt.team_id=? AND mt.assignment_role='GM')
            """,Boolean.class,username,teamId));
    }
    public record Update(String status, Set<String> roles, Set<Long> teamIds) {}
    @Transactional
    public void save(long userId,long seasonId,Update update,String actor) {
        if(!Set.of("active","inactive").contains(update.status()==null?"":update.status()) || update.roles()==null || update.teamIds()==null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Provide status, roles and teamIds");
        var allowed=Set.of("PLAYER","GOALIE","REF","SCOREKEEPER","GM","GOALIE_COORDINATOR","REF_COORDINATOR","SCOREKEEPER_COORDINATOR");
        if(!allowed.containsAll(update.roles())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Unknown league role");
        if(!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM seasons WHERE id=? AND type='LEAGUE')",Boolean.class,seasonId)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Select a league session");
        for(Long team:update.teamIds()) if(!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM teams WHERE id=? AND season_id=?)",Boolean.class,team,seasonId)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Team belongs to another league session");
        var persons=jdbc.queryForList("SELECT id FROM people WHERE user_id=?",Long.class,userId);
        if(persons.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND,"User not found");
        Long id=jdbc.queryForObject("INSERT INTO league_memberships(person_id,season_id) VALUES(?,?) ON CONFLICT(person_id,season_id) DO UPDATE SET updated_at=now() RETURNING id",Long.class,persons.getFirst(),seasonId);
        jdbc.update("""
            INSERT INTO membership_audit(membership_id,actor_user_id,previous_value,new_value)
            SELECT m.id,u.id,jsonb_build_object('status',m.status,'roles',(SELECT jsonb_agg(role_code) FROM membership_roles WHERE membership_id=m.id),
              'teams',(SELECT jsonb_agg(team_id) FROM membership_teams WHERE membership_id=m.id)),
              jsonb_build_object('status',?::text,'roles',?::jsonb,'teams',?::jsonb)
            FROM league_memberships m,users u WHERE m.id=? AND u.username=?
            """,update.status(),json(update.roles()),json(update.teamIds()),id,actor);
        jdbc.update("UPDATE league_memberships SET status=?,updated_at=now() WHERE id=?",update.status(),id);
        jdbc.update("DELETE FROM membership_roles WHERE membership_id=?",id);
        jdbc.update("DELETE FROM membership_teams WHERE membership_id=?",id);
        for(String role:update.roles()) jdbc.update("INSERT INTO membership_roles VALUES(?,?)",id,role);
        for(Long team:update.teamIds()) for(String role:List.of("PLAYER","GM")) if(update.roles().contains(role))
            jdbc.update("INSERT INTO membership_teams VALUES(?,?,?)",id,team,role);
    }
    private String json(Object value) {
        try { return new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(value); }
        catch(Exception ex) { throw new IllegalArgumentException(ex); }
    }
}
