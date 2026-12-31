package com.obhl.gateway.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.service.PersonService;

import lombok.RequiredArgsConstructor;

/** Two records with one name: the site admin says whether they are one person. */
@RestController
@RequestMapping("/api/v1/people")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
public class PersonController {

    private final PersonService people;

    public record Join(Long keep, Long join) {}

    public record NotSame(Long one, Long other) {}

    public record Address(String email) {}

    @GetMapping("/possibly-same")
    public List<PersonService.Pair> possiblySame() {
        return people.possiblySame();
    }

    @PostMapping("/join")
    public ResponseEntity<Void> join(@RequestBody Join request, Authentication auth) {
        people.join(required(request.keep()), required(request.join()), auth.getName());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/not-same")
    public ResponseEntity<Void> notSame(@RequestBody NotSame request, Authentication auth) {
        people.notSame(required(request.one()), required(request.other()), auth.getName());
        return ResponseEntity.noContent().build();
    }

    /** This address belongs to somebody the site already knows. */
    @PostMapping("/{personId}/emails")
    public ResponseEntity<Void> alsoUses(@PathVariable Long personId, @RequestBody Address request) {
        if (request.email() == null || request.email().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "An email address is needed");
        }
        people.alsoUses(personId, request.email().trim());
        return ResponseEntity.noContent().build();
    }

    private static long required(Long id) {
        if (id == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose two people");
        }
        return id;
    }
}
