package com.obhl.gateway.controller;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import com.obhl.gateway.observability.Correlation;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.http.client.HttpComponentsClientHttpRequestFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriUtils;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Proxies /tournaments to league-service, mirroring {@link SeasonProxyController}.
 *
 * <p>Because this is a catch-all mapping there is no per-endpoint method to hang
 * {@code @PreAuthorize} on, so authorisation for these paths lives in SecurityConfig: GET is
 * permitAll, while the write verbs and the includeUnpublished list require ADMIN. Keep the two in
 * step. A new tournament sub-path gets whatever SecurityConfig says about /tournaments/**, plus
 * the published check below, and nothing else.
 *
 * <p>The published check is the one rule that can't live in SecurityConfig, because it depends
 * on data. league-service doesn't know who is calling, so it will serve an unpublished tournament
 * to anyone holding an old link. A non-admin may reach /tournaments/{x}/** only when x names a
 * PUBLISHED tournament, by id or slug, and names no unpublished one. Anything else, including a
 * tournament that never existed, gets the same 404, so the response doesn't reveal that an
 * unpublished tournament exists. This fails closed: a future public sub-path that isn't keyed by
 * a tournament (say /tournaments/venues) will 404 for the public until it is exempted here.
 */
@RestController
@RequestMapping("${api.v1.prefix}/tournaments")
public class TournamentProxyController {

    private static final String TOURNAMENTS_PATH = "/api/v1/tournaments";
    private static final String NOT_FOUND_BODY = "{\"error\":\"Tournament not found\"}";

    private final RestTemplate restTemplate;

    @Autowired(required = false)
    void instrument(Correlation correlation) {
        correlation.instrument(restTemplate);
    }

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Value("${league.service.url:http://localhost:8001}")
    private String leagueServiceUrl;

    @Value("${api.v1.prefix}")
    private String apiV1Prefix;

    public TournamentProxyController() {
        // Apache HttpComponents rather than the JDK default, which cannot do PATCH -- and PATCH is
        // how the tournament admin saves every edit.
        this.restTemplate = new RestTemplate(new HttpComponentsClientHttpRequestFactory());
    }

    @RequestMapping(value = "/**", method = { RequestMethod.GET, RequestMethod.POST, RequestMethod.PUT,
            RequestMethod.PATCH, RequestMethod.DELETE })
    public ResponseEntity<?> proxyTournamentRequests(
            HttpServletRequest request,
            @RequestBody(required = false) String body,
            @RequestHeader HttpHeaders headers) {

        try {
            String path = request.getRequestURI().replace(apiV1Prefix + "/tournaments", TOURNAMENTS_PATH);

            // Non-admins only ever get here with GET (or HEAD): SecurityConfig restricts every
            // write verb to ADMIN. Admins skip the check because the tournament admin pages load
            // unpublished tournaments by slug.
            if (!isAdmin()) {
                String key = tournamentKey(path);
                if (key != null && !isPubliclyVisible(key)) {
                    return ResponseEntity.status(HttpStatus.NOT_FOUND)
                            .contentType(MediaType.APPLICATION_JSON)
                            .body(NOT_FOUND_BODY);
                }
            }

            String queryString = request.getQueryString();
            String targetUrl = leagueServiceUrl + path + (queryString != null ? "?" + queryString : "");

            HttpHeaders proxyHeaders = new HttpHeaders();
            proxyHeaders.setContentType(MediaType.APPLICATION_JSON);
            if (headers.containsKey(HttpHeaders.AUTHORIZATION)) {
                proxyHeaders.set(HttpHeaders.AUTHORIZATION, headers.getFirst(HttpHeaders.AUTHORIZATION));
            }

            ResponseEntity<String> response = restTemplate.exchange(
                    targetUrl,
                    HttpMethod.valueOf(request.getMethod()),
                    new HttpEntity<>(body, proxyHeaders),
                    String.class);

            return ResponseEntity
                    .status(response.getStatusCode())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(response.getBody());

        } catch (HttpClientErrorException | HttpServerErrorException e) {
            // Pass the downstream body through rather than swallowing it -- the tournament service
            // returns {"error": "..."} messages the admin UI shows directly.
            return ResponseEntity
                    .status(e.getStatusCode())
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(e.getResponseBodyAsString());
        } catch (Exception e) {
            return ResponseEntity
                    .status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("error", "Failed to proxy request to League Service",
                            "message", e.getMessage()));
        }
    }

    private static boolean isAdmin() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }

    /**
     * The first path segment after /tournaments, i.e. the id or slug every tournament-scoped
     * endpoint is keyed by, or null for the bare list path. A segment that doesn't decode is
     * returned raw; it then matches nothing and gets a 404.
     */
    static String tournamentKey(String path) {
        if (!path.startsWith(TOURNAMENTS_PATH + "/")) return null;
        String rest = path.substring(TOURNAMENTS_PATH.length() + 1);
        int slash = rest.indexOf('/');
        String raw = slash < 0 ? rest : rest.substring(0, slash);
        if (raw.isEmpty()) return null;
        try {
            return UriUtils.decode(raw, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            return raw;
        }
    }

    /**
     * True when the key names a published tournament and no unpublished one. Both readings are
     * checked because league-service resolves {idOrSlug} as an id whenever it is all digits and as
     * a slug otherwise (TournamentService.resolveId), while /{slug} always looks up by slug.
     * Without both, a published tournament whose slug is "7" could expose unpublished tournament
     * 7's rules. Slugs are compared ignoring case so a case variant can't slip past.
     */
    private boolean isPubliclyVisible(String key) throws Exception {
        String all = restTemplate.getForObject(leagueServiceUrl + TOURNAMENTS_PATH + "?includeUnpublished=true",
                String.class);
        Long asId = parseId(key);
        boolean namesPublished = false;
        for (JsonNode t : objectMapper.readTree(all == null ? "[]" : all)) {
            JsonNode id = t.path("id");
            boolean named = (asId != null && id.canConvertToLong() && asId == id.asLong())
                    || key.equalsIgnoreCase(t.path("slug").asText(""));
            if (!named) continue;
            if (!t.path("isPublished").asBoolean(false)) return false;
            namesPublished = true;
        }
        return namesPublished;
    }

    /** The key as an id, using the same all-digits rule as TournamentService.resolveId. */
    private static Long parseId(String key) {
        if (key.isEmpty() || !key.chars().allMatch(Character::isDigit)) return null;
        try {
            return Long.valueOf(key);
        } catch (NumberFormatException e) {
            return null;
        }
    }
}
