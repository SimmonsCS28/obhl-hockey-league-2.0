package com.obhl.gateway.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.AttendanceService;
import com.obhl.gateway.service.AttendanceService.*;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.SuspensionService.Suspension;
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDate;
import java.util.List;

@WebMvcTest(AttendanceController.class)
@Import(SecurityConfig.class)
class AttendanceControllerTest {
    private static final String BASE = "/api/v1/attendance";
    private static final String TEAM = BASE + "/games/7/teams/40";
    private static final LocalDate THURSDAY = LocalDate.of(2026, 12, 24);

    @Autowired MockMvc mvc;
    @MockitoBean AttendanceService attendance;
    @MockitoBean JwtUtil jwt;
    @MockitoBean LeagueScopeResolver scopes;

    @MockitoBean(name = "membershipService")
    MembershipService memberships;

    @Test
    void signedOutVisitorsSeeAndChangeNothing() throws Exception {
        for (var request :
                List.of(
                        get(BASE + "/mine"),
                        reply(put(BASE + "/games/7/me"), "GOING"),
                        get(TEAM),
                        get(BASE + "/teams/40/games"),
                        get(BASE + "/leagues"),
                        turn("true"),
                        turnEmails("true"),
                        reply(put(TEAM + "/players/3"), "OUT")))
            mvc.perform(request).andExpect(status().isUnauthorized());
        verifyNoInteractions(attendance);
    }

    @Test
    void onlyThisTeamsManagerSeesOrAnswersForItsSkaters() throws Exception {
        when(memberships.canManageTeam("gm", 40)).thenReturn(true);
        for (String username : List.of("skater", "othergm")) {
            for (String page : List.of(TEAM, BASE + "/teams/40/games"))
                mvc.perform(get(page).with(user(username).roles("USER", "GM")))
                        .andExpect(status().isForbidden());
            mvc.perform(
                            reply(put(TEAM + "/players/3"), "OUT")
                                    .with(user(username).roles("USER", "GM")))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(attendance);

        mvc.perform(get(TEAM).with(user("gm"))).andExpect(status().isOk());
        mvc.perform(get(BASE + "/teams/40/games").with(user("gm"))).andExpect(status().isOk());
        mvc.perform(reply(put(TEAM + "/players/3"), "OUT").with(user("gm")))
                .andExpect(status().isOk());
        verify(attendance).answerFor("gm", 7, 40, 3, new Answer(Reply.OUT, THURSDAY));
    }

    @Test
    void onlyAnAdminTurnsALeagueOnOrOff() throws Exception {
        when(memberships.canManageTeam("gm", 40)).thenReturn(true);
        for (String role : List.of("USER", "GM", "LEAGUE_ADMIN")) {
            mvc.perform(get(BASE + "/leagues").with(user("gm").roles(role)))
                    .andExpect(status().isForbidden());
            mvc.perform(turn("true").with(user("gm").roles(role))).andExpect(status().isForbidden());
            mvc.perform(turnEmails("true").with(user("gm").roles(role)))
                    .andExpect(status().isForbidden());
        }
        var admin = user("boss").roles("ADMIN");
        mvc.perform(turn("null").with(admin)).andExpect(status().isBadRequest());
        mvc.perform(turnEmails("null").with(admin)).andExpect(status().isBadRequest());
        verifyNoInteractions(attendance);

        mvc.perform(get(BASE + "/leagues").with(admin)).andExpect(status().isOk());
        mvc.perform(turn("true").with(admin)).andExpect(status().isOk());
        mvc.perform(turn("false").with(admin)).andExpect(status().isOk());
        mvc.perform(turnEmails("true").with(admin)).andExpect(status().isOk());
        verify(attendance).turnEmails("boss", "C", true);
        verify(attendance).turn("boss", "C", true);
        verify(attendance).turn("boss", "C", false);
    }

    @Test
    void theAnswerIsAlwaysForTheSignedInPerson() throws Exception {
        mvc.perform(
                        put(BASE + "/games/7/me")
                                .with(user("skater"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(
                                        "{\"reply\":\"GOING\",\"gameNight\":\"2026-12-24\",\"playerId\":999}"))
                .andExpect(status().isOk());
        verify(attendance).answer("skater", 7, new Answer(Reply.GOING, THURSDAY));
    }

    @Test
    void onlyGoingAndOutAreAccepted() throws Exception {
        mvc.perform(reply(put(BASE + "/games/7/me"), "MAYBE").with(user("skater")))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(attendance);
    }

    @Test
    void aLateChangeReturnsTheAnswerThatStands() throws Exception {
        when(attendance.answer(anyString(), anyLong(), any()))
                .thenThrow(new NotSaved("Closed.", Reply.GOING, THURSDAY, false, null))
                .thenThrow(new NotSaved("Closed.", null, THURSDAY, false, null));
        var request = reply(put(BASE + "/games/7/me"), "OUT").with(user("skater"));
        mvc.perform(request)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.reply").value("GOING"))
                .andExpect(jsonPath("$.open").value(false))
                .andExpect(jsonPath("$.error").value("Closed."));
        mvc.perform(request).andExpect(status().isConflict()).andExpect(jsonPath("$.reply").isEmpty());
    }

    @Test
    void aTapFromBeforeTheGameMovedReturnsTheNewNight() throws Exception {
        when(attendance.answerFor(anyString(), anyLong(), anyLong(), anyLong(), any()))
                .thenThrow(new NotSaved("Moved.", null, LocalDate.of(2026, 12, 27), true, null));
        when(memberships.canManageTeam("gm", 40)).thenReturn(true);
        mvc.perform(reply(put(TEAM + "/players/3"), "GOING").with(user("gm")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.gameNight").value("2026-12-27"))
                .andExpect(jsonPath("$.open").value(true))
                .andExpect(jsonPath("$.reply").isEmpty());
    }

    @Test
    void goingWhileSuspendedSaysWhy() throws Exception {
        when(attendance.answer(anyString(), anyLong(), any()))
                .thenThrow(
                        new NotSaved(
                                "Suspended.",
                                null,
                                THURSDAY,
                                true,
                                new Suspension("MATCH_PENALTY", THURSDAY.minusDays(7), null, null)));
        mvc.perform(reply(put(BASE + "/games/7/me"), "GOING").with(user("skater")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.suspension.reason").value("MATCH_PENALTY"))
                .andExpect(jsonPath("$.suspension.night").value("2026-12-17"))
                .andExpect(jsonPath("$.suspension.games").isEmpty());
    }

    private static MockHttpServletRequestBuilder turn(String on) {
        return turn("/leagues/C", on);
    }

    private static MockHttpServletRequestBuilder turnEmails(String on) {
        return turn("/leagues/C/emails", on);
    }

    private static MockHttpServletRequestBuilder turn(String path, String on) {
        return put(BASE + path)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"on\":" + on + "}");
    }

    private static MockHttpServletRequestBuilder reply(
            MockHttpServletRequestBuilder request, String value) {
        return request.contentType(MediaType.APPLICATION_JSON)
                .content("{\"reply\":\"" + value + "\",\"gameNight\":\"2026-12-24\"}");
    }
}
