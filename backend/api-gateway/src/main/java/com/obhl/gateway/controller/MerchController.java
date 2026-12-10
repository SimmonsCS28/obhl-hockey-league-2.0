package com.obhl.gateway.controller;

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
@PreAuthorize("isAuthenticated() and @merchIdentity.matches(authentication)")
public class MerchController {
    private final MerchService store;

    public MerchController(MerchService store) {
        this.store = store;
    }

    @GetMapping("/catalog")
    public List<Product> catalog() {
        return MerchService.CATALOG;
    }

    @GetMapping("/orders")
    public List<Order> history(Authentication auth) {
        return store.history(auth.getName());
    }

    @PostMapping("/orders")
    public Order checkout(Authentication auth, @RequestBody Checkout request) {
        return store.checkout(auth.getName(), request);
    }

    @PostMapping("/orders/{id}/cancel")
    public Order cancel(Authentication auth, @PathVariable UUID id) {
        return store.cancel(auth.getName(), id);
    }

    @GetMapping("/queue")
    @PreAuthorize("hasRole('ADMIN') and @merchIdentity.matches(authentication)")
    public List<Order> queue() {
        return store.queue();
    }

    @PostMapping("/queue/{id}/{action}")
    @PreAuthorize("hasRole('ADMIN') and @merchIdentity.matches(authentication)")
    public Order advance(@PathVariable UUID id, @PathVariable Action action) {
        return store.advance(id, action);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode()).body(Map.of("error", ex.getReason()));
    }
}
