package com.obhl.gateway.payments;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Stripe v1 signing envelope for sandbox events and the offline fixture. Always verify the exact bytes before parsing. */
final class StripeSignature {
    private final byte[] key;
    private final Clock clock;

    StripeSignature(String secret, Clock clock) {
        this(secret,clock,false);
    }

    StripeSignature(String secret, Clock clock, boolean stripe) {
        if (!secret.matches(stripe ? "whsec_[A-Za-z0-9]{16,}" : "[0-9a-f]{64}")) {
            throw new IllegalArgumentException("Supply the signing secret for the selected test provider");
        }
        this.key = secret.getBytes(UTF_8);
        this.clock = clock;
    }

    private byte[] mac(long timestamp, byte[] body) {
        try {
            Mac signer = Mac.getInstance("HmacSHA256");
            signer.init(new SecretKeySpec(key,"HmacSHA256"));
            signer.update((timestamp + ".").getBytes(UTF_8));
            return signer.doFinal(body);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }

    String sign(byte[] body) {
        long time = clock.instant().getEpochSecond();
        return "t=" + time + ",v1=" + HexFormat.of().formatHex(mac(time,body));
    }

    boolean valid(String header, byte[] body) {
        if (header == null) return false;
        String[] parts = header.split(",");
        long timestamp = -1;
        try {
            for (String part : parts) {
                if (!part.startsWith("t=")) continue;
                if (timestamp != -1 || !part.matches("t=[0-9]{1,12}")) return false;
                timestamp = Long.parseLong(part.substring(2));
            }
            if (timestamp < 0 || Math.abs(clock.instant().getEpochSecond() - timestamp) > 300) return false;
            byte[] expected = mac(timestamp,body);
            for (String part : parts) {
                if (part.matches("v1=[a-fA-F0-9]{64}") &&
                        MessageDigest.isEqual(expected, HexFormat.of().parseHex(part.substring(3)))) return true;
            }
        } catch (IllegalArgumentException ignored) {
            return false;
        }
        return false;
    }
}
