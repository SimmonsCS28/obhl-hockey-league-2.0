package com.obhl.gateway.service;

import com.obhl.gateway.util.JwtUtil;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.annotation.Profile;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.stereotype.Component;

/** Carry the signed account ID into the store. A username can change during a request. */
@Component
@Profile("merch-demo")
public class MerchIdentity {
    public record Account(long id, String username) {}

    private final HttpServletRequest request;
    private final JwtUtil tokens;

    public MerchIdentity(HttpServletRequest request, JwtUtil tokens) {
        this.request = request;
        this.tokens = tokens;
    }

    public Account require(Authentication auth) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) throw new AccessDeniedException("Account unavailable.");
        try {
            return new Account(tokens.extractAccountId(header.substring(7)), auth.getName());
        } catch (JwtException | IllegalArgumentException invalid) {
            throw new AccessDeniedException("Account unavailable.");
        }
    }
}
