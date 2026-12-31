package com.obhl.gateway.service;

import com.obhl.gateway.dto.CreateUserRequest;
import com.obhl.gateway.dto.UserDTO;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class VolunteerService {
    private static final Set<String> ROLES = Set.of("GOALIE", "REF", "SCOREKEEPER");
    private final JdbcTemplate jdbc;
    private final MembershipService memberships;
    private final UserManagementService users;
    private final EmailService email;

    @Value("${app.frontend.url:https://oldbuzzardhockey.com}")
    private String site;

    public record Request(long personId, String league, String role, String name, String status) {}

    @Transactional
    public UserDTO signup(CreateUserRequest input) {
        Set<String> requested = input.getRoles() == null ? Set.of() : Set.copyOf(input.getRoles());
        if (input.getRole() != null && !input.getRole().isBlank()) {
            if (!ROLES.contains(input.getRole())) throw invalidRole();
            if (requested.isEmpty()) requested = Set.of(input.getRole());
        }
        if (!ROLES.containsAll(requested)) throw invalidRole();
        input.setRoles(Set.of("USER"));
        input.setRole("USER");
        input.setTeamId(null);
        input.setMustChangePassword(false);
        UserDTO account = users.createUser(input);
        for (String role : requested) request(account.getUsername(), input.getLeagueCode(), role);
        return account;
    }

    private ResponseStatusException invalidRole() {
        return new ResponseStatusException(
                HttpStatus.BAD_REQUEST, "Choose a volunteer role offered by this league");
    }

    private long lockPerson(String username) {
        return jdbc.queryForObject(
                "SELECT p.id FROM people p JOIN users u ON u.id=p.user_id WHERE u.username=? FOR"
                        + " UPDATE OF p",
                Long.class,
                username);
    }

    @Transactional
    public void request(String username, String league, String role) {
        if (!ROLES.contains(role) || ("B".equals(league) && "REF".equals(role)))
            throw invalidRole();
        long leagueId = memberships.leagueId(league);
        long person = lockPerson(username);
        jdbc.update(
                """
INSERT INTO league_volunteer_requests AS v(person_id,league_definition_id,role_code)
SELECT ?,?,? WHERE NOT EXISTS (SELECT FROM league_roles WHERE person_id=? AND league_definition_id=? AND role_code=?)
ON CONFLICT(person_id,league_definition_id,role_code) DO UPDATE
SET status='pending', requested_at=now(), reviewed_by=NULL, reviewed_at=NULL WHERE v.status<>'pending'
""",
                person,
                leagueId,
                role,
                person,
                leagueId,
                role);
    }

    public List<Request> mine(String username) {
        return jdbc.query(
                """
SELECT p.id,l.code,a.role_code,u.username,
    CASE WHEN lr.person_id IS NOT NULL THEN 'approved' WHEN v.status='approved' THEN 'revoked' ELSE v.status END
FROM people p JOIN users u ON u.id=p.user_id
JOIN (SELECT person_id,league_definition_id,role_code FROM league_volunteer_requests UNION
      SELECT person_id,league_definition_id,role_code FROM league_roles WHERE role_code IN ('REF','GOALIE','SCOREKEEPER')) a ON a.person_id=p.id
JOIN league_definitions l ON l.id=a.league_definition_id
LEFT JOIN league_roles lr USING(person_id,league_definition_id,role_code)
LEFT JOIN league_volunteer_requests v USING(person_id,league_definition_id,role_code)
WHERE u.username=? ORDER BY l.code,a.role_code
""",
                (rs, n) ->
                        new Request(
                                rs.getLong(1),
                                rs.getString(2),
                                rs.getString(3),
                                rs.getString(4),
                                rs.getString(5)),
                username);
    }

    @Transactional
    public void withdraw(String username, String code, String role) {
        if (!ROLES.contains(role)) throw invalidRole();
        long person = lockPerson(username);
        long league = memberships.leagueId(code);
        memberships.recordAppointmentActor(username);
        jdbc.update(
                "DELETE FROM league_roles WHERE person_id=? AND league_definition_id=? AND"
                        + " role_code=?",
                person,
                league,
                role);
        jdbc.update(
                "UPDATE league_volunteer_requests SET status='withdrawn' WHERE person_id=? AND"
                        + " league_definition_id=? AND role_code=?",
                person,
                league,
                role);
    }

    public List<Request> pending(String code) {
        return jdbc.query(
                """
SELECT p.id,l.code,v.role_code,coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username),v.status
FROM league_volunteer_requests v JOIN people p ON p.id=v.person_id JOIN users u ON u.id=p.user_id
JOIN league_definitions l ON l.id=v.league_definition_id WHERE l.code=? AND v.status='pending' AND u.is_active
ORDER BY v.requested_at,p.id
""",
                (rs, n) ->
                        new Request(
                                rs.getLong(1),
                                rs.getString(2),
                                rs.getString(3),
                                rs.getString(4),
                                rs.getString(5)),
                code);
    }

    /**
     * Lets somebody know they were approved. Called after {@link #review} has been saved, so nobody hears
     * a yes that didn't stick.
     *
     * @return whether the email went out
     */
    public boolean tellApproved(String code, long person, String role, String reviewer) {
        String job = Map.of("GOALIE", "goalie", "REF", "referee", "SCOREKEEPER", "scorekeeper").get(role);
        List<String> replyTo = jdbc.queryForList("SELECT email FROM users WHERE username=?", String.class, reviewer);
        return jdbc
                .query(
                        "SELECT u.email,u.first_name FROM people p JOIN users u ON u.id=p.user_id WHERE p.id=?",
                        (rs, n) -> new String[] {rs.getString(1), rs.getString(2)},
                        person)
                .stream()
                .filter(to -> job != null && to[0] != null && !to[0].isBlank())
                .anyMatch(to -> email.sendVolunteerApprovedEmail(
                        to[0], to[1], job, code, site + "/dashboard", replyTo.isEmpty() ? null : replyTo.get(0)));
    }

    @Transactional
    public void review(String code, long person, String role, boolean approve, String reviewer) {
        long league = memberships.leagueId(code);
        jdbc.queryForList("SELECT id FROM people WHERE id=? FOR UPDATE", Long.class, person);
        int changed =
                jdbc.update(
                        """
UPDATE league_volunteer_requests SET status=?,reviewed_at=now(),reviewed_by=(SELECT id FROM users WHERE username=?)
WHERE person_id=? AND league_definition_id=? AND role_code=? AND status='pending'
""",
                        approve ? "approved" : "declined",
                        reviewer,
                        person,
                        league,
                        role);
        if (changed != 1)
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "This request is no longer pending");
        if (approve) memberships.recordAppointmentActor(reviewer);
        if (approve)
            jdbc.update(
                    "INSERT INTO league_roles VALUES(?,?,?) ON CONFLICT DO NOTHING",
                    person,
                    league,
                    role);
    }
}
