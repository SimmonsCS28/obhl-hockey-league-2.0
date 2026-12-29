package com.obhl.gateway.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.util.JwtUtil;

/** At the skate nobody is a GM on this site yet, so none of this may ask for a sign-in. */
@WebMvcTest(DraftSkateLinkController.class)
@Import(SecurityConfig.class)
@TestPropertySource(properties = "league.service.url=http://league")
class DraftSkateLinkControllerTest {
    private static final String PAGE = "/api/v1/auth/draft-skate";

    @Autowired MockMvc mvc;
    @MockitoBean RestTemplate restTemplate;
    @MockitoBean JwtUtil jwt;
    @MockitoBean LeagueScopeResolver scopes;
    @MockitoBean(name = "membershipService") MembershipService memberships;

    @Test
    void aGmNeedsNoSignInForAnyOfIt() throws Exception {
        when(restTemplate.exchange(anyString(), any(HttpMethod.class), any(), eq(String.class), any(Object[].class)))
                .thenReturn(ResponseEntity.ok("{}"));
        mvc.perform(get(PAGE + "/join").param("t", "abc")).andExpect(status().isOk());
        mvc.perform(post(PAGE + "/join").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isOk());
        mvc.perform(get(PAGE + "/sheet").param("t", "abc")).andExpect(status().isOk());
        mvc.perform(post(PAGE + "/sheet/finalize").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status().isOk());
        String ratings = "{\"token\":\"abc\",\"ratings\":{\"5\":7}}";
        mvc.perform(put(PAGE + "/sheet").contentType(MediaType.APPLICATION_JSON).content(ratings)).andExpect(status().isOk());
        verify(restTemplate).exchange(eq("http://league/draft-skate/sheet"), eq(HttpMethod.PUT),
                argThat(e -> ratings.equals(e.getBody())), eq(String.class), any(Object[].class));
        String skater = "{\"token\":\"abc\",\"skater\":{\"firstName\":\"Pat\"}}";
        mvc.perform(post(PAGE + "/sheet/skaters").contentType(MediaType.APPLICATION_JSON).content(skater)).andExpect(status().isOk());
        verify(restTemplate).exchange(eq("http://league/draft-skate/sheet/skaters"), eq(HttpMethod.POST),
                argThat(e -> skater.equals(e.getBody())), eq(String.class), any(Object[].class));
    }

    @Test
    void theReasonForARefusalReachesTheGm() throws Exception {
        when(restTemplate.exchange(anyString(), any(HttpMethod.class), any(), eq(String.class), any(Object[].class)))
                .thenThrow(HttpClientErrorException.create(HttpStatus.CONFLICT, "Conflict", null,
                        "{\"error\":\"Your ratings are finalized.\"}".getBytes(StandardCharsets.UTF_8), null));
        mvc.perform(put(PAGE + "/sheet").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Your ratings are finalized."));
    }
}
