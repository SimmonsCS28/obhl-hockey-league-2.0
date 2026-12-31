package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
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
import com.obhl.gateway.dto.PlayerDto;
import com.obhl.gateway.dto.UpdateUserRequest;
import com.obhl.gateway.model.Role;
import com.obhl.gateway.model.SeasonGoalie;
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
    @Mock private GoalieRosterService goalieRoster;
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

        service.importGoalies(List.of(new GoalieImportDTO("Gil", "Example", "gil@example.com", null, 6, null)), 3L, "admin");

        InOrder order = inOrder(userRepository, people, transactions, statsClient);
        order.verify(userRepository).saveAndFlush(any());
        order.verify(people).notSame(70L, 80L, "admin");
        order.verify(transactions).commit(any());
        order.verify(statsClient).createPlayers(anyList());
        verify(statsClient).getPlayerByEmailAndSeason(eq("gil@example.com"), eq(3L));
    }

    private static PlayerDto goalie(Long id, String email, long season, boolean signedUp) {
        PlayerDto row = new PlayerDto();
        row.setId(id);
        row.setEmail(email);
        row.setSeasonId(season);
        row.setPosition("G");
        row.setSkillRating(7);
        row.setIsActive(signedUp);
        return row;
    }

    private void account(long id, String email) {
        User goalie = new User();
        goalie.setId(id);
        goalie.setEmail(email);
        lenient().when(userRepository.findByEmailIgnoreCase(email)).thenReturn(Optional.of(goalie));
        lenient().when(userRepository.findById(id)).thenReturn(Optional.of(goalie));
    }

    private static SeasonGoalie onSeason(long season, long userId, boolean fullTime) {
        SeasonGoalie row = new SeasonGoalie();
        row.setSeasonId(season);
        row.setUserId(userId);
        row.setIsFulltime(fullTime);
        return row;
    }

    /** Signing up means full-time, unless the admin says they only want to fill in. */
    @Test
    void eachGoalieInTheFileIsFullTimeOrASubAsChosen() {
        when(roleRepository.findByName("USER")).thenReturn(Optional.of(new Role()));
        when(people.currentEmail(anyString(), any(), any())).thenAnswer(call -> call.getArgument(0));
        account(11L, "fay@example.com");
        account(12L, "sam@example.com");

        service.importGoalies(List.of(
                new GoalieImportDTO("Fay", "Example", "fay@example.com", null, 5, null),
                new GoalieImportDTO("Sam", "Example", "sam@example.com", null, 5, true)), 3L, "admin");

        verify(goalieRoster).put(3L, 11L, true);
        InOrder order = inOrder(goalieRoster, statsClient);
        order.verify(goalieRoster).put(3L, 12L, false);
        order.verify(statsClient).createPlayers(anyList());
    }

    /** Last season's goalies are kept as subs until they sign up, and signing up late has to count. */
    @Test
    void aGoalieKeptAsASubCanStillSignUp() {
        when(roleRepository.findByName("USER")).thenReturn(Optional.of(new Role()));
        when(people.currentEmail(anyString(), any(), any())).thenAnswer(call -> call.getArgument(0));
        account(11L, "late@example.com");
        when(statsClient.getPlayerByEmailAndSeason("late@example.com", 3L)).thenReturn(goalie(900L, "late@example.com", 3L, false));
        List<GoalieImportDTO> file = List.of(new GoalieImportDTO("Late", "Example", "late@example.com", null, 5, null));

        var row = service.previewGoalieImport(file, 3L).getToCarryForward().get(0);
        assertEquals(7, row.getSkillRating());
        assertTrue(row.isSubUntilNow());

        service.importGoalies(file, 3L, "admin");
        verify(goalieRoster).put(3L, 11L, true);
        verify(registrationDb).update(contains("is_active=true"), eq((Object) 900L));
        verify(statsClient, never()).createPlayers(anyList());
    }

    /** Somebody on a team can fill in as a goalie. Their one record this season stays the skater's. */
    @Test
    void aSkaterWhoSignsUpAsAGoalieIsAddedAsASub() {
        when(roleRepository.findByName("USER")).thenReturn(Optional.of(new Role()));
        when(people.currentEmail(anyString(), any(), any())).thenAnswer(call -> call.getArgument(0));
        account(11L, "sky@example.com");
        PlayerDto skater = goalie(900L, "sky@example.com", 3L, true);
        skater.setPosition("F");
        when(statsClient.getPlayerByEmailAndSeason("sky@example.com", 3L)).thenReturn(skater);
        List<GoalieImportDTO> file = List.of(new GoalieImportDTO("Sky", "Example", "sky@example.com", null, 5, null));

        assertEquals("sky@example.com", service.previewGoalieImport(file, 3L).getSkaters().get(0).getGoalie().getEmail());

        service.importGoalies(file, 3L, "admin");
        verify(goalieRoster).put(3L, 11L, false);
        verify(statsClient, never()).createPlayers(anyList());
        verify(registrationDb, never()).update(anyString(), any(Object[].class));

        when(seasonGoalieRepository.findBySeasonIdAndUserId(3L, 11L)).thenReturn(Optional.of(onSeason(3L, 11L, false)));
        var again = service.previewGoalieImport(file, 3L);
        assertTrue(again.getSkaters().isEmpty());
        assertEquals(1, again.getAlreadyInLeague().size());
    }

    /** A returning goalie brings back a goalie's rating, and somebody who only ever skated is new in goal. */
    @Test
    void aSkatersRatingIsNeverCarriedIntoGoal() {
        when(people.currentEmail(anyString(), any(), any())).thenAnswer(call -> call.getArgument(0));
        when(registrationDb.queryForList(anyString(), eq(Long.class), any(Object[].class))).thenReturn(List.of(3L, 2L, 1L));
        account(11L, "both@example.com");
        account(12L, "skated@example.com");
        PlayerDto skatedLast = goalie(901L, "both@example.com", 2L, false), onlySkated = goalie(902L, "skated@example.com", 2L, false);
        skatedLast.setPosition("D");
        skatedLast.setSkillRating(3);
        onlySkated.setPosition("F");
        when(playerService.getAllPlayers()).thenReturn(List.of(skatedLast, onlySkated, goalie(900L, "both@example.com", 1L, false)));

        var preview = service.previewGoalieImport(List.of(
                new GoalieImportDTO("Bo", "Example", "both@example.com", null, 5, null),
                new GoalieImportDTO("Sky", "Example", "skated@example.com", null, 5, null)), 3L);

        assertEquals(7, preview.getToCarryForward().get(0).getSkillRating());
        assertEquals("skated@example.com", preview.getToImport().get(0).getEmail());
    }

    @Test
    void settlingTheRosterOnlyAddsWhoIsMissing() {
        when(playerService.getAllPlayers()).thenReturn(List.of(
                goalie(901L, "sam@example.com", 3L, true), goalie(902L, "new@example.com", 3L, true)));
        account(12L, "sam@example.com");
        account(13L, "new@example.com");
        // Signed up, and an admin made them a sub.
        when(seasonGoalieRepository.findBySeasonId(3L)).thenReturn(List.of(onSeason(3L, 12L, false)));

        service.syncSeasonGoalieRoster(3L);

        verify(goalieRoster).put(3L, 13L, true);
        verify(goalieRoster, never()).put(eq(3L), eq(12L), anyBoolean());
    }
}
