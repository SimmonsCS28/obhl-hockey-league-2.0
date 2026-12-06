package com.obhl.gateway.controller;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.client.RestTemplate;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.util.JwtUtil;

/**
 * Covers who may see unpublished tournaments through the gateway: the includeUnpublished list is
 * admin-only in every form, and a non-admin asking for an unpublished tournament by id or slug
 * gets the same 404 as for one that never existed.
 *
 * <p>league-service is played by a MockRestServiceServer bound to the controller's own
 * RestTemplate, so an unexpected downstream call fails the test.
 */
@WebMvcTest(TournamentProxyController.class)
@Import(SecurityConfig.class)
@TestPropertySource(properties = "league.service.url=http://league.test")
class TournamentProxyControllerTest {

    private static final String LEAGUE = "http://league.test/api/v1/tournaments";
    private static final String ALL_TOURNAMENTS = LEAGUE + "?includeUnpublished=true";

    /** Tournament 1 is live, tournament 2 has been unpublished. */
    private static final String CATALOG = """
            [{"id":1,"slug":"spring-classic-2026","isPublished":true},
             {"id":2,"slug":"the-c-league-classic-2026","isPublished":false}]""";

    @Autowired MockMvc mvc;
    @Autowired TournamentProxyController controller;
    @MockitoBean JwtUtil jwt;
    @MockitoBean com.obhl.gateway.service.MembershipService memberships;
    @MockitoBean com.obhl.gateway.service.LeagueScopeResolver leagueScopes;

    private MockRestServiceServer league;

    @BeforeEach
    void bindLeagueService() {
        RestTemplate restTemplate = (RestTemplate) ReflectionTestUtils.getField(controller, "restTemplate");
        league = MockRestServiceServer.bindTo(restTemplate).build();
    }

    // ---- includeUnpublished is the admin's list -------------------------------------------

    // Query strings go in the URI rather than .param(): the proxy forwards getQueryString(), which
    // MockMvc only fills in from the URI.

    @ParameterizedTest
    @ValueSource(strings = { "true", "1", "yes", "on", "TRUE", "false", "" })
    void anonymousCannotAskForUnpublished(String value) throws Exception {
        mvc.perform(get("/api/v1/tournaments?includeUnpublished=" + value))
                .andExpect(status().isUnauthorized());
        league.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = { "true", "1", "yes", "on" })
    void membersCannotAskForUnpublished(String value) throws Exception {
        mvc.perform(get("/api/v1/tournaments?includeUnpublished=" + value).with(user("member").roles("USER")))
                .andExpect(status().isForbidden());
        league.verify();
    }

    @Test
    void parameterIsGuardedOnSubPathsToo() throws Exception {
        mvc.perform(get("/api/v1/tournaments/spring-classic-2026?includeUnpublished=true"))
                .andExpect(status().isUnauthorized());
        league.verify();
    }

    @Test
    void adminGetsTheFullList() throws Exception {
        league.expect(requestTo(ALL_TOURNAMENTS)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(CATALOG, MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments?includeUnpublished=true").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(content().json(CATALOG));
        league.verify();
    }

    @Test
    void publicListStillWorks() throws Exception {
        String published = "[{\"id\":1,\"slug\":\"spring-classic-2026\",\"isPublished\":true}]";
        league.expect(requestTo(LEAGUE)).andRespond(withSuccess(published, MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments")).andExpect(status().isOk()).andExpect(content().json(published));
        league.verify();
    }

    // ---- unpublished tournaments 404 for non-admins -----------------------------------------

    @Test
    void anonymousGets404ForUnpublishedSlug() throws Exception {
        expectCatalogLookup();
        mvc.perform(get("/api/v1/tournaments/the-c-league-classic-2026"))
                .andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\":\"Tournament not found\"}"));
        league.verify();
    }

    @Test
    void membersGet404ForUnpublishedSlug() throws Exception {
        expectCatalogLookup();
        mvc.perform(get("/api/v1/tournaments/the-c-league-classic-2026").with(user("member").roles("USER")))
                .andExpect(status().isNotFound());
        league.verify();
    }

    /**
     * The slug column is only case-sensitively unique, so "Classic" and "classic" can both exist.
     * A key that matches a published slug but also an unpublished one, ignoring case, is refused.
     */
    @Test
    void keyThatAlsoNamesAnUnpublishedSlugIs404() throws Exception {
        league.expect(requestTo(ALL_TOURNAMENTS)).andRespond(withSuccess("""
                [{"id":1,"slug":"Classic-2026","isPublished":true},
                 {"id":2,"slug":"classic-2026","isPublished":false}]""", MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments/classic-2026")).andExpect(status().isNotFound());
        league.verify();
    }

    @Test
    void unpublishedRulesAre404BySlugAndById() throws Exception {
        expectCatalogLookup();
        mvc.perform(get("/api/v1/tournaments/the-c-league-classic-2026/rules")).andExpect(status().isNotFound());
        league.verify();

        league.reset();
        expectCatalogLookup();
        mvc.perform(get("/api/v1/tournaments/2/rules")).andExpect(status().isNotFound());
        league.verify();
    }

    @Test
    void unknownTournamentIsTheSame404() throws Exception {
        expectCatalogLookup();
        mvc.perform(get("/api/v1/tournaments/no-such-classic")).andExpect(status().isNotFound())
                .andExpect(content().json("{\"error\":\"Tournament not found\"}"));
        league.verify();
    }

    /** A published slug of "2" must not open the rules of unpublished tournament 2. */
    @Test
    void numericSlugCannotReachAnUnpublishedId() throws Exception {
        league.expect(requestTo(ALL_TOURNAMENTS)).andRespond(withSuccess("""
                [{"id":2,"slug":"hidden-classic","isPublished":false},
                 {"id":9,"slug":"2","isPublished":true}]""", MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments/2/rules")).andExpect(status().isNotFound());
        league.verify();
    }

    @Test
    void adminStillGetsUnpublishedSlug() throws Exception {
        String body = "{\"id\":2,\"slug\":\"the-c-league-classic-2026\",\"isPublished\":false}";
        league.expect(requestTo(LEAGUE + "/the-c-league-classic-2026"))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments/the-c-league-classic-2026").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(content().json(body));
        league.verify();
    }

    // ---- published tournaments are unchanged -------------------------------------------------

    @Test
    void publishedSlugIsPublic() throws Exception {
        String body = "{\"id\":1,\"slug\":\"spring-classic-2026\",\"isPublished\":true}";
        expectCatalogLookup();
        league.expect(requestTo(LEAGUE + "/spring-classic-2026"))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments/spring-classic-2026"))
                .andExpect(status().isOk())
                .andExpect(content().json(body));
        league.verify();
    }

    @Test
    void publishedRulesArePublicById() throws Exception {
        expectCatalogLookup();
        league.expect(requestTo(LEAGUE + "/1/rules")).andRespond(withSuccess("[]", MediaType.APPLICATION_JSON));

        mvc.perform(get("/api/v1/tournaments/1/rules")).andExpect(status().isOk()).andExpect(content().json("[]"));
        league.verify();
    }

    // ---- writes stay admin-only ---------------------------------------------------------------

    @Test
    void writesStayAdminOnly() throws Exception {
        mvc.perform(publish()).andExpect(status().isUnauthorized());
        mvc.perform(publish().with(user("member").roles("USER"))).andExpect(status().isForbidden());
        league.verify();
    }

    private static MockHttpServletRequestBuilder publish() {
        return patch("/api/v1/tournaments/2").contentType(MediaType.APPLICATION_JSON).content("{\"isPublished\":true}");
    }

    private void expectCatalogLookup() {
        league.expect(requestTo(ALL_TOURNAMENTS)).andExpect(method(HttpMethod.GET))
                .andRespond(withSuccess(CATALOG, MediaType.APPLICATION_JSON));
    }
}
