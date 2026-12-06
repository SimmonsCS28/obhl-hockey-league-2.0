package com.obhl.gateway.controller;

import com.obhl.gateway.service.MembershipService;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.*;

@RestController
@RequestMapping("/api/v1")
public class MembershipController {
    private final MembershipService memberships;
    private final JdbcTemplate jdbc;

    public MembershipController(MembershipService memberships, JdbcTemplate jdbc) {
        this.memberships = memberships;
        this.jdbc = jdbc;
    }

    public record Preference(String leagueCode) {}

    @GetMapping("/me/league-preference")
    public Preference preference(Principal principal) {
        return jdbc.queryForObject(
                """
SELECT l.code FROM users u LEFT JOIN league_definitions l ON l.id=u.preferred_league_id
WHERE u.username=?
""",
                (rs, n) -> new Preference(rs.getString(1)),
                principal.getName());
    }

    @PutMapping("/me/league-preference")
    public void setPreference(@RequestBody Preference preference, Principal principal) {
        Long league =
                preference.leagueCode() == null
                        ? null
                        : memberships.leagueId(preference.leagueCode());
        jdbc.update(
                "UPDATE users SET preferred_league_id=? WHERE username=?",
                league,
                principal.getName());
    }

    @GetMapping("/me/memberships")
    public List<MembershipService.Membership> mine(Principal principal) {
        return memberships.forUsername(principal.getName());
    }

    @GetMapping("/users/{userId}/memberships")
    @PreAuthorize("hasRole('ADMIN')")
    public List<MembershipService.Membership> user(@PathVariable long userId) {
        return memberships.forUsername(
                jdbc.queryForObject("SELECT username FROM users WHERE id=?", String.class, userId));
    }

    @PutMapping("/users/{userId}/memberships/{seasonId}")
    @PreAuthorize("hasRole('ADMIN')")
    public void save(
            @PathVariable long userId,
            @PathVariable long seasonId,
            @RequestBody MembershipService.Update update,
            Principal principal) {
        memberships.save(userId, seasonId, update, principal.getName());
    }

    @GetMapping("/users/{userId}/memberships/{seasonId}/roles")
    @PreAuthorize("hasRole('ADMIN')")
    public List<String> localRoles(@PathVariable long userId, @PathVariable long seasonId) {
        return memberships.localRoles(userId, seasonId);
    }

    @GetMapping("/users/{userId}/leagues/{leagueId}/roles")
    @PreAuthorize("hasRole('ADMIN')")
    public List<String> appointments(@PathVariable long userId, @PathVariable long leagueId) {
        return memberships.appointments(userId, leagueId);
    }

    @PutMapping("/users/{userId}/leagues/{leagueId}/roles")
    @PreAuthorize("hasRole('ADMIN')")
    public void appointments(
            @PathVariable long userId,
            @PathVariable long leagueId,
            @RequestBody Set<String> roles,
            Principal principal) {
        memberships.setAppointments(userId, leagueId, roles, principal.getName());
    }

    @GetMapping("/session-catalog")
    public Map<String, Object> catalog() {
        return Map.of(
                "sessions",
                jdbc.queryForList(
                        "SELECT id,code,name,start_date AS \"startDate\",end_date AS \"endDate\""
                                + " FROM calendar_sessions ORDER BY start_date DESC,id"),
                "leagues",
                jdbc.queryForList("SELECT id,code,name FROM league_definitions ORDER BY code"));
    }

    public record NewSession(
            String code, String name, java.time.LocalDate startDate, java.time.LocalDate endDate) {}

    @PostMapping("/session-catalog")
    @PreAuthorize("hasRole('ADMIN')")
    public Map<String, Object> createSession(@RequestBody NewSession session) {
        if (session.code() == null
                || !session.code().matches("[a-z0-9-]{1,80}")
                || session.name() == null
                || session.name().isBlank()
                || session.name().length() > 100
                || session.startDate() == null
                || session.endDate() == null
                || !session.endDate().isAfter(session.startDate()))
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,
                    "Provide a session code, name and valid dates");
        return jdbc.queryForMap(
                "INSERT INTO calendar_sessions(code,name,start_date,end_date) VALUES(?,?,?,?)"
                        + " RETURNING id",
                session.code(),
                session.name(),
                session.startDate(),
                session.endDate());
    }
}
