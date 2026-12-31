package com.obhl.gateway.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.PersonService;
import com.obhl.gateway.service.UserManagementService;
import com.obhl.gateway.util.JwtUtil;

/** The Edit User window shows the "error" field, so a refused save has to carry the reason there. */
@WebMvcTest({UserController.class, MembershipController.class, PersonController.class})
@Import(SecurityConfig.class)
class UserErrorsTest {
    private static final String REASON = "Assign staff roles within a league";

    @Autowired MockMvc mvc;
    @MockitoBean UserManagementService users;
    @MockitoBean com.obhl.gateway.service.GoalieRosterService goalies;
    @MockitoBean PersonService people;
    @MockitoBean JwtUtil jwt;
    @MockitoBean JdbcTemplate jdbc;
    @MockitoBean LeagueScopeResolver scopes;
    @MockitoBean(name = "membershipService") MembershipService memberships;

    @Test void refusedAccountRolesSayWhy() throws Exception {
        when(users.updateUserRoles(anyLong(), any())).thenThrow(refusal(REASON));
        mvc.perform(asAdmin(put("/api/v1/users/7/roles"), "{\"roles\":[\"USER\",\"REF\"]}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(REASON));
    }

    @Test void theDatabasesOwnWordsAreNeverShown() throws Exception {
        when(users.updateUser(anyLong(), any(), any())).thenThrow(new DataIntegrityViolationException(
                "could not execute statement [ERROR: duplicate key value ... (email_lower)=(pat@example.com)]"));
        mvc.perform(asAdmin(put("/api/v1/users/7"), "{\"email\":\"pat@example.com\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("That could not be saved. Nothing was changed."));
    }

    @Test void onlyTheSiteAdminJoinsPeople() throws Exception {
        String two = "{\"keep\":1,\"join\":2}";
        mvc.perform(post("/api/v1/people/join").with(user("boss").roles("LEAGUE_ADMIN")).contentType(MediaType.APPLICATION_JSON).content(two))
                .andExpect(status().isForbidden());
        mvc.perform(asAdmin(post("/api/v1/people/join"), "{\"keep\":1}")).andExpect(status().isBadRequest());
        verifyNoInteractions(people);
        mvc.perform(asAdmin(post("/api/v1/people/join"), two)).andExpect(status().isNoContent());
        verify(people).join(eq(1L), eq(2L), anyString());
    }

    @Test void updateAndCreateAnswerBadRequestRatherThanConflict() throws Exception {
        when(users.updateUser(anyLong(), any(), any())).thenThrow(refusal(REASON));
        when(users.createUser(any())).thenThrow(refusal(REASON));
        mvc.perform(asAdmin(put("/api/v1/users/7"), "{\"role\":\"REF\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(REASON));
        mvc.perform(asAdmin(post("/api/v1/users"), """
                {"username":"new","email":"new@example.com","password":"Example!1","roles":["REF"]}
                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(REASON));
    }

    @Test void aTakenUsernameIsStillAConflict() throws Exception {
        when(users.updateUser(anyLong(), any(), any())).thenThrow(new RuntimeException("Username already exists: pat"));
        mvc.perform(asAdmin(put("/api/v1/users/7"), "{\"username\":\"pat\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Username already exists: pat"));
    }

    @Test void refusedLeagueRolesSayWhy() throws Exception {
        doThrow(refusal("Unknown appointment")).when(memberships).setAppointments(eq(7L), eq(3L), any(), any());
        mvc.perform(asAdmin(put("/api/v1/users/7/leagues/3/roles"), "[\"JANITOR\"]"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Unknown appointment"));
    }

    private static ResponseStatusException refusal(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private static MockHttpServletRequestBuilder asAdmin(MockHttpServletRequestBuilder request, String body) {
        return request.with(user("admin").roles("ADMIN")).contentType(MediaType.APPLICATION_JSON).content(body);
    }
}
