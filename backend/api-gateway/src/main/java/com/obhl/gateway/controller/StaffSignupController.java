package com.obhl.gateway.controller;

import com.obhl.gateway.dto.CreateUserRequest;
import com.obhl.gateway.service.VolunteerService;

import jakarta.validation.Valid;

import lombok.RequiredArgsConstructor;

import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("${api.v1.prefix}")
@RequiredArgsConstructor
public class StaffSignupController {
    private final VolunteerService volunteers;

    @PostMapping("/users/signup")
    public ResponseEntity<?> signup(@Valid @RequestBody CreateUserRequest request) {
        try {
            return ResponseEntity.ok(volunteers.signup(request));
        } catch (ResponseStatusException e) {
            return ResponseEntity.status(e.getStatusCode()).body(Map.of("error", e.getReason()));
        } catch (RuntimeException e) {
            return ResponseEntity.status(409)
                    .body(
                            Map.of(
                                    "error",
                                    "Could not create the account. Check the username and email."));
        }
    }

    @GetMapping("/me/volunteer-requests")
    public List<VolunteerService.Request> mine(Principal actor) {
        return volunteers.mine(actor.getName());
    }

    @PutMapping("/me/volunteer-requests/{code}/{role}")
    public void request(Principal actor, @PathVariable String code, @PathVariable String role) {
        volunteers.request(actor.getName(), code, role);
    }

    @DeleteMapping("/me/volunteer-requests/{code}/{role}")
    public void withdraw(Principal actor, @PathVariable String code, @PathVariable String role) {
        volunteers.withdraw(actor.getName(), code, role);
    }

    @GetMapping("/leagues/{code}/volunteer-requests")
    @PreAuthorize(
            "hasRole('ADMIN') or @membershipService.managesLeague(authentication.name,"
                + " @membershipService.leagueId(#code))")
    public List<VolunteerService.Request> pending(@PathVariable String code) {
        return volunteers.pending(code);
    }

    public record Decision(boolean approve) {}

    @PutMapping("/leagues/{code}/volunteer-requests/{person}/{role}")
    @PreAuthorize(
            "hasRole('ADMIN') or @membershipService.managesLeague(authentication.name,"
                + " @membershipService.leagueId(#code))")
    public Map<String, Boolean> review(
            Principal actor,
            @PathVariable String code,
            @PathVariable long person,
            @PathVariable String role,
            @RequestBody Decision decision) {
        volunteers.review(code, person, role, decision.approve(), actor.getName());
        return Map.of("emailed", decision.approve() && volunteers.tellApproved(code, person, role, actor.getName()));
    }
}
