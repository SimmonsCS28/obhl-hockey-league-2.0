package com.obhl.league.service;

import org.springframework.http.HttpStatus;

/** A draft request turned down for a reason the commissioner should read, word for word. */
public class DraftRefusedException extends RuntimeException {
    private final HttpStatus status;

    public DraftRefusedException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
