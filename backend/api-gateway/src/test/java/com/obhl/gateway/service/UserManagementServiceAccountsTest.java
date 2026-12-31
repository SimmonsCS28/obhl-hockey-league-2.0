package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.obhl.gateway.dto.AuthDto;
import com.obhl.gateway.dto.CreateUserRequest;
import com.obhl.gateway.dto.PlayerDto;
import com.obhl.gateway.dto.UpdateUserRequest;
import com.obhl.gateway.dto.UserDTO;
import com.obhl.gateway.model.Role;
import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.RoleRepository;
import com.obhl.gateway.repository.UserRepository;
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.function.Executable;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/** First passwords, turned-off accounts and league roles on the Users & Roles page. */
@ExtendWith(MockitoExtension.class)
class UserManagementServiceAccountsTest {
    private static final String SHARED = "Welcome1!";

    @Mock private UserRepository userRepository;
    @Mock private RoleRepository roleRepository;
    @Spy private PasswordEncoder passwordEncoder = new BCryptPasswordEncoder(4);
    @Mock private MembershipService memberships;
    @Mock private PlayerService playerService;
    @InjectMocks private UserManagementService service;

    @BeforeEach
    void repositories() {
        lenient().when(roleRepository.findByName(anyString())).thenAnswer(call -> {
            Role role = new Role();
            role.setName(call.getArgument(0));
            return Optional.of(role);
        });
        lenient().when(userRepository.save(any())).thenAnswer(call -> call.getArgument(0));
    }

    @Test
    void anAdminCanAskForANewPasswordAtTheFirstSignIn() {
        assertTrue(service.createUser(newPerson(true)).getMustChangePassword());
        assertFalse(service.createUser(newPerson(false)).getMustChangePassword());
        assertFalse(service.createUser(newPerson(null)).getMustChangePassword(), "people who sign up themselves");
    }

    @Test
    void generatedAccountsHaveAPasswordNobodyKnows() {
        PlayerDto player = new PlayerDto();
        player.setEmail("Nell@example.test");
        when(playerService.getAllPlayers()).thenReturn(List.of(player));

        List<UserDTO> made = service.generateUsersFromPlayers();

        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(userRepository).save(saved.capture());
        assertEquals(1, made.size());
        assertTrue(made.get(0).getMustChangePassword());
        assertFalse(passwordEncoder.matches(SHARED, saved.getValue().getPasswordHash()));
    }

    @Test
    void nobodyCanChooseTheOldSharedPassword() {
        User casey = account(7L, true);
        casey.setSecurityAnswerHash(passwordEncoder.encode("rex"));
        casey.setPasswordHash(passwordEncoder.encode("old"));
        casey.setPasswordResetTokenHash(passwordEncoder.encode("link"));
        casey.setPasswordResetExpiresAt(java.time.Instant.now().plusSeconds(60));
        String before = casey.getPasswordHash();
        lenient().when(userRepository.findByUsernameIgnoreCaseOrEmailIgnoreCase("casey", "casey")).thenReturn(Optional.of(casey));
        lenient().when(userRepository.findByEmailIgnoreCase("casey")).thenReturn(Optional.of(casey));
        AuthService signIn = new AuthService(userRepository, passwordEncoder, mock(JwtUtil.class));
        AuthDto.ChangePasswordRequest change = new AuthDto.ChangePasswordRequest();
        change.setOldPassword("old");
        change.setNewPassword(SHARED);
        AuthDto.UpdateProfileRequest profile = new AuthDto.UpdateProfileRequest();
        profile.setCurrentPassword("old");
        profile.setNewPassword(SHARED);
        UpdateUserRequest reset = new UpdateUserRequest();
        reset.setNewPassword(SHARED);
        CreateUserRequest created = newPerson(true);
        created.setPassword(SHARED);

        for (Executable attempt : List.<Executable>of(
                () -> signIn.changePassword(7L, change),
                () -> signIn.updateProfile(7L, profile),
                () -> service.updateUser(7L, reset),
                () -> service.createUser(created),
                () -> service.verifyAndResetPassword("casey", "rex", SHARED),
                () -> service.resetPasswordWithToken("casey", "link", SHARED)))
            assertTrue(assertThrows(RuntimeException.class, attempt).getMessage().startsWith("Too many people know"));

        assertEquals(before, casey.getPasswordHash());
        verify(userRepository, never()).save(any());
    }

    @Test
    void anEmailOnATurnedOffAccountSaysHowToTurnItBackOn() {
        User off = account(7L, false);
        when(userRepository.findByEmailIgnoreCase("nell@example.test")).thenReturn(Optional.of(off));
        String turnedOff = assertThrows(RuntimeException.class, () -> service.createUser(newPerson(true))).getMessage();
        assertTrue(turnedOff.endsWith("press Reactivate."), turnedOff);

        off.setIsActive(true);
        assertEquals("Email already exists: nell@example.test",
                assertThrows(RuntimeException.class, () -> service.createUser(newPerson(true))).getMessage());
    }

    @Test
    void aTurnedOffAccountComesBackWithItsRoles() {
        User off = account(7L, false);

        assertTrue(service.reactivateUser(7L).getIsActive());

        assertTrue(off.getIsActive());
        assertEquals(1, off.getRoles().size());
    }

    @Test
    void anAccountThatWasJoinedToAnotherStaysOffAndOutOfTheList() {
        User joined = account(7L, false);
        joined.setEmail("joined-7@joined.invalid");
        when(userRepository.findAll()).thenReturn(List.of(joined));

        assertTrue(service.getEveryAccount().isEmpty());
        assertEquals(HttpStatus.NOT_FOUND,
                assertThrows(ResponseStatusException.class, () -> service.reactivateUser(7L)).getStatusCode());
        assertFalse(joined.getIsActive());
    }

    @Test
    void theAdminListHasTurnedOffAccountsAndLeagueRoles() {
        User on = account(7L, true);
        User off = account(8L, false);
        when(userRepository.findAll()).thenReturn(List.of(on, off));
        when(memberships.rolesByLeague()).thenReturn(Map.of(7L, Map.of("SCOREKEEPER", List.of("C", "D"))));

        List<UserDTO> list = service.getEveryAccount();

        assertEquals(List.of(true, false), list.stream().map(UserDTO::getIsActive).toList());
        assertEquals(List.of("C", "D"), list.get(0).getLeagueRoles().get("SCOREKEEPER"));
        assertEquals(Map.of(), list.get(1).getLeagueRoles());
    }

    private CreateUserRequest newPerson(Boolean mustChange) {
        CreateUserRequest request = new CreateUserRequest();
        request.setUsername("nell@example.test");
        request.setEmail("nell@example.test");
        request.setPassword("Blue-Skates-41");
        request.setMustChangePassword(mustChange);
        return request;
    }

    private User account(Long id, boolean active) {
        User user = new User();
        user.setId(id);
        user.setUsername("person" + id);
        user.setEmail("person" + id + "@example.test");
        user.setIsActive(active);
        Role role = new Role();
        role.setName("USER");
        user.setRoles(new HashSet<>(Set.of(role)));
        lenient().when(userRepository.findById(id)).thenReturn(Optional.of(user));
        return user;
    }
}
