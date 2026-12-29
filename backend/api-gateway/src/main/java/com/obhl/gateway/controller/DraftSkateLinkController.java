package com.obhl.gateway.controller;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestTemplate;

import lombok.RequiredArgsConstructor;

/**
 * A GM's side of the draft skate: open the link, type a name, rate the new players. No sign-in,
 * because nobody is a GM on this site until the draft is finalized, and the skate is before that.
 *
 * <p>Under {@code /api/v1/auth/**} for the reason DraftWatchController gives: it is public already,
 * so SecurityConfig stays as it is. league-service checks the token, and what a page can hold is
 * decided there: names, positions, jerseys and that GM's own ratings.
 */
@RestController
@RequestMapping("/api/v1/auth/draft-skate")
@RequiredArgsConstructor
public class DraftSkateLinkController {

    private final RestTemplate restTemplate;

    @Value("${league.service.url}")
    private String leagueServiceUrl;

    @GetMapping("/join")
    public ResponseEntity<String> league(@RequestParam("t") String token) {
        return send(HttpMethod.GET, "/join?t={t}", null, token);
    }

    @PostMapping("/join")
    public ResponseEntity<String> join(@RequestBody String body) {
        return send(HttpMethod.POST, "/join", body);
    }

    @GetMapping("/sheet")
    public ResponseEntity<String> sheet(@RequestParam("t") String token) {
        return send(HttpMethod.GET, "/sheet?t={t}", null, token);
    }

    @PutMapping("/sheet")
    public ResponseEntity<String> rate(@RequestBody String body) {
        return send(HttpMethod.PUT, "/sheet", body);
    }

    /** Somebody at the skate who isn't on the sheet. league-service checks the token and what was typed. */
    @PostMapping("/sheet/skaters")
    public ResponseEntity<String> addSkater(@RequestBody String body) {
        return send(HttpMethod.POST, "/sheet/skaters", body);
    }

    @PostMapping("/sheet/finalize")
    public ResponseEntity<String> finalizeSheet(@RequestBody String body) {
        return send(HttpMethod.POST, "/sheet/finalize", body);
    }

    private ResponseEntity<String> send(HttpMethod method, String path, String body, Object... uriVariables) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        return LeagueProxyController.send(restTemplate, leagueServiceUrl + "/draft-skate" + path, method,
                new HttpEntity<>(body, headers), uriVariables);
    }
}
