package com.obhl.gateway.controller;

import com.obhl.gateway.service.AttendanceService.NotSaved;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

import java.util.HashMap;
import java.util.Map;

/** The same refusals whether someone answers signed in or from an emailed link. */
@RestControllerAdvice(assignableTypes = {AttendanceController.class, AttendanceLinkController.class})
public class AttendanceErrors {
    /** The page shows what stands, so a tap that did not count never looks saved. */
    @ExceptionHandler(NotSaved.class)
    public ResponseEntity<Map<String, Object>> notSaved(NotSaved ex) {
        Map<String, Object> body = new HashMap<>();
        body.put("error", ex.getMessage());
        body.put("reply", ex.saved());
        body.put("gameNight", ex.gameNight());
        body.put("open", ex.open());
        body.put("suspension", ex.suspension());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(body);
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Map<String, Object>> error(ResponseStatusException ex) {
        return ResponseEntity.status(ex.getStatusCode())
                .body(Map.of("error", ex.getReason() == null ? "Request failed." : ex.getReason()));
    }
}
