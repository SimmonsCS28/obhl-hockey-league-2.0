package com.obhl.gateway.service;

import com.obhl.gateway.model.User;
import com.obhl.gateway.repository.UserRepository;
import com.obhl.gateway.util.ClientAddress;

import jakarta.servlet.http.HttpServletRequest;

import lombok.RequiredArgsConstructor;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Slows down guessing at sign-in and password recovery. Each count runs for a set time from the first
 * try and then starts over, so nobody stays shut out for long. Kept in memory because there is one
 * gateway; a restart clears it.
 *
 * <p>The limit on an account from anywhere is the one that has to hold by itself, since a guesser can
 * use many addresses. It is higher than the limit from one address so that a stranger's guesses don't
 * easily get in the way of the member. The limit on an address is higher again, because a whole team
 * may be signing in from the rink's Wi-Fi.
 */
@Service
@RequiredArgsConstructor
public class GuessLimiter {
    private static final Logger log = LoggerFactory.getLogger(GuessLimiter.class);
    private static final Duration SHORT = Duration.ofMinutes(15), LONG = Duration.ofMinutes(30);
    private static final int LONGEST_NAME = 255; // no account has a longer username or email
    private static final int MOST_COUNTS = 50_000;

    private final UserRepository users;
    Clock clock = Clock.systemUTC();

    private record Limit(String key, int tries, Duration time) {}

    private record Count(int tries, Instant ends) {}

    /** Drops the oldest counts first, so a flood of made-up names can't fill the memory. */
    private final Map<String, Count> counts =
            new LinkedHashMap<>() {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Count> eldest) {
                    return size() > MOST_COUNTS;
                }
            };

    public <T> T signIn(String name, HttpServletRequest request, Supplier<T> attempt) {
        String account = account(name), address = ClientAddress.of(request);
        List<Limit> mine = signInLimits(account, address);
        return guess(mine, everyone("sign-in", address, 60, SHORT), attempt);
    }

    /** Answers are easy to guess, so this is strict. The emailed link still works meanwhile. */
    public void securityAnswer(String name, HttpServletRequest request, Runnable attempt) {
        String account = account(name), address = ClientAddress.of(request);
        recover(account, address, new Limit("answer " + account, 5, LONG), attempt);
    }

    public void emailedLink(String name, HttpServletRequest request, Runnable attempt) {
        String account = account(name), address = ClientAddress.of(request);
        recover(account, address, new Limit("link " + account + " from " + address, 10, LONG), attempt);
    }

    /** Every request counts, because every one can send an email. */
    public void sendLink(String name, HttpServletRequest request) {
        List<Limit> limits = new ArrayList<>(everyone("email", ClientAddress.of(request), 20, LONG));
        limits.add(new Limit("email " + account(name), 3, SHORT));
        take(limits);
    }

    private void recover(String account, String address, Limit mine, Runnable attempt) {
        guess(
                List.of(mine),
                everyone("recovery", address, 20, LONG),
                () -> {
                    attempt.run();
                    return null;
                });
        // They have a new password now, so earlier wrong ones shouldn't keep them out.
        forget(signInLimits(account, address));
    }

    private static List<Limit> signInLimits(String account, String address) {
        return List.of(
                new Limit("sign-in " + account + " from " + address, 10, SHORT),
                new Limit("sign-in " + account, 30, SHORT));
    }

    /** Without a known address there is nothing to tell visitors apart by, so there is no limit. */
    private static List<Limit> everyone(String what, String address, int tries, Duration time) {
        return address == null ? List.of() : List.of(new Limit(what + " from " + address, tries, time));
    }

    /** The try is counted before it runs, so that many at once can't slip past. */
    private <T> T guess(List<Limit> mine, List<Limit> everyone, Supplier<T> attempt) {
        List<Limit> limits = new ArrayList<>(mine);
        limits.addAll(everyone);
        take(limits);
        T result = attempt.get();
        forget(mine);
        giveBack(everyone);
        return result;
    }

    private synchronized void take(List<Limit> limits) {
        Instant now = clock.instant();
        Duration wait = Duration.ZERO;
        for (Limit limit : limits) {
            Count count = current(limit, now);
            if (count.tries() < limit.tries()) continue;
            Duration left = Duration.between(now, count.ends());
            if (left.compareTo(wait) > 0) wait = left;
        }
        if (!wait.isZero()) {
            log.warn("Refused a sign-in or recovery request: too many tries");
            throw new TooManyTries(wait);
        }
        for (Limit limit : limits) {
            Count count = current(limit, now);
            counts.put(limit.key(), new Count(count.tries() + 1, count.ends()));
        }
    }

    private Count current(Limit limit, Instant now) {
        Count count = counts.get(limit.key());
        return count != null && count.ends().isAfter(now) ? count : new Count(0, now.plus(limit.time()));
    }

    private synchronized void forget(List<Limit> limits) {
        limits.forEach(limit -> counts.remove(limit.key()));
    }

    private synchronized void giveBack(List<Limit> limits) {
        for (Limit limit : limits)
            counts.computeIfPresent(
                    limit.key(), (key, count) -> new Count(Math.max(0, count.tries() - 1), count.ends()));
    }

    /** The same account whether they type the username or the email, in any letter case. */
    private String account(String name) {
        String typed = name == null ? "" : name.trim();
        return users.findAllByUsernameIgnoreCaseOrEmailIgnoreCase(typed, typed).stream()
                .map(User::getId)
                .min(Long::compare)
                .map(id -> "account " + id)
                .orElseGet(() -> "name " + typed.substring(0, Math.min(typed.length(), LONGEST_NAME)).toUpperCase(Locale.ROOT));
    }
}
