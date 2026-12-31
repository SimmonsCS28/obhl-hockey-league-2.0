package com.obhl.gateway.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;
import lombok.ToString;

@Data
public class CreateUserRequest {

    @NotBlank(message = "Username is required")
    private String username;

    @NotBlank(message = "Email is required")
    @Email(message = "Invalid email format")
    private String email;

    private String firstName;

    private String lastName;

    @Deprecated
    private String role; // DEPRECATED: Use roles set instead

    private String leagueCode;

    private java.util.Set<String> roles;

    @NotBlank(message = "Password is required")
    @ToString.Exclude
    private String password;

    /** An admin gave them a first password, and wants them to choose their own when they sign in. */
    private Boolean mustChangePassword;

    private Long teamId; // Optional, for GM role

    private String securityQuestion;

    @ToString.Exclude
    private String securityAnswer;
}
