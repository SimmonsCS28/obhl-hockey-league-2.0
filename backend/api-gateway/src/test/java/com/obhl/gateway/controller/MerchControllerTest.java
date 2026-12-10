package com.obhl.gateway.controller;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.*;
import com.obhl.gateway.util.JwtUtil;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(MerchController.class)
@Import(SecurityConfig.class)
@ActiveProfiles("merch-demo")
class MerchControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean MerchService store;
    @MockitoBean JwtUtil jwt;
    @MockitoBean(name="merchIdentity") MerchIdentity identity;
    @MockitoBean(name="membershipService") MembershipService memberships;
    @MockitoBean LeagueScopeResolver scopes;
    private final String root = "/api/v1/merch";

    @Test void anonymousAndMismatchedSubjectsAreDenied() throws Exception {
        mvc.perform(get(root + "/orders")).andExpect(status().isUnauthorized());
        mvc.perform(get(root + "/orders").with(user("renamed"))).andExpect(status().isForbidden());
        mvc.perform(get(root + "/queue").with(user("renamed").roles("ADMIN"))).andExpect(status().isForbidden());
        verifyNoInteractions(store);
    }

    @Test void orderOwnerComesFromLoginAndQueueRequiresGlobalAdmin() throws Exception {
        when(identity.matches(any())).thenReturn(true);
        mvc.perform(get(root + "/orders?userId=99").with(user("sam"))).andExpect(status().isOk());
        verify(store).history("sam");
        var path = root + "/queue/" + UUID.randomUUID() + "/READY";
        mvc.perform(get(root + "/queue").with(user("sam"))).andExpect(status().isForbidden());
        mvc.perform(post(path).with(user("sam").roles("LEAGUE_ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(post(path).with(user("kit").roles("ADMIN"))).andExpect(status().isOk());
        verify(store).advance(any(), eq(MerchService.Action.READY));
    }
}
