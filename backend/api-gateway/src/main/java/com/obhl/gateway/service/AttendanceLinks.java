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
 * The link in a reminder. It lets whoever holds it answer for one skater in one game, without
 * signing in. The code in it is worked out from the site's signing key, so nothing is stored, and
 * sending the same reminder again gives the same link.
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
        return site + "/attendance?game=" + gameId + "&player=" + playerId + "&code=" + code(gameId, playerId);
    }

    public String gameDay() {
        return site + "/gm/team";
    }

    public boolean valid(long gameId, long playerId, String code) {
        return code != null
                && MessageDigest.isEqual(
                        code(gameId, playerId).getBytes(StandardCharsets.UTF_8),
                        code.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * False on someone's own computer. A copy of the league's data there has real addresses in it,
     * and these emails go out without anyone pressing a button.
     */
    boolean reachable() {
        return !site.matches("https?://(localhost|127\\.|\\[::1]).*");
    }

    /** The words in front keep this apart from sign-in tokens, which the same key signs. */
    private String code(long gameId, long playerId) {
        try {
            Mac mac = Mac.getInstance(key.getAlgorithm());
            mac.init(key);
            String what = "attendance answer:" + gameId + ":" + playerId;
            return Base64.getUrlEncoder()
                    .withoutPadding()
                    .encodeToString(mac.doFinal(what.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
