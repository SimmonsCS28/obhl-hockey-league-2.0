package com.obhl.gateway.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.Base64;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * The links in a reminder. One lets whoever holds it answer for one skater in one game, and one turns
 * that skater's reminders off, both without signing in. The code in them is worked out from the site's
 * signing key, so nothing is stored, and sending the same reminder again gives the same links.
 */
@Component
public class AttendanceLinks {
    private final String site;
    private final SecretKeySpec key;

    public AttendanceLinks(
            @Value("${app.frontend.url}") String site, @Value("${jwt.secret}") String secret) {
        this.site = site;
        this.key = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }

    public String answer(long gameId, long playerId) {
        return site + "/attendance?game=" + gameId + "&player=" + playerId + "&code=" + code(answering(gameId, playerId));
    }

    /** The page where someone turns their reminders off, or on again. */
    public String reminders(long playerId) {
        return site + "/attendance/reminders" + reminderQuery(playerId);
    }

    /** Where a mail program posts to turn them off by itself. */
    public String unsubscribe(long playerId) {
        return site + "/api/v1/auth/attendance/reminders" + reminderQuery(playerId);
    }

    /** The Game day list on a GM's dashboard. It names the season, as they may play in another league too. */
    public String gameDay(long seasonId) {
        return site + "/dashboard?season=" + seasonId + "#game-day";
    }

    public boolean valid(long gameId, long playerId, String code) {
        return same(code(answering(gameId, playerId)), code);
    }

    public boolean validForReminders(long playerId, String code) {
        return same(code(reminding(playerId)), code);
    }

    /**
     * False on someone's own computer. A copy of the league's data there has real addresses in it,
     * and these emails go out without anyone pressing a button.
     */
    boolean reachable() {
        return !site.matches("https?://(localhost|127\\.|\\[::1]).*");
    }

    private String reminderQuery(long playerId) {
        return "?player=" + playerId + "&code=" + code(reminding(playerId));
    }

    // The words in front keep the two kinds of link apart, and both apart from sign-in tokens, which
    // the same key signs.
    private static String answering(long gameId, long playerId) {
        return "attendance answer:" + gameId + ":" + playerId;
    }

    private static String reminding(long playerId) {
        return "attendance reminders:" + playerId;
    }

    private static boolean same(String right, String code) {
        return code != null
                && MessageDigest.isEqual(
                        right.getBytes(StandardCharsets.UTF_8), code.getBytes(StandardCharsets.UTF_8));
    }

    private String code(String what) {
        try {
            Mac mac = Mac.getInstance(key.getAlgorithm());
            mac.init(key);
            return Base64.getUrlEncoder()
                    .withoutPadding()
                    .encodeToString(mac.doFinal(what.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
