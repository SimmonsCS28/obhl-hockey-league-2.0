package com.obhl.gateway.controller;

import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.AttendanceLinks;
import com.obhl.gateway.service.AttendanceService;
import com.obhl.gateway.service.AttendanceService.*;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDate;

@WebMvcTest(AttendanceLinkController.class)
@Import({SecurityConfig.class, AttendanceLinks.class})
@TestPropertySource(properties = {"jwt.secret=only-for-this-test-0123456789abcdef", "app.frontend.url=https://league.test"})
class AttendanceLinkControllerTest {
    private static final String PAGE = "/api/v1/auth/attendance";
    private static final LocalDate THURSDAY = LocalDate.of(2026, 12, 24);
    private static final Linked CASEY = new Linked("Casey", "Bell", null);

    @Autowired MockMvc mvc;
    @Autowired AttendanceLinks links;
    @MockitoBean AttendanceService attendance;
    @MockitoBean JwtUtil jwt;
    @MockitoBean LeagueScopeResolver scopes;

    @MockitoBean(name = "membershipService")
    MembershipService memberships;

    @Test
    void openingTheLinkShowsTheGameAndSavesNothing() throws Exception {
        when(attendance.linked(7, 3)).thenReturn(CASEY);
        mvc.perform(open(7, 3, code(7, 3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.firstName").value("Casey"));
        verify(attendance).linked(7, 3);
        verifyNoMoreInteractions(attendance);
    }

    @Test
    void aTapSavesForThePersonInTheLink() throws Exception {
        mvc.perform(answer(7, 3, code(7, 3), "OUT")).andExpect(status().isOk());
        verify(attendance).answerLinked(7, 3, new Answer(Reply.OUT, THURSDAY));
    }

    @Test
    void theCodeOnlyWorksForThatPlayerAndGame() throws Exception {
        String code = code(7, 3);
        for (var request :
                new MockHttpServletRequestBuilder[] {
                    open(7, 4, code), open(8, 3, code), open(7, 3, code + "x"), open(7, 3, ""),
                    answer(7, 4, code, "OUT"), answer(8, 3, code, "OUT"), answer(7, 3, "", "OUT"),
                    answer(73, 3, code, "OUT")
                })
            // Not 401, which the site reads as "your session has ended" and signs people out.
            mvc.perform(request)
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.error").value("This link doesn't work anymore."));
        mvc.perform(
                        post(PAGE)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"game\":7,\"player\":3,\"reply\":\"OUT\"}"))
                .andExpect(status().isNotFound());
        verifyNoInteractions(attendance);
    }

    @Test
    void aLateTapSaysWhatStands() throws Exception {
        when(attendance.answerLinked(7, 3, new Answer(Reply.OUT, THURSDAY)))
                .thenThrow(new NotSaved("Closed.", Reply.GOING, THURSDAY, false, null));
        mvc.perform(answer(7, 3, code(7, 3), "OUT"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.reply").value("GOING"))
                .andExpect(jsonPath("$.open").value(false));
    }

    @Test
    void openingTheReminderLinkChangesNothing() throws Exception {
        when(attendance.reminders(3)).thenReturn(true);
        mvc.perform(get(PAGE + "/reminders").param("player", "3").param("code", reminderCode(3)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.on").value(true));
        verify(attendance).reminders(3);
        verifyNoMoreInteractions(attendance);
    }

    @Test
    void remindersGoOffAndOnWithTheLink() throws Exception {
        when(attendance.turnReminders(3, true)).thenReturn(true);
        mvc.perform(turn(3, reminderCode(3), true)).andExpect(status().isOk()).andExpect(jsonPath("$.on").value(true));
        mvc.perform(turn(3, reminderCode(3), false)).andExpect(status().isOk()).andExpect(jsonPath("$.on").value(false));
        // The form a mail program posts. It carries nothing else.
        mvc.perform(
                        post(links.unsubscribe(3).replace("https://league.test", ""))
                                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                                .content("List-Unsubscribe=One-Click"))
                .andExpect(status().isOk());
        verify(attendance, times(2)).turnReminders(3, false);
    }

    @Test
    void anotherPlayersRemindersAreOutOfReach() throws Exception {
        String code = reminderCode(3);
        for (var request :
                new MockHttpServletRequestBuilder[] {
                    get(PAGE + "/reminders").param("player", "4").param("code", code),
                    post(PAGE + "/reminders").param("player", "4").param("code", code),
                    turn(4, code, false), turn(3, "", false), turn(3, code(7, 3), false)
                })
            mvc.perform(request).andExpect(status().isNotFound());
        verifyNoInteractions(attendance);
    }

    private String reminderCode(long player) {
        String link = links.reminders(player);
        return link.substring(link.indexOf("code=") + 5);
    }

    private static MockHttpServletRequestBuilder turn(long player, String code, boolean on) {
        return put(PAGE + "/reminders")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"player\":%d,\"code\":\"%s\",\"on\":%s}".formatted(player, code, on));
    }

    private String code(long game, long player) {
        String link = links.answer(game, player);
        return link.substring(link.indexOf("code=") + 5);
    }

    private static MockHttpServletRequestBuilder open(long game, long player, String code) {
        return get(PAGE).param("game", "" + game).param("player", "" + player).param("code", code);
    }

    private static MockHttpServletRequestBuilder answer(
            long game, long player, String code, String reply) {
        return post(PAGE)
                .contentType(MediaType.APPLICATION_JSON)
                .content(
                        "{\"game\":%d,\"player\":%d,\"code\":\"%s\",\"reply\":\"%s\",\"gameNight\":\"2026-12-24\"}"
                                .formatted(game, player, code, reply));
    }
}
