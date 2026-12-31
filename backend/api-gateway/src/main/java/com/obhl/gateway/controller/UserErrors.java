package com.obhl.gateway.controller;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

import com.obhl.gateway.service.PersonService;

/**
 * Says why a save was refused. The Edit User window saves through both of these controllers, and
 * Spring's default error body leaves the reason out, so all it could show was "Bad Request".
 */
@RestControllerAdvice(assignableTypes = {UserController.class, MembershipController.class, PersonController.class})
public class UserErrors {
    private static final Logger log = LoggerFactory.getLogger(UserErrors.class);

    /** Never the database's own words: they name tables and other people's emails. */
    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Map<String, String>> notStored(DataAccessException ex) {
        log.warn("A change to accounts was refused by the database", ex);
        return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", PersonService.reason(ex)));
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, String>> refused(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(Map.of("error", ex.getReason() == null ? "Request failed." : ex.getReason()));
    }
}
