package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.HashSet;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.PlatformTransactionManager;

import com.obhl.gateway.client.StatsClient;
import com.obhl.gateway.dto.GoalieImportDTO;
import com.obhl.gateway.dto.UpdateUserRequest;
import com.obhl.gateway.model.Role;
import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.GoalieProfileRepository;
import com.obhl.gateway.repository.RoleRepository;
import com.obhl.gateway.repository.SeasonGoalieRepository;
import com.obhl.gateway.repository.UserRepository;

/** Changing an email and importing goalies without making a second person of anybody. */
@ExtendWith(MockitoExtension.class)
class UserManagementServicePeopleTest {
    @Mock private UserRepository userRepository;
    @Mock private RoleRepository roleRepository;
    @Mock private PasswordEncoder passwordEncoder;
    @Mock private MembershipService memberships;
    @Mock private PersonService people;
    @Mock private PlatformTransactionManager transactions;
    @Mock private StatsClient statsClient;
    @Mock private PlayerService playerService;
    @Mock private SeasonGoalieRepository seasonGoalieRepository;
    @Mock private GoalieProfileRepository goalieProfileRepository;
    @Mock private JdbcTemplate registrationDb;
    @InjectMocks private UserManagementService service;

    private final User user = new User();

    @BeforeEach
    void anAccount() {
        user.setId(7L);
        user.setUsername("pat");
        user.setEmail("pat.now@example.com");
        user.setRole("USER");
        user.setRoles(new HashSet<>());
        lenient().when(userRepository.findById(7L)).thenReturn(Optional.of(user));
        lenient().when(userRepository.save(any())).thenAnswer(call -> call.getArgument(0));
        lenient().when(people.personOf(7L)).thenReturn(Optional.of(70L));
    }

    private static UpdateUserRequest email(String email, Boolean samePerson) {
        UpdateUserRequest request = new UpdateUserRequest();
        request.setEmail(email);
        request.setSamePerson(samePerson);
        return request;
    }

    private void usedBy(boolean canBeSame) {
        when(people.otherOwner("pat.then@example.com", 7L))
                .thenReturn(Optional.of(new PersonService.Owner(80L, "Pat Example", "Summer 2026", canBeSame)));
    }

    @Test
    void anAddressOnAnOlderRecordIsAskedAboutBeforeAnythingChanges() {
        usedBy(true);
        RuntimeException asked = assertThrows(UserManagementService.SamePersonQuestion.class,
                () -> service.updateUser(7L, email("pat.then@example.com", null), "admin"));
        assertTrue(asked.getMessage().contains("Pat Example (Summer 2026)"));
        assertEquals("pat.now@example.com", user.getEmail());
        verify(people, never()).join(anyLong(), anyLong(), anyString());
    }

    @Test
    void theSamePersonIsJoinedIntoTheAccount() {
        usedBy(true);
        service.updateUser(7L, email("pat.then@example.com", true), "admin");
        verify(people).join(70L, 80L, "admin");
        assertEquals("pat.then@example.com", user.getEmail());
    }

    @Test
    void anotherPersonsAddressIsRefusedWhateverWasAnswered() {
        usedBy(false);
        assertThrows(RuntimeException.class, () -> service.updateUser(7L, email("pat.then@example.com", true), "admin"));
        verify(people, never()).join(anyLong(), anyLong(), anyString());
        assertEquals("pat.now@example.com", user.getEmail());
    }

    /** The player record is made by another service, which waits for this one to have saved the account. */
    @Test
    void aNewGoaliesAccountIsSavedBeforeTheirPlayerRecordIsAskedFor() {
        Role member = new Role();
        member.setName("USER");
        when(roleRepository.findByName("USER")).thenReturn(Optional.of(member));
        when(people.currentEmail(anyString(), any(), any())).thenAnswer(call -> call.getArgument(0));
        when(people.sameName(any(), any(), any(), any(), any()))
                .thenReturn(Optional.of(new PersonService.SameName(80L, "gil.then@example.com", 7, "Summer 2026")));
        when(userRepository.saveAndFlush(any())).thenAnswer(call -> {
            User saved = call.getArgument(0);
            saved.setId(7L);
            return saved;
        });

        service.importGoalies(List.of(new GoalieImportDTO("Gil", "Example", "gil@example.com", null, 6)), 3L, "admin");

        InOrder order = inOrder(userRepository, people, transactions, statsClient);
        order.verify(userRepository).saveAndFlush(any());
        order.verify(people).notSame(70L, 80L, "admin");
        order.verify(transactions).commit(any());
        order.verify(statsClient).createPlayers(anyList());
        verify(statsClient).getPlayerByEmailAndSeason(eq("gil@example.com"), eq(3L));
    }
}
