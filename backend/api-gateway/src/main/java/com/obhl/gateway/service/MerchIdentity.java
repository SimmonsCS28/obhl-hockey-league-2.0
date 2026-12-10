package com.obhl.gateway.service;

import com.obhl.gateway.util.JwtUtil;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/** Reject old tokens if a renamed member's username was reassigned, including at the pickup counter. */
@Component
@Profile("merch-demo")
public class MerchIdentity {
    private final HttpServletRequest request;
    private final JwtUtil tokens;
    private final JdbcTemplate db;

    public MerchIdentity(HttpServletRequest request, JwtUtil tokens, JdbcTemplate db) {
        this.request = request;
        this.tokens = tokens;
        this.db = db;
    }

    public boolean matches(Authentication auth) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) return false;
        try {
            long id = tokens.extractAccountId(header.substring(7));
            return Boolean.TRUE.equals(db.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND username=? AND is_active)",
                    Boolean.class, id, auth.getName()));
        } catch (JwtException | IllegalArgumentException invalid) {
            return false;
        }
    }
}
