package com.obhl.gateway.service;

import java.time.Duration;
import java.util.Map;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Someone has to wait before trying again. Says nothing about whether the account exists. */
public class TooManyTries extends RuntimeException {
    private final Duration wait;

    TooManyTries(Duration wait) {
        super(message(wait));
        this.wait = wait;
    }

    public ResponseEntity<Map<String, String>> response() {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .header(HttpHeaders.RETRY_AFTER, String.valueOf(Math.max(1, wait.toSeconds())))
                .body(Map.of("error", getMessage()));
    }

    private static String message(Duration wait) {
        long minutes = wait.plusSeconds(59).toMinutes();
        return "Too many tries. Wait " + (minutes <= 1 ? "a minute" : minutes + " minutes") + ", then try again.";
    }
}
