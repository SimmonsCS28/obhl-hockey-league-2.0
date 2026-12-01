package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.LocalDateTime;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.crypto.password.PasswordEncoder;

import com.obhl.gateway.dto.GameResponseDTO;
import com.obhl.gateway.model.ShiftAssignment;
import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.ShiftAssignmentRepository;
import com.obhl.gateway.repository.UserRepository;

/**
 * A proposal whose confirm link expired before the person answered used to be a dead end: the
 * confirm page says "contact your coordinator", and the console had nothing to re-send with. A
 * re-send mints a fresh full-lifetime link and emails it — and only counts if the email went out,
 * because replacing a link that still worked with one nobody received would make things worse.
 */
@ExtendWith(MockitoExtension.class)
class CoordinatorServiceResendTest {

    private static final Long ASSIGNMENT = 7L;
    private static final Long GAME = 22L;
    private static final Long SEASON = 15L;
    private static final Long GOALIE = 21L;
    private static final Long COORDINATOR = 1L;

    @Mock private ShiftAssignmentRepository assignmentRepository;
    @Mock private GameProxyService gameProxyService;
    @Mock private UserRepository userRepository;
    @Mock private EmailService emailService;
    @Mock private TeamService teamService;
    @Mock private PasswordEncoder passwordEncoder;

    @InjectMocks private CoordinatorService service;

    @BeforeEach
    void wiring() {
        GameResponseDTO game = new GameResponseDTO();
        game.setId(GAME);
        game.setSeasonId(SEASON);
        game.setWeek(3);
        game.setGameDate(LocalDateTime.of(2026, 9, 23, 1, 30));
        lenient().when(gameProxyService.getGameById(GAME)).thenReturn(game);
        lenient().when(assignmentRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));
        lenient().when(userRepository.findById(anyLong())).thenReturn(Optional.of(user("goalie@example.com")));
        lenient().when(teamService.getTeamById(anyLong())).thenReturn(Optional.empty());
        lenient().when(passwordEncoder.encode(anyString())).thenReturn("fresh-hash");
    }

    @Test
    void expiredLinkIsReplacedAndEmailedAsAResend() {
        ShiftAssignment expired = proposed("GOALIE");
        when(assignmentRepository.findById(ASSIGNMENT)).thenReturn(Optional.of(expired));
        when(emailService.sendShiftProposalEmail(any(), any(), any(), any(), any(), any(), any(), any(), anyBoolean()))
                .thenReturn(true);

        service.resendConfirmation(ASSIGNMENT, "GOALIE", COORDINATOR);

        ArgumentCaptor<ShiftAssignment> saved = ArgumentCaptor.forClass(ShiftAssignment.class);
        verify(assignmentRepository).save(saved.capture());
        ShiftAssignment row = saved.getValue();
        assertEquals("fresh-hash", row.getConfirmTokenHash());
        assertTrue(row.getTokenExpiresAt().isAfter(LocalDateTime.now().plusDays(6)),
                "the new link gets a full lifetime, not whatever was left of the old one");
        assertEquals(ShiftAssignment.STATUS_PROPOSED, row.getStatus());
        assertEquals(COORDINATOR, row.getAssignedBy());
        // Flagged as a re-send, and the link carries this row's id.
        verify(emailService).sendShiftProposalEmail(eq("goalie@example.com"), any(), any(), any(),
                contains("id=" + ASSIGNMENT), any(), any(), any(), eq(true));
    }

    @Test
    void unsentEmailFailsTheResend() {
        // Throwing is what rolls the transaction back, so the old link (if still live) survives.
        when(assignmentRepository.findById(ASSIGNMENT)).thenReturn(Optional.of(proposed("REF")));
        when(emailService.sendShiftProposalEmail(any(), any(), any(), any(), any(), any(), any(), any(), anyBoolean()))
                .thenReturn(false);

        RuntimeException e = assertThrows(RuntimeException.class,
                () -> service.resendConfirmation(ASSIGNMENT, "REF", COORDINATOR));
        assertTrue(e.getMessage().contains("couldn't be sent"));
    }

    @Test
    void onlyAPendingProposalCanBeResent() {
        ShiftAssignment confirmed = proposed("GOALIE");
        confirmed.setStatus(ShiftAssignment.STATUS_CONFIRMED);
        when(assignmentRepository.findById(ASSIGNMENT)).thenReturn(Optional.of(confirmed));

        assertThrows(RuntimeException.class, () -> service.resendConfirmation(ASSIGNMENT, "GOALIE", COORDINATOR));
        verify(assignmentRepository, never()).save(any());
        verify(emailService, never()).sendShiftProposalEmail(any(), any(), any(), any(), any(), any(), any(), any(), anyBoolean());
    }

    @Test
    void aCoordinatorCannotResendAnotherRolesLink() {
        when(assignmentRepository.findById(ASSIGNMENT)).thenReturn(Optional.of(proposed("GOALIE")));

        assertThrows(RuntimeException.class, () -> service.resendConfirmation(ASSIGNMENT, "REF", COORDINATOR));
        verify(assignmentRepository, never()).save(any());
    }

    @Test
    void noEmailOnFileLeavesTheRowAlone() {
        ShiftAssignment row = proposed("SCOREKEEPER");
        String oldHash = row.getConfirmTokenHash();
        when(assignmentRepository.findById(ASSIGNMENT)).thenReturn(Optional.of(row));
        when(userRepository.findById(anyLong())).thenReturn(Optional.of(user(null)));

        assertThrows(RuntimeException.class, () -> service.resendConfirmation(ASSIGNMENT, "SCOREKEEPER", COORDINATOR));
        verify(assignmentRepository, never()).save(any());
        assertEquals(oldHash, row.getConfirmTokenHash());
        assertNotEquals("fresh-hash", row.getConfirmTokenHash());
    }

    /** A PROPOSED row whose confirm link expired yesterday. */
    private static ShiftAssignment proposed(String role) {
        ShiftAssignment a = new ShiftAssignment();
        a.setId(ASSIGNMENT);
        a.setGameId(GAME);
        a.setSeasonId(SEASON);
        a.setRole(role);
        a.setSlot(1);
        a.setUserId(GOALIE);
        a.setStatus(ShiftAssignment.STATUS_PROPOSED);
        a.setPublished(false);
        a.setConfirmTokenHash("old-hash");
        a.setTokenExpiresAt(LocalDateTime.now().minusDays(1));
        a.setAssignedBy(99L);
        return a;
    }

    private static User user(String email) {
        User u = new User();
        u.setId(GOALIE);
        u.setUsername("test_goalie");
        u.setEmail(email);
        u.setFirstName("Test");
        u.setLastName("Goalie");
        return u;
    }
}
