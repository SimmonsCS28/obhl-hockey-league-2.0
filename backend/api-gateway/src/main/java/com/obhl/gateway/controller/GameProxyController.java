package com.obhl.gateway.controller;

import jakarta.servlet.http.HttpServletRequest;

import lombok.RequiredArgsConstructor;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.RestTemplate;

import java.util.Map;

@RestController
@RequestMapping("${api.v1.prefix}/games")
@RequiredArgsConstructor
public class GameProxyController {

    private static final java.util.regex.Pattern SCORE_WRITE =
            java.util.regex.Pattern.compile(
                    "/api/v1/games/([0-9]+)/(?:score|start|finalize|unfinalize|events(?:/[0-9]+)?|penalties/validate|awards)");
    private final RestTemplate restTemplate;
    private final com.obhl.gateway.service.MembershipService memberships;

    @org.springframework.web.bind.annotation.GetMapping("/{gameId}/scoring-access")
    public Map<String, Boolean> scoringAccess(
            @org.springframework.web.bind.annotation.PathVariable long gameId,
            java.security.Principal principal) {
        return Map.of(
                "canScore",
                principal != null && memberships.canScoreGame(principal.getName(), gameId));
    }

    @Value("${game.service.url:http://localhost:8002}")
    private String gameServiceUrl;

    @Value("${internal.service.key}")
    private String internalServiceKey;

    @Value("${api.v1.prefix}")
    private String apiV1Prefix;

    @org.springframework.web.bind.annotation.PostMapping(
            value = "/upload-slots",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @org.springframework.security.access.prepost.PreAuthorize("hasAnyRole('ADMIN','LEAGUE_ADMIN')")
    public ResponseEntity<String> parseSchedule(
            @org.springframework.web.bind.annotation.RequestParam("file")
                    org.springframework.web.multipart.MultipartFile file,
            @org.springframework.web.bind.annotation.RequestParam(required = false) Long seasonId) {
        var form = new org.springframework.util.LinkedMultiValueMap<String, Object>();
        form.add("file", file.getResource());
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        headers.set("X-Internal-Service-Key", internalServiceKey);
        return restTemplate.postForEntity(
                gameServiceUrl + "/api/v1/games/upload-slots",
                new HttpEntity<>(form, headers),
                String.class);
    }

    /** Proxy all /games requests to the Game Service */
    @RequestMapping(
            value = "/**",
            method = {
                RequestMethod.GET,
                RequestMethod.POST,
                RequestMethod.PUT,
                RequestMethod.PATCH,
                RequestMethod.DELETE
            })
    public ResponseEntity<?> proxyGameRequests(
            HttpServletRequest request,
            @RequestBody(required = false) String body,
            @RequestHeader HttpHeaders headers) {

        var auth =
                org.springframework.security.core.context.SecurityContextHolder.getContext()
                        .getAuthentication();
        if (!java.util.Set.of("GET", "HEAD", "OPTIONS").contains(request.getMethod())) {
            var authorities =
                    org.springframework.security.core.authority.AuthorityUtils.authorityListToSet(
                            auth.getAuthorities());
            boolean manager =
                    authorities.contains("ROLE_ADMIN") || authorities.contains("ROLE_LEAGUE_ADMIN");
            var scoring = SCORE_WRITE.matcher(request.getRequestURI());
            boolean allowed =
                    scoring.matches()
                            ? memberships.canScoreGame(
                                    auth.getName(), Long.parseLong(scoring.group(1)))
                            : manager;
            if (!allowed)
                return ResponseEntity.status(403)
                        .body(Map.of("error", "Permission required for this game"));
        }
        try {
            // Build the target URL
            String path = request.getRequestURI().replace(apiV1Prefix + "/games", "/api/v1/games");
            String queryString = request.getQueryString();
            String targetUrl =
                    gameServiceUrl + path + (queryString != null ? "?" + queryString : "");

            // Create HTTP entity with headers and body
            HttpHeaders proxyHeaders = new HttpHeaders();
            proxyHeaders.set("X-Internal-Service-Key", internalServiceKey);
            // Preserve the original Content-Type (important for multipart file uploads)
            if (headers.getContentType() != null) {
                proxyHeaders.setContentType(headers.getContentType());
            } else {
                proxyHeaders.setContentType(MediaType.APPLICATION_JSON);
            }

            // Forward Authorization header if present
            String authHeader = request.getHeader("Authorization");
            if (authHeader != null) {
                proxyHeaders.set("Authorization", authHeader);
            }

            HttpEntity<String> entity = new HttpEntity<>(body, proxyHeaders);

            // Forward the request
            ResponseEntity<String> response =
                    restTemplate.exchange(
                            targetUrl,
                            HttpMethod.valueOf(request.getMethod()),
                            entity,
                            String.class);

            return ResponseEntity.status(response.getStatusCode())
                    .headers(response.getHeaders())
                    .body(response.getBody());

        } catch (HttpClientErrorException | HttpServerErrorException e) {
            return ResponseEntity.status(e.getStatusCode()).body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(
                            Map.of(
                                    "error",
                                    "Failed to proxy request to Game Service",
                                    "message",
                                    e.getMessage()));
        }
    }
}
