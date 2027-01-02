package com.obhl.gateway.config;

import java.util.Arrays;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.util.matcher.AndRequestMatcher;
import org.springframework.security.web.util.matcher.AntPathRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

@Configuration
@EnableWebSecurity
@EnableMethodSecurity(prePostEnabled = true)
public class SecurityConfig {

    /** Any /tournaments request carrying includeUnpublished, in any form. */
    private static final RequestMatcher UNPUBLISHED_TOURNAMENT_LIST = new AndRequestMatcher(
            new OrRequestMatcher(
                    AntPathRequestMatcher.antMatcher("/api/v1/tournaments"),
                    AntPathRequestMatcher.antMatcher("/api/v1/tournaments/**")),
            request -> request.getParameter("includeUnpublished") != null);

    @Autowired
    private JwtAuthenticationFilter jwtAuthenticationFilter;

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .csrf(csrf -> csrf.disable()) // Disable CSRF for stateless JWT
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        // Public endpoints
                        .requestMatchers("/api/v1/auth/**").permitAll()
                        .requestMatchers("/api/v1/users/signup").permitAll()
                        .requestMatchers("/api/v1/health").permitAll()
                        .requestMatchers("/").permitAll()
                        .requestMatchers("/error").permitAll()
                        .requestMatchers("/swagger-ui/**", "/v3/api-docs/**").permitAll()
                        // Public read-only endpoints
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/session-catalog").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/seasons", "/api/v1/seasons/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/games", "/api/v1/games/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/teams", "/api/v1/teams/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/players", "/api/v1/players/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/stats/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/users/*/name").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/announcements", "/api/v1/announcements/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/rules").permitAll()
                        // Highlights are public to read — this covers both the JSON endpoints
                        // and /highlights/media/** (the video and poster files themselves,
                        // served by MediaResourceConfig's resource handler). Writes stay
                        // ADMIN-only via @PreAuthorize on HighlightController.
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/highlights", "/api/v1/highlights/**").permitAll()
                        // Player profile photos (MediaResourceConfig). Under /media rather than
                        // /players/media because PlayerProxyController's /** mapping would swallow
                        // the latter before the resource handler ever saw it. Uploads and deletes
                        // are on /user/player-profile/** (authenticated) and ADMIN-only endpoints.
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/media/**").permitAll()
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/chicken-licks/standings").permitAll()
                        // Every public-site visitor needs the holiday theme schedule. The PUT is
                        // ADMIN-only via @PreAuthorize on HolidayThemeController.
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/holiday-theme").permitAll()
                        // The draft is ADMIN-only for EVERY verb including GET, and must be stated
                        // BEFORE the public tournament GET below — matchers are evaluated in order,
                        // so the permitAll would otherwise swallow it and publish the entrant list,
                        // which carries names, emails and phone numbers.
                        .requestMatchers("/api/v1/tournaments/*/draft", "/api/v1/tournaments/*/draft/**").hasRole("ADMIN")
                        // Listing UNPUBLISHED tournaments is the admin view, so it also has to come
                        // BEFORE the public GET below. The rule applies whenever the parameter is present,
                        // whatever its value: league-service binds it with Spring's boolean conversion,
                        // so "1", "yes" and "on" all mean true, and checking only for "=true" would
                        // leave those open.
                        .requestMatchers(UNPUBLISHED_TOURNAMENT_LIST).hasRole("ADMIN")
                        // The tournament microsite is public, so all other tournament reads are open.
                        // An unpublished tournament still 404s for non-admins, but that check depends on
                        // data, so it lives in TournamentProxyController rather than here.
                        .requestMatchers(org.springframework.http.HttpMethod.GET, "/api/v1/tournaments", "/api/v1/tournaments/**").permitAll()
                        // Tournament writes are ADMIN-only, and must be stated HERE rather than with
                        // @PreAuthorize on a controller: /tournaments is served by a catch-all proxy
                        // (TournamentProxyController) with no per-endpoint method to annotate, and
                        // league-service has no spring-security of its own. Without these four lines
                        // the rule below would let ANY logged-in user reconfigure a tournament.
                        // Both patterns: create is POST to the bare /tournaments path, and relying on
                        // "/**" to also match a path with no trailing segment is not worth the doubt
                        // when getting it wrong silently downgrades create to any-logged-in-user.
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/tournaments", "/api/v1/tournaments/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/tournaments/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/tournaments/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/tournaments/**").hasRole("ADMIN")
                        // The league draft. Which commissioner may do what depends on the league, so the
                        // rule is on each endpoint in LeagueProxyController.
                        .requestMatchers("/api/league/**").authenticated()
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/teams").hasAnyRole("ADMIN","LEAGUE_ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/teams/*").hasAnyRole("ADMIN","LEAGUE_ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.POST, "/api/v1/seasons", "/api/v1/seasons/**", "/api/v1/teams", "/api/v1/teams/**", "/api/v1/players", "/api/v1/players/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.PUT, "/api/v1/seasons/**", "/api/v1/players/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/seasons/**", "/api/v1/players/**").hasRole("ADMIN")
                        .requestMatchers(org.springframework.http.HttpMethod.DELETE, "/api/v1/seasons/**", "/api/v1/teams/**", "/api/v1/players/**").hasRole("ADMIN")
                        // A goalie coordinator rates goalies here too. stats-service holds them to goalies, in their own league.
                        .requestMatchers(org.springframework.http.HttpMethod.PATCH, "/api/v1/gm/players/*/skill").hasAnyRole("ADMIN", "GM", "GOALIE_COORDINATOR")
                        .requestMatchers("/api/v1/gm/**").hasAnyRole("ADMIN", "GM")
                        .anyRequest().authenticated())
                // Distinguish authentication from authorization failures so the client can react
                // correctly. A missing/expired/invalid token fails the .authenticated() check at
                // this HTTP layer (before method security runs) and lands here → 401, which the
                // frontend treats as an expired session. An authenticated caller who merely lacks
                // a required role fails a controller @PreAuthorize instead, yielding the default
                // AccessDeniedHandler's 403 — which the frontend surfaces WITHOUT logging out.
                // Without this, Spring's default collapses both into 403 and every authz hiccup
                // looks like a session timeout.
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            response.setStatus(jakarta.servlet.http.HttpServletResponse.SC_UNAUTHORIZED);
                            response.setContentType("application/json");
                            response.getWriter().write("{\"error\":\"Not authenticated or session expired\"}");
                        }))
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(Arrays.asList("*")); // Allow all origins
        configuration.setAllowedMethods(Arrays.asList("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(Arrays.asList("*"));
        configuration.setAllowCredentials(false); // Cannot use credentials with wildcard origins

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
