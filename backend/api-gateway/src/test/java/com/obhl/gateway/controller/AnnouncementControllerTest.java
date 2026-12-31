package com.obhl.gateway.controller;

import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.service.AnnouncementService;
import com.obhl.gateway.util.JwtUtil;

@WebMvcTest(AnnouncementController.class)
@Import(SecurityConfig.class)
class AnnouncementControllerTest {
    @Autowired MockMvc mvc;
    @MockitoBean AnnouncementService announcements;
    @MockitoBean JwtUtil jwt;
    @MockitoBean com.obhl.gateway.service.MembershipService memberships;
    @MockitoBean com.obhl.gateway.service.LeagueScopeResolver leagueScopes;

    @Test void visitorsOnlyEverGetWhatIsUpNow() throws Exception {
        mvc.perform(get("/api/v1/announcements")).andExpect(status().isOk());
        mvc.perform(get("/api/v1/announcements").param("activeOnly", "false")).andExpect(status().isOk());
        verify(announcements, times(2)).getAnnouncements(true, null);
        mvc.perform(get("/api/v1/announcements").param("activeOnly", "true").param("leagueDefinitionId", "3")).andExpect(status().isOk());
        verify(announcements).getAnnouncements(true, 3L);
        verifyNoMoreInteractions(announcements);
    }

    @Test void membersAndCommissionersDoToo() throws Exception {
        for (String role : new String[] { "USER", "GM", "COMMISSIONER" })
            mvc.perform(get("/api/v1/announcements").param("activeOnly", "false").with(user("someone").roles(role))).andExpect(status().isOk());
        verify(announcements, times(3)).getAnnouncements(true, null);
        verifyNoMoreInteractions(announcements);
    }

    @Test void siteAdminsSeeEverythingWhenTheyAsk() throws Exception {
        mvc.perform(get("/api/v1/announcements").param("activeOnly", "false").with(user("admin").roles("ADMIN"))).andExpect(status().isOk());
        verify(announcements).getAnnouncements(false, null);
    }
}
