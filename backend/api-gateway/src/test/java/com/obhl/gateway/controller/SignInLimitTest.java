package com.obhl.gateway.controller;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.obhl.gateway.config.SecurityConfig;
import com.obhl.gateway.dto.AuthDto;
import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.UserRepository;
import com.obhl.gateway.service.AuthService;
import com.obhl.gateway.service.GuessLimiter;
import com.obhl.gateway.service.LeagueScopeResolver;
import com.obhl.gateway.service.MembershipService;
import com.obhl.gateway.service.SharedPassword;
import com.obhl.gateway.service.UserManagementService;
import com.obhl.gateway.util.JwtUtil;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.List;

/** The counts live in the limiter, so each test needs a fresh one. */
@WebMvcTest({AuthController.class, PasswordResetController.class})
@Import({SecurityConfig.class, GuessLimiter.class})
@TestPropertySource(properties = "jwt.secret=only-for-this-test-0123456789abcdef")
@DirtiesContext(classMode = DirtiesContext.ClassMode.BEFORE_EACH_TEST_METHOD)
class SignInLimitTest {
    private static final String WAIT = "Too many tries. Wait 15 minutes, then try again.";

    @Autowired MockMvc mvc;
    @MockitoBean AuthService auth;
    @MockitoBean UserManagementService accounts;
    @MockitoBean UserRepository users;
    @MockitoBean JwtUtil jwt;
    @MockitoBean LeagueScopeResolver scopes;

    @MockitoBean(name = "membershipService")
    MembershipService memberships;

    @BeforeEach
    void onlyCaseyExists() {
        User casey = new User();
        casey.setId(7L);
        when(users.findAllByUsernameIgnoreCaseOrEmailIgnoreCase("casey", "casey")).thenReturn(List.of(casey));
        when(auth.login(any())).thenThrow(new RuntimeException("Invalid credentials"));
    }

    @Test
    void wrongPasswordsStopReachingTheCheckAndTheAnswerGivesNothingAway() throws Exception {
        String[] replies = new String[2];
        for (int who = 0; who < 2; who++) {
            String name = who == 0 ? "casey" : "nobody";
            for (int i = 0; i < 10; i++)
                signIn(name, "203.0.113.9")
                        .andExpect(status().isUnauthorized())
                        .andExpect(jsonPath("$.error").value("Username or password is incorrect"));
            replies[who] =
                    signIn(name, "203.0.113.9")
                            .andExpect(status().isTooManyRequests())
                            .andExpect(header().exists("Retry-After"))
                            .andExpect(jsonPath("$.error").value(WAIT))
                            .andReturn()
                            .getResponse()
                            .getContentAsString();
        }
        assertEquals(replies[0], replies[1]);
        verify(auth, times(20)).login(any());
    }

    @Test
    void aMadeUpForwardedAddressDoesNotGetAroundIt() throws Exception {
        for (int i = 0; i < 10; i++)
            signIn("casey", "198.51.100." + i + ", 203.0.113.9").andExpect(status().isUnauthorized());
        signIn("casey", "198.51.100.77, 203.0.113.9").andExpect(status().isTooManyRequests());
    }

    @Test
    void theRightPasswordStillSignsIn() throws Exception {
        doReturn(new AuthDto.LoginResponse()).when(auth).login(any());
        for (int i = 0; i < 100; i++) signIn("casey", "203.0.113.9").andExpect(status().isOk());
    }

    @Test
    void theOldSharedPasswordPointsEverybodyToForgotPassword() throws Exception {
        doReturn(new AuthDto.LoginResponse()).when(auth).login(any());
        for (String name : List.of("casey", "nobody"))
            send("/login", "{\"usernameOrEmail\":\"" + name + "\",\"password\":\"Welcome1!\"}", "203.0.113.9")
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.error").value(SharedPassword.CANNOT_SIGN_IN));
        verify(auth, never()).login(any());
    }

    @Test
    void securityAnswersAreLimited() throws Exception {
        doThrow(new RuntimeException("Incorrect security answer."))
                .when(accounts)
                .verifyAndResetPassword(any(), any(), any());
        String body = "{\"username\":\"casey\",\"answer\":\"guess\",\"newPassword\":\"new\"}";
        for (int i = 0; i < 5; i++)
            send("/reset-password", body, "198.51.100." + i)
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value("Incorrect security answer."));
        send("/reset-password", body, "203.0.113.9").andExpect(status().isTooManyRequests());
        verify(accounts, times(5)).verifyAndResetPassword(any(), any(), any());
    }

    @Test
    void emailedLinksAreLimited() throws Exception {
        doThrow(new RuntimeException("Invalid or expired reset link."))
                .when(accounts)
                .resetPasswordWithToken(any(), any(), any());
        String body = "{\"email\":\"casey\",\"token\":\"guess\",\"newPassword\":\"new\"}";
        for (int i = 0; i < 10; i++)
            send("/reset-password-with-token", body, "203.0.113.9").andExpect(status().isBadRequest());
        send("/reset-password-with-token", body, "203.0.113.9").andExpect(status().isTooManyRequests());
    }

    @Test
    void onlyAFewResetEmailsGoOut() throws Exception {
        for (int i = 0; i < 3; i++)
            send("/forgot-password", "{\"email\":\"casey\"}", "203.0.113.9").andExpect(status().isOk());
        send("/forgot-password", "{\"email\":\"casey\"}", "203.0.113.9")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error").value(WAIT));
        verify(accounts, times(3)).requestPasswordResetEmail("casey");
    }

    private ResultActions signIn(String name, String forwarded) throws Exception {
        return send("/login", "{\"usernameOrEmail\":\"" + name + "\",\"password\":\"guess\"}", forwarded);
    }

    private ResultActions send(String path, String body, String forwarded) throws Exception {
        return mvc.perform(
                post("/api/v1/auth" + path)
                        .with(
                                request -> {
                                    request.setRemoteAddr("172.18.0.1");
                                    return request;
                                })
                        .header("X-Forwarded-For", forwarded)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body));
    }
}
