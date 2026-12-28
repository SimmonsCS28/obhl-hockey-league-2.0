package com.obhl.gateway.controller;

import java.security.Principal;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.multipart.MultipartFile;

import com.obhl.gateway.service.DraftAccessService;

import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;

/**
 * The league draft tool. Every endpoint here names who may use it, because SecurityConfig only
 * asks for a login on /api/league/** and league-service checks nothing itself.
 * LeagueProxyControllerTest fails if one is added without a rule.
 */
@RestController
@RequestMapping("/api/league")
@RequiredArgsConstructor
public class LeagueProxyController {
    private static final Logger log = LoggerFactory.getLogger(LeagueProxyController.class);

    private final RestTemplate restTemplate;
    private final DraftAccessService draftAccess;
    private final HttpServletRequest request;

    @Value("${league.service.url}")
    private String leagueServiceUrl;

    // ===== Setup =====

    /** Empty for anyone who is not a commissioner. That is the answer, not a refusal. */
    @GetMapping("/draft/leagues")
    @PreAuthorize("isAuthenticated()")
    public List<DraftAccessService.League> leagues(Principal principal) {
        return draftAccess.leagues(principal.getName());
    }

    @GetMapping("/draft/status")
    @PreAuthorize("@draftAccess.league(authentication.name, #leagueId)")
    public ResponseEntity<String> status(@RequestParam Long leagueId) {
        return forward(HttpMethod.GET, "/draft/status?leagueId={id}", null, leagueId);
    }

    @PostMapping("/draft/seasons")
    @PreAuthorize("@draftAccess.seasonBody(authentication.name, #season)")
    public ResponseEntity<String> createSeason(@RequestBody String season) {
        return forward(HttpMethod.POST, "/draft/seasons", season);
    }

    @GetMapping("/draft/last-gms")
    @PreAuthorize("@draftAccess.league(authentication.name, #leagueId)")
    public ResponseEntity<String> lastGms(@RequestParam Long leagueId) {
        return forward(HttpMethod.GET, "/draft/last-gms?leagueId={id}", null, leagueId);
    }

    @GetMapping("/draft/past-teams")
    @PreAuthorize("@draftAccess.league(authentication.name, #leagueId)")
    public ResponseEntity<String> pastTeams(@RequestParam Long leagueId, @RequestParam Long seasonId) {
        return forward(HttpMethod.GET, "/draft/past-teams?leagueId={id}&seasonId={season}", null, leagueId, seasonId);
    }

    @GetMapping("/draft/people")
    @PreAuthorize("@draftAccess.league(authentication.name, #leagueId)")
    public ResponseEntity<String> people(@RequestParam Long leagueId, @RequestParam String q) {
        return forward(HttpMethod.GET, "/draft/people?leagueId={id}&q={q}", null, leagueId, q);
    }

    /** Reads a registration file. It comes back with ratings and emails, so it needs a league. */
    @PostMapping("/import/registration")
    @PreAuthorize("@draftAccess.league(authentication.name, #leagueId)")
    public ResponseEntity<String> importRegistration(
            @RequestParam Long leagueId, @RequestParam("file") MultipartFile file) {
        LinkedMultiValueMap<String, Object> form = new LinkedMultiValueMap<>();
        form.add("file", file.getResource());
        return forward(HttpMethod.POST, "/import/registration?leagueId={id}", form, leagueId);
    }

    // ===== The draft itself =====

    @PostMapping("/draft/save")
    @PreAuthorize("@draftAccess.draftBody(authentication.name, #draft)")
    public ResponseEntity<String> create(@RequestBody String draft) {
        return forward(HttpMethod.POST, "/draft/save", draft);
    }

    @PutMapping("/draft/save/{id}")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> update(@PathVariable Long id, @RequestBody String draft) {
        return forward(HttpMethod.PUT, "/draft/save/" + id, draft);
    }

    @DeleteMapping("/draft/save/{id}")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> discard(@PathVariable Long id) {
        return forward(HttpMethod.DELETE, "/draft/save/" + id, null);
    }

    @GetMapping("/draft/{id}")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> byId(@PathVariable Long id) {
        return forward(HttpMethod.GET, "/draft/" + id, null);
    }

    @PostMapping("/draft/{id}/finalize")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> finalizeDraft(@PathVariable Long id) {
        return forward(HttpMethod.POST, "/draft/" + id + "/finalize", null);
    }

    // ===== Read-only share link for the draft board =====
    //
    // Minting and revoking a link belong to whoever runs the draft. Only the viewer-facing read is
    // public, and it lives in DraftWatchController under the /api/v1/auth/** prefix instead.

    @PostMapping("/draft/{id}/share")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> createShareLink(@PathVariable Long id) {
        return forward(HttpMethod.POST, "/draft/" + id + "/share", null);
    }

    @GetMapping("/draft/{id}/share")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> shareStatus(@PathVariable Long id) {
        return forward(HttpMethod.GET, "/draft/" + id + "/share", null);
    }

    @DeleteMapping("/draft/{id}/share")
    @PreAuthorize("@draftAccess.draft(authentication.name, #id)")
    public ResponseEntity<String> revokeShareLink(@PathVariable Long id) {
        return forward(HttpMethod.DELETE, "/draft/" + id + "/share", null);
    }

    /** Sends the request on and hands back whatever came of it, a refusal's status and words included. */
    private ResponseEntity<String> forward(HttpMethod method, String path, Object body, Object... uriVariables) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(body instanceof LinkedMultiValueMap
                ? MediaType.MULTIPART_FORM_DATA
                : MediaType.APPLICATION_JSON);
        // Finalize creates the teams by calling back here as this same person.
        String authorization = request.getHeader(HttpHeaders.AUTHORIZATION);
        if (authorization != null) {
            headers.set(HttpHeaders.AUTHORIZATION, authorization);
        }
        try {
            ResponseEntity<String> response = restTemplate.exchange(
                    leagueServiceUrl + path, method, new HttpEntity<>(body, headers), String.class, uriVariables);
            return json(response.getStatusCode().value(), response.getBody());
        } catch (HttpStatusCodeException e) {
            return json(e.getStatusCode().value(), e.getResponseBodyAsString(java.nio.charset.StandardCharsets.UTF_8));
        } catch (RestClientException e) {
            log.error("league-service did not answer {} {}", method, path, e);
            return json(502, "{\"error\":\"The draft service did not answer. Try again in a minute.\"}");
        }
    }

    private static ResponseEntity<String> json(int status, String body) {
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(body);
    }
}
