package com.obhl.gateway.controller;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.RestTemplate;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.util.JwtUtil;

@WebMvcTest(GMProxyController.class)
@Import(SecurityConfig.class)
class GMProxyControllerTest {
    private static final String RATING = "/api/v1/gm/players/7/skill";

    @Autowired MockMvc mvc;
    @MockitoBean RestTemplate services;
    @MockitoBean JwtUtil jwt;
    @MockitoBean com.obhl.gateway.service.MembershipService memberships;
    @MockitoBean com.obhl.gateway.service.LeagueScopeResolver leagueScopes;

    private int rate(String role) throws Exception {
        return mvc.perform(patch(RATING).content("{\"skillRating\":7}").contentType("application/json").with(user("someone").roles(role)))
                .andReturn().getResponse().getStatus();
    }

    @Test void adminsGmsAndGoalieCoordinatorsCanSendARating() throws Exception {
        when(services.exchange(contains(RATING), eq(HttpMethod.PATCH), any(), eq(String.class))).thenReturn(ResponseEntity.ok("{}"));
        for (String role : new String[] { "ADMIN", "GM", "GOALIE_COORDINATOR" })
            assertEquals(200, rate(role), role);
    }

    @Test void nobodyElseCan() throws Exception {
        for (String role : new String[] { "USER", "PLAYER", "GOALIE", "REF_COORDINATOR", "SCOREKEEPER_COORDINATOR" })
            assertEquals(403, rate(role), role);
        mvc.perform(patch(RATING)).andExpect(status().isUnauthorized());
        verifyNoInteractions(services);
    }

    @Test void theRestOfTheGmToolsStayClosedToGoalieCoordinators() throws Exception {
        mvc.perform(patch("/api/v1/gm/players/7/jersey").with(user("c").roles("GOALIE_COORDINATOR"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/gm/team/7/roster").with(user("c").roles("GOALIE_COORDINATOR"))).andExpect(status().isForbidden());
        mvc.perform(get(RATING).with(user("c").roles("GOALIE_COORDINATOR"))).andExpect(status().isForbidden());
        verifyNoInteractions(services);
    }
}
