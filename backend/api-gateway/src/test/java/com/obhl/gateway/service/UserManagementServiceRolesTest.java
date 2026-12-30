package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.function.Executable;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.dto.CreateUserRequest;
import com.obhl.gateway.dto.UpdateUserRequest;
import com.obhl.gateway.dto.UserDTO;
import com.obhl.gateway.model.Role;
import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.RoleRepository;
import com.obhl.gateway.repository.UserRepository;

/**
 * Accounts from before the multi-league change still hold site-wide staff roles. Saving one must
 * keep them, while a staff role the account does not have is still refused: those are granted
 * within a league.
 */
@ExtendWith(MockitoExtension.class)
class UserManagementServiceRolesTest {

    @Mock private UserRepository userRepository;
    @Mock private RoleRepository roleRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private MembershipService memberships;
    @Mock private PersonService people;
    @InjectMocks private UserManagementService service;

    @BeforeEach
    void repositories() {
        lenient().when(roleRepository.findByName(anyString()))
                .thenAnswer(call -> Optional.of(role(call.getArgument(0))));
        lenient().when(userRepository.save(any())).thenAnswer(call -> call.getArgument(0));
    }

    @Test
    void savingExistingStaffRolesKeepsThem() {
        User user = account("REF", "USER", "REF", "GOALIE", "SCOREKEEPER");

        service.updateUserRoles(7L, List.of("GOALIE", "USER", "SCOREKEEPER", "REF"));

        assertEquals(Set.of("USER", "REF", "GOALIE", "SCOREKEEPER"), names(user));
        assertEquals("REF", user.getRole(), "the old single role must not change with the order of the list");
    }

    @Test
    void savingACoordinatorNeverWritesARoleTooLongForTheOldColumn() {
        User user = account("USER", "SCOREKEEPER_COORDINATOR", "REF_COORDINATOR");

        service.updateUserRoles(7L, List.of("SCOREKEEPER_COORDINATOR", "REF_COORDINATOR"));
        assertEquals("REF_COORDINATOR", user.getRole());
        assertEquals(Set.of("SCOREKEEPER_COORDINATOR", "REF_COORDINATOR"), names(user));

        User only = account("ADMIN", "ADMIN", "SCOREKEEPER_COORDINATOR");
        service.updateUserRoles(7L, List.of("SCOREKEEPER_COORDINATOR"));
        assertEquals("USER", only.getRole(), "a removed ADMIN must not linger in the old column");
    }

    @Test
    void aRoleOnlyInTheOldColumnCountsAsHeld() {
        User user = account("REF");

        service.updateUserRoles(7L, List.of("REF"));

        assertEquals(Set.of("REF"), names(user));
        assertEquals("REF", user.getRole());
    }

    @Test
    void addingANewStaffRoleIsRefused() {
        User user = account("REF", "USER", "REF");

        assertRefused(() -> service.updateUserRoles(7L, List.of("USER", "REF", "GOALIE")));
        assertRefused(() -> service.updateUserRoles(7L, List.of("USER", "LEAGUE_ADMIN")));

        assertEquals(Set.of("USER", "REF"), names(user));
        verify(userRepository, never()).save(any());
    }

    @Test
    void adminAndUserCanStillBeAddedAndRemoved() {
        User user = account("USER", "USER", "REF");

        service.updateUserRoles(7L, List.of("USER", "REF", "ADMIN"));
        assertEquals(Set.of("USER", "REF", "ADMIN"), names(user));

        service.updateUserRoles(7L, List.of("REF", "ADMIN"));
        assertEquals(Set.of("REF", "ADMIN"), names(user));

        service.updateUserRoles(7L, List.of("REF", "USER"));
        assertEquals(Set.of("REF", "USER"), names(user));
    }

    @Test
    void removingAdminAlsoClearsItFromTheOldColumn() {
        User user = account("ADMIN", "ADMIN", "USER");

        service.updateUserRoles(7L, List.of("USER"));

        assertEquals("USER", user.getRole());
    }

    @Test
    void updateUserAcceptsStaffRolesTheAccountHas() {
        User user = account("REF", "USER", "REF", "GOALIE");
        UpdateUserRequest request = new UpdateUserRequest();
        request.setFirstName("Pat");
        request.setRoles(Set.of("USER", "REF", "GOALIE"));

        service.updateUser(7L, request, "admin");

        assertEquals("Pat", user.getFirstName());
        assertEquals(Set.of("USER", "REF", "GOALIE"), names(user));
        assertEquals("REF", user.getRole());
    }

    @Test
    void updateUserWithTheOldSingleRoleKeepsTheOtherRoles() {
        User user = account("REF", "USER", "REF", "GOALIE");
        UpdateUserRequest request = new UpdateUserRequest();
        request.setFirstName("Pat");
        request.setRole("REF");

        service.updateUser(7L, request, "admin");

        assertEquals("Pat", user.getFirstName());
        assertEquals(Set.of("USER", "REF", "GOALIE"), names(user));
        assertEquals("REF", user.getRole());
    }

    @Test
    void updateUserRefusesANewStaffRole() {
        account("USER", "USER");
        UpdateUserRequest list = new UpdateUserRequest();
        list.setRoles(Set.of("USER", "REF"));
        UpdateUserRequest single = new UpdateUserRequest();
        single.setRole("REF");

        assertRefused(() -> service.updateUser(7L, list, "admin"));
        assertRefused(() -> service.updateUser(7L, single, "admin"));

        verify(userRepository, never()).save(any());
    }

    @Test
    void createUserRefusesEveryStaffRole() {
        CreateUserRequest request = new CreateUserRequest();
        request.setRoles(Set.of("USER", "REF"));

        assertRefused(() -> service.createUser(request));

        verify(userRepository, never()).save(any());
    }

    @Test
    void aFormerGmIsNoLongerShownAsOne() {
        account("GM", "USER", "GM");

        UserDTO shown = service.getUserById(7L);

        assertEquals(Set.of("USER"), shown.getRoles());
        assertEquals("USER", shown.getRole());
    }

    @Test
    void aNewGmIsShownWithoutARoleBeingAdded() {
        account("REF", "USER", "REF");
        when(memberships.currentGms()).thenReturn(Set.of(7L));

        assertEquals(Set.of("USER", "REF", "GM"), service.getUserById(7L).getRoles());

        account("REF");
        assertEquals(Set.of("REF", "GM"), service.getUserById(7L).getRoles());
    }

    @Test
    void savingAGmKeepsTheirOtherRolesAndStoresNoGm() {
        User user = account("USER", "USER", "REF");
        when(memberships.currentGms()).thenReturn(Set.of(7L));

        UserDTO saved = service.updateUserRoles(7L, List.of("USER", "REF", "GM"));

        assertEquals(Set.of("USER", "REF"), names(user));
        assertEquals(Set.of("USER", "REF", "GM"), saved.getRoles());

        UpdateUserRequest request = new UpdateUserRequest();
        request.setRoles(Set.of("USER", "REF", "GM"));
        service.updateUser(7L, request, "admin");
        assertEquals(Set.of("USER", "REF"), names(user));
    }

    @Test
    void savingAFormerGmDropsTheOldRole() {
        User user = account("GM", "USER", "GM");

        service.updateUserRoles(7L, List.of("USER"));

        assertEquals(Set.of("USER"), names(user));
        assertEquals("USER", user.getRole());
    }

    /** Account 7, with this value in the old single-role column and these roles in user_roles. */
    private User account(String oldRole, String... roles) {
        User user = new User();
        user.setId(7L);
        user.setUsername("staffer");
        user.setEmail("staffer@example.com");
        user.setRole(oldRole);
        user.setRoles(new HashSet<>());
        for (String name : roles) {
            user.getRoles().add(role(name));
        }
        lenient().when(userRepository.findById(7L)).thenReturn(Optional.of(user));
        return user;
    }

    private static Role role(String name) {
        Role role = new Role();
        role.setName(name);
        return role;
    }

    private static Set<String> names(User user) {
        return user.getRoles().stream().map(Role::getName).collect(Collectors.toSet());
    }

    private static void assertRefused(Executable save) {
        ResponseStatusException refused = assertThrows(ResponseStatusException.class, save);
        assertEquals(HttpStatus.BAD_REQUEST, refused.getStatusCode());
        assertEquals("Assign staff roles within a league", refused.getReason());
    }
}
