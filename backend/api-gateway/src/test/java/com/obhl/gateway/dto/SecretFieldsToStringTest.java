package com.obhl.gateway.dto;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

import com.obhl.gateway.controller.PasswordResetController;
import com.obhl.gateway.model.User;

/**
 * Spring logs request and response objects with toString(), and so does any
 * log.info("... {}", request). Passwords, security answers, JWTs and reset
 * tokens must never appear in that output.
 */
class SecretFieldsToStringTest {

    private static final String SECRET = "s3cret-value-that-must-not-leak";

    @Test
    void loginRequestHidesPassword() {
        AuthDto.LoginRequest request = new AuthDto.LoginRequest("member@example.com", SECRET);
        assertThat(request.toString()).contains("member@example.com").doesNotContain(SECRET);
    }

    @Test
    void loginResponseHidesToken() {
        AuthDto.LoginResponse response = new AuthDto.LoginResponse();
        response.setToken(SECRET);
        assertThat(response.toString()).doesNotContain(SECRET);
    }

    @Test
    void passwordChangeAndProfileRequestsHideSecrets() {
        AuthDto.ChangePasswordRequest change = new AuthDto.ChangePasswordRequest();
        change.setOldPassword(SECRET);
        change.setNewPassword(SECRET);
        change.setSecurityAnswer(SECRET);
        assertThat(change.toString()).doesNotContain(SECRET);

        AuthDto.UpdateProfileRequest profile = new AuthDto.UpdateProfileRequest();
        profile.setCurrentPassword(SECRET);
        profile.setNewPassword(SECRET);
        profile.setSecurityAnswer(SECRET);
        assertThat(profile.toString()).doesNotContain(SECRET);
    }

    @Test
    void resetRequestsHideSecrets() {
        PasswordResetController.ResetPasswordRequest byAnswer = new PasswordResetController.ResetPasswordRequest();
        byAnswer.setAnswer(SECRET);
        byAnswer.setNewPassword(SECRET);
        assertThat(byAnswer.toString()).doesNotContain(SECRET);

        PasswordResetController.ResetPasswordWithTokenRequest byToken =
                new PasswordResetController.ResetPasswordWithTokenRequest();
        byToken.setToken(SECRET);
        byToken.setNewPassword(SECRET);
        assertThat(byToken.toString()).doesNotContain(SECRET);
    }

    @Test
    void userAdminRequestsHideSecrets() {
        CreateUserRequest create = new CreateUserRequest();
        create.setPassword(SECRET);
        create.setSecurityAnswer(SECRET);
        assertThat(create.toString()).doesNotContain(SECRET);

        StaffSignupRequest signup = new StaffSignupRequest();
        signup.setPassword(SECRET);
        signup.setSecurityAnswer(SECRET);
        assertThat(signup.toString()).doesNotContain(SECRET);

        UpdateUserRequest update = new UpdateUserRequest();
        update.setNewPassword(SECRET);
        assertThat(update.toString()).doesNotContain(SECRET);
    }

    @Test
    void userEntityHidesHashes() {
        User user = new User();
        user.setPasswordHash(SECRET);
        user.setSecurityAnswerHash(SECRET);
        user.setPasswordResetTokenHash(SECRET);
        assertThat(user.toString()).doesNotContain(SECRET);
    }
}
