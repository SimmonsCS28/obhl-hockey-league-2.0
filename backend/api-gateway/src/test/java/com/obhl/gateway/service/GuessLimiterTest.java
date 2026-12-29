package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.UserRepository;

import jakarta.servlet.http.HttpServletRequest;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

class GuessLimiterTest {
    private static final String RINK = "203.0.113.9", ELSEWHERE = "198.51.100.1";

    private final UserRepository users = mock(UserRepository.class);
    private final GuessLimiter guesses = new GuessLimiter(users);
    private Instant now = Instant.parse("2026-12-28T18:00:00Z");

    @BeforeEach
    void casey() {
        User casey = new User();
        casey.setId(7L);
        when(users.findAllByUsernameIgnoreCaseOrEmailIgnoreCase(anyString(), anyString()))
                .thenAnswer(
                        call ->
                                List.of("casey", "casey@league.test").contains(call.<String>getArgument(0).toLowerCase())
                                        ? List.of(casey)
                                        : List.of());
        guesses.clock =
                new Clock() {
                    public Instant instant() {
                        return now;
                    }

                    public ZoneOffset getZone() {
                        return ZoneOffset.UTC;
                    }

                    public Clock withZone(java.time.ZoneId zone) {
                        return this;
                    }
                };
    }

    @Test
    void tenWrongPasswordsFromOnePlaceMeansAWait() {
        assertEquals(10, wrongUntilRefused("casey", RINK));
        assertRefused(() -> right("casey", RINK), "Too many tries. Wait 15 minutes, then try again.");
    }

    @Test
    void theWaitEnds() {
        wrongUntilRefused("casey", RINK);
        now = now.plus(Duration.ofMinutes(14)).plusSeconds(30);
        assertRefused(() -> right("casey", RINK), "Too many tries. Wait a minute, then try again.");
        now = now.plusSeconds(30);
        right("casey", RINK);
    }

    @Test
    void tryingDuringTheWaitDoesNotMakeItLonger() {
        wrongUntilRefused("casey", RINK);
        now = now.plus(Duration.ofMinutes(10));
        for (int i = 0; i < 100; i++) assertThrows(TooManyTries.class, () -> wrong("casey", RINK));
        now = now.plus(Duration.ofMinutes(5));
        right("casey", RINK);
        right("somebody else", RINK);
    }

    @Test
    void theRightPasswordStartsTheCountOver() {
        for (int i = 0; i < 9; i++) wrong("casey", RINK);
        right("casey", RINK);
        assertEquals(10, wrongUntilRefused("casey", RINK));
    }

    @Test
    void usernameEmailAndLetterCaseAreOneAccount() {
        for (int i = 0; i < 5; i++) {
            wrong("casey", RINK);
            wrong(" Casey@League.TEST ", RINK);
        }
        assertThrows(TooManyTries.class, () -> right("CASEY", RINK));
    }

    @Test
    void anAccountThatDoesNotExistIsTreatedTheSame() {
        assertEquals(10, wrongUntilRefused("nobody", RINK));
        assertRefused(() -> wrong("NOBODY", RINK), "Too many tries. Wait 15 minutes, then try again.");
        assertEquals(10, wrongUntilRefused(null, ELSEWHERE));
    }

    @Test
    void aStrangersGuessesDoNotStopTheMemberOrAnyoneElse() {
        wrongUntilRefused("casey", ELSEWHERE);
        right("casey", RINK);
        right("somebody else", ELSEWHERE);
    }

    @Test
    void guessingFromManyPlacesStillStops() {
        for (int i = 0; i < 30; i++) wrong("casey", "198.51.100." + i);
        assertThrows(TooManyTries.class, () -> right("casey", RINK));
        now = now.plus(Duration.ofMinutes(15));
        right("casey", RINK);
    }

    @Test
    void onePlaceCannotWorkThroughEveryAccount() {
        for (int i = 0; i < 60; i++) wrong("member " + i, RINK);
        assertThrows(TooManyTries.class, () -> wrong("member 60", RINK));
        wrong("member 60", ELSEWHERE);
    }

    @Test
    void aBusyRinkCanSignIn() {
        for (int i = 0; i < 200; i++) right("member " + i, RINK);
        for (int i = 0; i < 40; i++) {
            wrong("member " + i, RINK);
            right("member " + i, RINK);
        }
    }

    @Test
    void withoutAnAddressOnlyTheAccountIsLimited() {
        for (int i = 0; i < 100; i++) wrong("member " + i, null);
        assertEquals(10, wrongUntilRefused("casey", null));
    }

    @Test
    void manyAtOnceCannotSlipPast() throws Exception {
        var tried = new AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(20)) {
            for (int i = 0; i < 200; i++)
                pool.submit(
                        () ->
                                guesses.signIn(
                                        "casey",
                                        from(RINK),
                                        () -> {
                                            tried.incrementAndGet();
                                            throw new RuntimeException("wrong");
                                        }));
        }
        assertEquals(10, tried.get());
    }

    @Test
    void fiveWrongAnswersFromAnywhereMeansAWaitButTheLinkStillWorks() {
        for (int i = 0; i < 5; i++) {
            String address = "198.51.100." + i;
            assertThrows(IllegalStateException.class, () -> guesses.securityAnswer("casey", from(address), this::fail));
        }
        assertRefused(
                () -> guesses.securityAnswer("casey", from(RINK), () -> {}),
                "Too many tries. Wait 30 minutes, then try again.");
        guesses.sendLink("casey@league.test", from(RINK));
        guesses.emailedLink("casey@league.test", from(RINK), () -> {});
        right("casey", RINK);
    }

    @Test
    void aNewPasswordLetsThemSignInRightAway() {
        wrongUntilRefused("casey", RINK);
        guesses.emailedLink("casey@league.test", from(RINK), () -> {});
        right("casey", RINK);
        wrongUntilRefused("casey", RINK);
        guesses.securityAnswer("casey", from(RINK), () -> {});
        right("casey", RINK);
    }

    @Test
    void aFailedRecoveryDoesNotLiftTheWait() {
        wrongUntilRefused("casey", RINK);
        assertThrows(IllegalStateException.class, () -> guesses.emailedLink("casey", from(RINK), this::fail));
        assertThrows(TooManyTries.class, () -> right("casey", RINK));
    }

    @Test
    void threeResetEmailsThenAWaitWhetherOrNotTheAccountExists() {
        for (String email : List.of("casey@league.test", "nobody@league.test")) {
            for (int i = 0; i < 3; i++) guesses.sendLink(email, from(RINK));
            assertRefused(
                    () -> guesses.sendLink(email, from(ELSEWHERE)), "Too many tries. Wait 15 minutes, then try again.");
        }
        for (int i = 0; i < 14; i++) guesses.sendLink("member " + i, from(RINK));
        assertThrows(TooManyTries.class, () -> guesses.sendLink("member 14", from(RINK)));
    }

    private int wrongUntilRefused(String name, String address) {
        for (int i = 0; ; i++) {
            try {
                wrongOnce(name, address);
            } catch (TooManyTries e) {
                return i;
            } catch (IllegalStateException e) {
                assertTrue(i < 1000, "never refused");
            }
        }
    }

    private void wrong(String name, String address) {
        try {
            wrongOnce(name, address);
        } catch (IllegalStateException expected) {
            return;
        }
        throw new AssertionError("the wrong password worked");
    }

    private void wrongOnce(String name, String address) {
        guesses.signIn(
                name,
                from(address),
                () -> {
                    fail();
                    return null;
                });
    }

    private void right(String name, String address) {
        assertEquals("in", guesses.signIn(name, from(address), () -> "in"));
    }

    private void fail() {
        throw new IllegalStateException("wrong");
    }

    private static void assertRefused(org.junit.jupiter.api.function.Executable attempt, String message) {
        assertEquals(message, assertThrows(TooManyTries.class, attempt).getMessage());
    }

    private static HttpServletRequest from(String address) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(address == null ? "172.18.0.1" : address);
        return request;
    }
}
