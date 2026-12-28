package com.obhl.gateway.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.DraftAccessService;
import com.obhl.gateway.util.JwtUtil;

/**
 * Only a league's own commissioner may touch its draft. League C is 2 and league D is 3 here;
 * "cass" commissions C and "dee" commissions D.
 */
@WebMvcTest(LeagueProxyController.class)
@Import({SecurityConfig.class, DraftAccessService.class})
@TestPropertySource(properties = "league.service.url=http://league")
class LeagueProxyControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean RestTemplate restTemplate;
    @MockitoBean JdbcTemplate jdbc;
    @MockitoBean JwtUtil jwt;
    @MockitoBean(name = "membershipService") com.obhl.gateway.service.MembershipService memberships;
    @MockitoBean com.obhl.gateway.service.LeagueScopeResolver leagueScopes;

    @BeforeEach
    void leagues() {
        when(memberships.managesLeague("cass", 2L)).thenReturn(true);
        when(memberships.managesLeague("dee", 3L)).thenReturn(true);
        // Draft 9, draft skate 9 and season 40 are all league C's.
        when(jdbc.queryForList(anyString(), eq(Long.class), eq(9L))).thenReturn(List.of(2L));
        when(jdbc.queryForList(anyString(), eq(Long.class), eq(40L))).thenReturn(List.of(2L));
        when(restTemplate.exchange(anyString(), any(HttpMethod.class), any(), eq(String.class), any(Object[].class)))
                .thenReturn(ResponseEntity.ok("{}"));
    }

    static Stream<MockHttpServletRequestBuilder> everyCallOnLeagueC() {
        return Stream.of(
                get("/api/league/draft/status").param("leagueId", "2"),
                get("/api/league/draft/last-gms").param("leagueId", "2"),
                get("/api/league/draft/past-teams").param("leagueId", "2").param("seasonId", "40"),
                get("/api/league/draft/people").param("leagueId", "2").param("q", "sam"),
                multipart("/api/league/import/registration").file("file", new byte[] {1}).param("leagueId", "2"),
                body(post("/api/league/draft/seasons"), "{\"leagueDefinitionId\":2}"),
                body(post("/api/league/draft/save"), "{\"seasonId\":40}"),
                body(put("/api/league/draft/save/9"), "{\"seasonId\":40}"),
                delete("/api/league/draft/save/9"),
                get("/api/league/draft/9"),
                post("/api/league/draft/9/finalize"),
                post("/api/league/draft/9/share"),
                get("/api/league/draft/9/share"),
                delete("/api/league/draft/9/share"),
                get("/api/league/draft-skate").param("leagueId", "2"),
                multipart("/api/league/draft-skate/registration").file("file", new byte[] {1}).param("leagueId", "2"),
                body(put("/api/league/draft-skate/9/rookies"), "{\"5\":{\"absent\":true}}"),
                delete("/api/league/draft-skate/9/rookies/5"),
                post("/api/league/draft-skate/9/link"),
                post("/api/league/draft-skate/9/gms/5/reopen"),
                delete("/api/league/draft-skate/9/gms/5"),
                delete("/api/league/draft-skate/9"));
    }

    private static MockHttpServletRequestBuilder body(MockHttpServletRequestBuilder request, String json) {
        return request.contentType(MediaType.APPLICATION_JSON).content(json);
    }

    @ParameterizedTest @MethodSource("everyCallOnLeagueC")
    void theLeaguesCommissionerMay(MockHttpServletRequestBuilder call) throws Exception {
        mvc.perform(call.with(user("cass").roles("USER"))).andExpect(status().isOk());
    }

    @ParameterizedTest @MethodSource("everyCallOnLeagueC")
    void anotherLeaguesCommissionerMayNot(MockHttpServletRequestBuilder call) throws Exception {
        mvc.perform(call.with(user("dee").roles("USER", "LEAGUE_ADMIN"))).andExpect(status().isForbidden());
        verifyNoInteractions(restTemplate);
    }

    @ParameterizedTest @MethodSource("everyCallOnLeagueC")
    void anAdminWhoIsNotTheCommissionerMayNot(MockHttpServletRequestBuilder call) throws Exception {
        mvc.perform(call.with(user("boss").roles("USER", "ADMIN"))).andExpect(status().isForbidden());
        verifyNoInteractions(restTemplate);
    }

    @ParameterizedTest @MethodSource("everyCallOnLeagueC")
    void nobodyMayWithoutSigningIn(MockHttpServletRequestBuilder call) throws Exception {
        mvc.perform(call).andExpect(status().isUnauthorized());
        verifyNoInteractions(restTemplate);
    }

    /** Naming your own league in the body does not help when the draft belongs to another one. */
    @Test void theLeagueComesFromTheStoredDraft() throws Exception {
        mvc.perform(body(put("/api/league/draft/save/9"), "{\"seasonId\":50,\"leagueDefinitionId\":3}")
                .with(user("dee").roles("USER"))).andExpect(status().isForbidden());
        verifyNoInteractions(restTemplate);
    }

    @Test void aDraftOrSeasonNobodyCanPlaceIsRefused() throws Exception {
        when(jdbc.queryForList(anyString(), eq(Long.class), anyLong())).thenReturn(List.of());
        mvc.perform(get("/api/league/draft/77").with(user("cass"))).andExpect(status().isForbidden());
        for (String json : List.of("{}", "{\"seasonId\":null}", "{\"seasonId\":\"40\"}", "not json"))
            mvc.perform(body(post("/api/league/draft/save"), json).with(user("cass"))).andExpect(status().isForbidden());
        verifyNoInteractions(restTemplate);
    }

    @Test void theReasonForARefusalReachesTheCommissioner() throws Exception {
        when(restTemplate.exchange(anyString(), any(HttpMethod.class), any(), eq(String.class), any(Object[].class)))
                .thenThrow(HttpClientErrorException.create(HttpStatus.CONFLICT, "Conflict", null,
                        "{\"error\":\"The draft for Winter is already finished.\"}".getBytes(StandardCharsets.UTF_8), null));
        mvc.perform(body(post("/api/league/draft/save"), "{\"seasonId\":40}").with(user("cass")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("The draft for Winter is already finished."));
    }

    /** league-service creates the teams through this gateway, so it needs the caller's own sign-in. */
    @Test void finalizePassesTheCallersSignInAlong() throws Exception {
        when(jwt.extractUsername("their-token")).thenReturn("cass");
        mvc.perform(post("/api/league/draft/9/finalize").with(user("cass")).header("Authorization", "Bearer their-token"))
                .andExpect(status().isOk());
        verify(restTemplate).exchange(eq("http://league/draft/9/finalize"), eq(HttpMethod.POST),
                argThat(e -> "Bearer their-token".equals(e.getHeaders().getFirst("Authorization"))),
                eq(String.class), any(Object[].class));
    }

    @Test void everyEndpointSaysWhoMayUseIt() {
        assertThat(Arrays.stream(LeagueProxyController.class.getDeclaredMethods())
                .filter(m -> AnnotatedElementUtils.hasAnnotation(m, RequestMapping.class)))
                .isNotEmpty()
                .allSatisfy(m -> assertThat(m.getAnnotation(PreAuthorize.class)).as(m.getName()).isNotNull());
    }
}
