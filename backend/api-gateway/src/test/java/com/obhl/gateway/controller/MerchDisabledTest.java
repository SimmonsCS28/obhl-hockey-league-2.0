package com.obhl.gateway.controller;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.util.JwtUtil;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(MerchController.class)
@Import(SecurityConfig.class)
class MerchDisabledTest {
    @Autowired MockMvc mvc;
    @MockitoBean JwtUtil jwt;
    @MockitoBean(name="membershipService") MembershipService memberships;
    @MockitoBean LeagueScopeResolver scopes;

    @Test void defaultProfileHasNoStoreEvenForAdmin() throws Exception {
        mvc.perform(get("/api/v1/merch/catalog").with(user("owner").roles("ADMIN")))
                .andExpect(status().isNotFound());
    }
}
