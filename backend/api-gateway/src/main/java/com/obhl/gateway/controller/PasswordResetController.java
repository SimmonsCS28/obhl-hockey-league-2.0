package com.obhl.gateway.controller;

import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.obhl.gateway.service.GuessLimiter;
import com.obhl.gateway.service.TooManyTries;
import com.obhl.gateway.service.UserManagementService;

import jakarta.servlet.http.HttpServletRequest;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.ToString;

@RestController
@RequestMapping("${api.v1.prefix}/auth")
@RequiredArgsConstructor
public class PasswordResetController {

    private final UserManagementService userManagementService;
    private final GuessLimiter guesses;

    @GetMapping("/security-question")
    public ResponseEntity<Map<String, String>> getSecurityQuestion(@RequestParam String username) {
        try {
            String question = userManagementService.getSecurityQuestion(username);
            return ResponseEntity.ok(Map.of("question", question));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }

    @PostMapping("/reset-password")
    public ResponseEntity<Map<String, String>> resetPassword(@RequestBody ResetPasswordRequest request, HttpServletRequest http) {
        try {
            guesses.securityAnswer(request.getUsername(), http, () -> userManagementService.verifyAndResetPassword(
                    request.getUsername(),
                    request.getAnswer(),
                    request.getNewPassword()));
            return ResponseEntity.ok(Map.of("message", "Password reset successfully."));
        } catch (TooManyTries e) {
            return e.response();
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<Map<String, String>> forgotPassword(@RequestBody ForgotPasswordRequest request, HttpServletRequest http) {
        try {
            guesses.sendLink(request.getEmail(), http);
        } catch (TooManyTries e) {
            return e.response();
        }
        userManagementService.requestPasswordResetEmail(request.getEmail());
        // Always return success so this endpoint can't be used to enumerate emails
        return ResponseEntity.ok(Map.of("message", "If an account with that email exists, a reset link has been sent."));
    }

    @PostMapping("/reset-password-with-token")
    public ResponseEntity<Map<String, String>> resetPasswordWithToken(@RequestBody ResetPasswordWithTokenRequest request, HttpServletRequest http) {
        try {
            guesses.emailedLink(request.getEmail(), http, () -> userManagementService.resetPasswordWithToken(
                    request.getEmail(),
                    request.getToken(),
                    request.getNewPassword()));
            return ResponseEntity.ok(Map.of("message", "Password reset successfully."));
        } catch (TooManyTries e) {
            return e.response();
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("message", e.getMessage()));
        }
    }

    @Data
    public static class ResetPasswordRequest {
        private String username;
        @ToString.Exclude
        private String answer;
        @ToString.Exclude
        private String newPassword;
    }

    @Data
    public static class ForgotPasswordRequest {
        private String email;
    }

    @Data
    public static class ResetPasswordWithTokenRequest {
        private String email;
        @ToString.Exclude
        private String token;
        @ToString.Exclude
        private String newPassword;
    }
}
