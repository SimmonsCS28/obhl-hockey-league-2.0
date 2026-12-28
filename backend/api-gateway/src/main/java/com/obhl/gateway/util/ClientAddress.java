package com.obhl.gateway.util;

import jakarta.servlet.http.HttpServletRequest;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Collections;

/** The network address a visitor came from, as far as it can be believed. */
public final class ClientAddress {
    private static final int LONGEST = 45; // an IPv6 address written out in full

    private ClientAddress() {}

    /**
     * Nginx runs on the server itself and adds the address it saw to the END of X-Forwarded-For.
     * Everything before that is whatever the visitor sent, so only the last entry counts. The
     * gateway's own port is published too: someone who goes straight to it arrives from their own
     * public address, and then the header is ignored altogether.
     *
     * @return null when the address can't be told, such as on a local copy without Nginx
     */
    public static String of(HttpServletRequest request) {
        String direct = request.getRemoteAddr();
        if (!isPrivate(direct)) return direct;
        String forwarded = "";
        for (String header : Collections.list(request.getHeaders("X-Forwarded-For"))) forwarded = header;
        String last = forwarded.substring(forwarded.lastIndexOf(',') + 1).trim();
        if (last.isEmpty()) return null;
        return last.length() > LONGEST ? last.substring(0, LONGEST) : last;
    }

    private static boolean isPrivate(String address) {
        try {
            InetAddress parsed = InetAddress.getByName(address);
            return parsed.isLoopbackAddress() || parsed.isSiteLocalAddress();
        } catch (UnknownHostException e) {
            return false;
        }
    }
}
