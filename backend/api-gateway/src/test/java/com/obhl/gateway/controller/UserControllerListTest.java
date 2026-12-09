package com.obhl.gateway.controller;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.List;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.dto.UserDTO;
import com.obhl.gateway.service.UserManagementService;
import com.obhl.gateway.util.JwtUtil;

/** The Users and Roles league filter: GET /users?members=true narrows the super admin's list to one season. */
@WebMvcTest(UserController.class)
@Import(SecurityConfig.class)
class UserControllerListTest {
    @Autowired MockMvc mvc;
    @MockitoBean UserManagementService users;
    @MockitoBean JwtUtil jwt;
    @MockitoBean(name = "membershipService") com.obhl.gateway.service.MembershipService memberships;
    @MockitoBean com.obhl.gateway.service.LeagueScopeResolver leagueScopes;

    private static UserDTO account(long id) {
        UserDTO dto = new UserDTO();
        dto.setId(id);
        dto.setUsername("member" + id);
        return dto;
    }

    @BeforeEach void accounts() {
        when(users.getAllUsers()).thenReturn(List.of(account(1), account(2), account(3)));
    }

    @Test void superAdminStillSeesEveryAccountByDefault() throws Exception {
        mvc.perform(get("/api/v1/users").param("seasonId", "20").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3));
        verify(memberships, never()).eligibleUsers(any(), any());
    }

    @Test void superAdminCanListOnlyOneSeasonsMembers() throws Exception {
        when(memberships.eligibleUsers(20L, null)).thenReturn(List.of(2L, 3L));
        mvc.perform(get("/api/v1/users").param("seasonId", "20").param("members", "true").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(2))
                .andExpect(jsonPath("$[1].id").value(3));
    }

    @Test void membersWithoutASeasonListsNobody() throws Exception {
        when(memberships.eligibleUsers(null, null)).thenReturn(List.of());
        mvc.perform(get("/api/v1/users").param("members", "true").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test void commissionerIsAlwaysLimitedToTheSeason() throws Exception {
        when(memberships.eligibleUsers(20L, null)).thenReturn(List.of(3L));
        mvc.perform(get("/api/v1/users").param("seasonId", "20").with(user("commish").roles("LEAGUE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(3));
    }
}
