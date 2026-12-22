package com.obhl.gateway.controller;

import com.obhl.gateway.service.MerchIdentity;
import com.obhl.gateway.service.MerchService;
import com.obhl.gateway.service.MerchService.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@Profile("merch-demo")
@RequestMapping("/api/v1/merch")
@PreAuthorize("isAuthenticated()")
public class MerchController {
    private final MerchService store;
    private final MerchIdentity identity;

    public MerchController(MerchService store, MerchIdentity identity) {
        this.store = store;
        this.identity = identity;
    }

    @GetMapping("/catalog")
    public List<Product> catalog(Authentication auth) {
        return store.catalog(identity.require(auth));
    }

    @GetMapping("/orders")
    public List<Order> history(Authentication auth) {
        return store.history(identity.require(auth));
    }

    @PostMapping("/orders")
    public Order checkout(Authentication auth, @RequestBody Checkout request) {
        return store.checkout(identity.require(auth), request);
    }

    @PostMapping("/orders/{id}/cancel")
    public Order cancel(Authentication auth, @PathVariable UUID id) {
        return store.cancel(identity.require(auth), id);
    }

    @GetMapping("/queue")
    @PreAuthorize("hasRole('ADMIN')")
    public List<Order> queue(Authentication auth) {
        return store.queue(identity.require(auth));
    }

    @PostMapping("/queue/{id}/{action}")
    @PreAuthorize("hasRole('ADMIN')")
    public Order advance(Authentication auth, @PathVariable UUID id, @PathVariable Action action) {
        return store.advance(identity.require(auth), id, action);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("error", ex.getReason()));
    }
}
