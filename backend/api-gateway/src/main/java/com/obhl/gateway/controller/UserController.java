package com.obhl.gateway.controller;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.dto.CreateUserRequest;
import com.obhl.gateway.dto.GoalieImportDTO;
import com.obhl.gateway.dto.GoalieImportPreviewDTO;
import com.obhl.gateway.dto.GoalieImportResultDTO;
import com.obhl.gateway.dto.GoalieRosterSyncDTO;
import com.obhl.gateway.dto.UpdateUserRequest;
import com.obhl.gateway.dto.UpdateUserRolesRequest;
import com.obhl.gateway.dto.UserDTO;
import com.obhl.gateway.service.GoalieRosterService;
import com.obhl.gateway.service.UserManagementService;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/users")
@CrossOrigin(origins = "*")
public class UserController {

    @Autowired
    private UserManagementService userManagementService;
    @Autowired private com.obhl.gateway.service.MembershipService memberships;
    @Autowired private GoalieRosterService goalieRoster;

    /**
     * Get all active users, optionally filtered by role. Non-admins only ever see the members of
     * the requested season. The super admin sees every account unless they ask for a role, or pass
     * members=true to list only that season's members (the Users and Roles league filter).
     * With everyone=true the super admin also gets accounts that are turned off, and each
     * person's league roles. Only Users and Roles asks for that.
     */
    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN','LEAGUE_ADMIN', 'GM', 'REF', 'SCOREKEEPER', 'GOALIE', 'GOALIE_COORDINATOR', 'REF_COORDINATOR', 'SCOREKEEPER_COORDINATOR')")
    public ResponseEntity<List<UserDTO>> getAllUsers(@RequestParam(required = false) String role, @RequestParam(required=false) Long seasonId,
            @RequestParam(defaultValue = "false") boolean members, @RequestParam(defaultValue = "false") boolean everyone,
            org.springframework.security.core.Authentication auth) {
        boolean admin=auth.getAuthorities().stream().anyMatch(r -> r.getAuthority().equals("ROLE_ADMIN"));
        if(admin && everyone) {
            var accounts=userManagementService.getEveryAccount();
            if(!members) return ResponseEntity.ok(accounts);
            var inSeason=java.util.Set.copyOf(memberships.everyoneIn(seasonId));
            return ResponseEntity.ok(accounts.stream().filter(u -> inSeason.contains(u.getId())).toList());
        }
        List<UserDTO> users=userManagementService.getAllUsers();
        if(!admin || (role!=null && !role.isBlank()) || members) {
            var eligible=memberships.eligibleUsers(seasonId,role==null || role.isBlank()?null:role.toUpperCase().replace("REFEREE","REF"));
            users=users.stream().filter(u -> eligible.contains(u.getId())).toList();
        }
        return ResponseEntity.ok(users);
    }

    /**
     * Get user display name by ID (public, no auth required - returns only first/last name)
     */
    @GetMapping("/{id}/name")
    public ResponseEntity<Map<String, String>> getUserPublicName(@PathVariable Long id) {
        try {
            UserDTO user = userManagementService.getUserById(id);
            return ResponseEntity.ok(Map.of(
                "firstName", user.getFirstName() != null ? user.getFirstName() : "",
                "lastName", user.getLastName() != null ? user.getLastName() : ""
            ));
        } catch (Exception e) {
            return ResponseEntity.notFound().build();
        }
    }

    /**
     * Get user by ID
     */
    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN','LEAGUE_ADMIN', 'GM', 'REF', 'SCOREKEEPER', 'GOALIE')")
    public ResponseEntity<UserDTO> getUserById(@PathVariable Long id, @RequestParam(required=false) Long seasonId,
            org.springframework.security.core.Authentication auth) {
        if (auth.getAuthorities().stream().noneMatch(a -> a.getAuthority().equals("ROLE_ADMIN"))
                && !memberships.eligibleUsers(seasonId,null).contains(id)) return ResponseEntity.notFound().build();
        UserDTO user = userManagementService.getUserById(id);
        return ResponseEntity.ok(user);
    }

    /**
     * Create new user
     */
    @PostMapping
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> createUser(@Valid @RequestBody CreateUserRequest request) {
        try {
            UserDTO createdUser = userManagementService.createUser(request);
            return ResponseEntity.status(HttpStatus.CREATED).body(createdUser);
        } catch (ResponseStatusException | DataAccessException e) {
            throw e;
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", e.getMessage()));
        }
    }

    /**
     * Update user
     */
    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> updateUser(@PathVariable Long id, @Valid @RequestBody UpdateUserRequest request,
            org.springframework.security.core.Authentication auth) {
        try {
            UserDTO updatedUser = userManagementService.updateUser(id, request, auth.getName());
            return ResponseEntity.ok(updatedUser);
        } catch (ResponseStatusException | DataAccessException e) {
            throw e;
        } catch (UserManagementService.SamePersonQuestion e) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", e.getMessage(), "samePerson", true));
        } catch (RuntimeException e) {
            return ResponseEntity.status(HttpStatus.CONFLICT)
                    .body(Map.of("error", e.getMessage()));
        }
    }

    /**
     * Soft delete user (mark as inactive)
     */
    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<Void> deleteUser(@PathVariable Long id) {
        userManagementService.deleteUser(id);
        return ResponseEntity.noContent().build();
    }

    /** Turn a deactivated account back on */
    @PostMapping("/{id}/reactivate")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<UserDTO> reactivateUser(@PathVariable Long id) {
        return ResponseEntity.ok(userManagementService.reactivateUser(id));
    }

    /**
     * Update user roles
     */
    @PutMapping("/{id}/roles")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<UserDTO> updateUserRoles(@PathVariable Long id, @RequestBody UpdateUserRolesRequest request) {
        UserDTO updatedUser = userManagementService.updateUserRoles(id, request.getRoles());
        return ResponseEntity.ok(updatedUser);
    }

    /**
     * Who would get an account, and who may already be here under another email
     */
    @GetMapping("/generate-preview")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<com.obhl.gateway.dto.GeneratePreviewDTO> previewGenerateUsers() {
        com.obhl.gateway.dto.GeneratePreviewDTO preview = userManagementService.previewGenerateUsers();
        return ResponseEntity.ok(preview);
    }

    /**
     * Make the accounts the preview lists as ready
     */
    @PostMapping("/generate")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<List<UserDTO>> generateUsers() {
        List<UserDTO> newUsers = userManagementService.generateUsersFromPlayers();
        return ResponseEntity.status(HttpStatus.CREATED).body(newUsers);
    }

    /**
     * Split parsed CSV rows into goalies worth importing and goalies already in the league,
     * so the review modal only asks for skill ratings it will actually use.
     */
    @PostMapping("/import-goalies/preview")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<GoalieImportPreviewDTO> previewGoalieImport(@RequestParam Long seasonId, @RequestBody List<GoalieImportDTO> goalieDtos) {
        return ResponseEntity.ok(userManagementService.previewGoalieImport(goalieDtos,seasonId));
    }

    /** The season's goalies, and whether each one is full-time or a sub. */
    @GetMapping("/goalie-roster")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<List<GoalieRosterService.Goalie>> goalieRoster(@RequestParam Long seasonId) {
        return ResponseEntity.ok(goalieRoster.of(seasonId));
    }

    @PutMapping("/goalie-roster/{userId}")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<?> changeGoalie(@PathVariable Long userId, @RequestParam Long seasonId, @RequestParam boolean fullTime) {
        return goalieRoster.change(seasonId, userId, fullTime)
                ? ResponseEntity.noContent().build()
                : ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "That goalie isn\u2019t on this season\u2019s list any more."));
    }

    /**
     * Settle the season goalie roster without running an import.
     *
     * The import does this itself, so this is for a season that was imported before the roster
     * step existed, or to pick up goalies added to the Players page by hand afterwards.
     */
    @PostMapping("/goalie-roster/sync")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<GoalieRosterSyncDTO> syncGoalieRoster(@RequestParam Long seasonId) {
        return ResponseEntity.ok(userManagementService.syncSeasonGoalieRoster(seasonId));
    }

    /**
     * Import goalies from CSV data
     */
    @PostMapping("/import-goalies")
    @PreAuthorize("hasRole('ADMIN')")
    public ResponseEntity<GoalieImportResultDTO> importGoalies(@RequestParam Long seasonId, @RequestBody List<GoalieImportDTO> goalieDtos,
            org.springframework.security.core.Authentication auth) {
        return ResponseEntity.status(HttpStatus.CREATED).body(userManagementService.importGoalies(goalieDtos,seasonId,auth.getName()));
    }
}
