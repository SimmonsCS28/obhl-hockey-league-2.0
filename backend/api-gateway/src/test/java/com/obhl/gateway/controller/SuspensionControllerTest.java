package com.obhl.gateway.controller;

import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.SuspensionService;
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

@WebMvcTest(SuspensionController.class)
@Import(SecurityConfig.class)
class SuspensionControllerTest {
    private static final String LIST = "/api/v1/suspensions?league=C";
    private static final String DECIDE = "/api/v1/suspensions/games/7/players/3";

    @Autowired MockMvc mvc;
    @MockitoBean SuspensionService suspensions;
    @MockitoBean JwtUtil jwt;
    @MockitoBean LeagueScopeResolver scopes;

    @MockitoBean(name = "membershipService")
    MembershipService memberships;

    @BeforeEach
    void leagueThreeOwnsGameSeven() {
        when(memberships.leagueId("C")).thenReturn(3L);
        when(memberships.seasonForGame(7)).thenReturn(20L);
        when(memberships.leagueForSeason(20)).thenReturn(3L);
        when(memberships.managesLeague("runs-c", 3)).thenReturn(true);
        when(memberships.managesLeague("runs-d", 4)).thenReturn(true);
    }

    @Test
    void onlyWhoeverRunsTheLeagueSeesOrDecides() throws Exception {
        mvc.perform(get(LIST)).andExpect(status().isUnauthorized());
        mvc.perform(decide("0")).andExpect(status().isUnauthorized());
        for (var someone :
                new String[][] {{"skater", "USER"}, {"gm", "GM"}, {"scorer", "SCOREKEEPER"}, {"runs-d", "LEAGUE_ADMIN"}}) {
            var as = user(someone[0]).roles(someone[1]);
            mvc.perform(get(LIST).with(as)).andExpect(status().isForbidden());
            mvc.perform(decide("0").with(as)).andExpect(status().isForbidden());
        }
        verifyNoInteractions(suspensions);

        mvc.perform(get(LIST).with(user("runs-c"))).andExpect(status().isOk());
        mvc.perform(decide("4").with(user("runs-c"))).andExpect(status().isNoContent());
        mvc.perform(decide("null").with(user("boss").roles("ADMIN"))).andExpect(status().isNoContent());
        verify(suspensions).inLeague(3);
        verify(suspensions).decide("runs-c", 7, 3, 4);
        verify(suspensions).decide("boss", 7, 3, null);
    }

    private static MockHttpServletRequestBuilder decide(String games) {
        return put(DECIDE)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"games\":" + games + "}");
    }
}
