package com.obhl.gateway.dto;

import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.ToString;

public class AuthDto {

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LoginRequest {
        private String usernameOrEmail; // Can be username or email
        @ToString.Exclude
        private String password;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class LoginResponse {
        @ToString.Exclude
        private String token;
        private String tokenType = "Bearer";
        private UserInfo user;
        private Boolean mustChangePassword;
        private Boolean hasSecurityQuestion;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UserInfo {
        private Long id;
        private String username;
        private String email;
        private String firstName;
        private String lastName;
        @Deprecated
        private String role;
        private List<String> roles;
        private Long teamId;
        private java.time.Instant lastLogin;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ChangePasswordRequest {
        @ToString.Exclude
        private String oldPassword;
        @ToString.Exclude
        private String newPassword;
        // Optional — only sent on first login when no security question is set yet
        private String securityQuestion;
        @ToString.Exclude
        private String securityAnswer;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ProfileResponse {
        private String username;
        private String email;
        private String securityQuestion;
        // The user's current self-service volunteer roles (subset of GOALIE/REF/SCOREKEEPER)
        private List<String> staffRoles;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpdateProfileRequest {
        // Required to authorize any change
        @ToString.Exclude
        private String currentPassword;

        // All optional — only provided fields are updated
        private String username;
        private String email;
        @ToString.Exclude
        private String newPassword;
        private String securityQuestion;
        @ToString.Exclude
        private String securityAnswer;
        // Desired self-service volunteer roles (subset of GOALIE/REF/SCOREKEEPER).
        // When non-null, the user's staff roles are reconciled to exactly this set.
        private List<String> staffRoles;
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class UpdateProfileResponse {
        private String message;
        private UserInfo user;
        // Present only if the username changed, since existing JWTs key off username
        @ToString.Exclude
        private String token;
    }
}
