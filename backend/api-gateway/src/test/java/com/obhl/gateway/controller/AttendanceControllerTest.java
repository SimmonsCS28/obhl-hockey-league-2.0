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
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.List;

@WebMvcTest(AttendanceController.class)
@Import(SecurityConfig.class)
class AttendanceControllerTest {
    private static final String BASE = "/api/v1/attendance";
    private static final String TEAM = BASE + "/games/7/teams/40";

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
                        reply(put(TEAM + "/players/3"), "OUT")))
            mvc.perform(request).andExpect(status().isUnauthorized());
        verifyNoInteractions(attendance);
    }

    @Test
    void onlyThisTeamsManagerSeesOrAnswersForItsSkaters() throws Exception {
        when(memberships.canManageTeam("gm", 40)).thenReturn(true);
        for (String username : List.of("skater", "othergm")) {
            mvc.perform(get(TEAM).with(user(username).roles("USER", "GM")))
                    .andExpect(status().isForbidden());
            mvc.perform(
                            reply(put(TEAM + "/players/3"), "OUT")
                                    .with(user(username).roles("USER", "GM")))
                    .andExpect(status().isForbidden());
        }
        verifyNoInteractions(attendance);

        mvc.perform(get(TEAM).with(user("gm"))).andExpect(status().isOk());
        mvc.perform(reply(put(TEAM + "/players/3"), "OUT").with(user("gm")))
                .andExpect(status().isOk());
        verify(attendance).answerFor("gm", 7, 40, 3, new Answer(Reply.OUT));
    }

    @Test
    void theAnswerIsAlwaysForTheSignedInPerson() throws Exception {
        mvc.perform(
                        put(BASE + "/games/7/me")
                                .with(user("skater"))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"reply\":\"GOING\",\"playerId\":999}"))
                .andExpect(status().isOk());
        verify(attendance).answer("skater", 7, new Answer(Reply.GOING));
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
                .thenThrow(new AnswersClosed(Reply.GOING))
                .thenThrow(new AnswersClosed(null));
        var request = reply(put(BASE + "/games/7/me"), "OUT").with(user("skater"));
        mvc.perform(request)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.reply").value("GOING"))
                .andExpect(jsonPath("$.error").isNotEmpty());
        mvc.perform(request).andExpect(status().isConflict()).andExpect(jsonPath("$.reply").isEmpty());
    }

    private static MockHttpServletRequestBuilder reply(
            MockHttpServletRequestBuilder request, String value) {
        return request.contentType(MediaType.APPLICATION_JSON)
                .content("{\"reply\":\"" + value + "\"}");
    }
}
