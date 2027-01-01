package com.obhl.gateway.service;

import org.springframework.web.util.HtmlUtils;

import java.util.List;
import java.util.Map;

/**
 * One email, whichever service sends it. unsubscribe is where a mail program posts when someone taps
 * its own Unsubscribe button, or null for mail nobody can turn off.
 */
record Mail(
        String from,
        String to,
        String subject,
        String html,
        String replyTo,
        String unsubscribe,
        List<Attachment> attachments) {

    record Attachment(String filename, byte[] content) {}

    /** UNSURE is when no answer came back, so it may or may not have gone out. */
    enum Outcome { SENT, NOT_SENT, UNSURE }

    boolean hasReplyTo() {
        return replyTo != null && !replyTo.isBlank();
    }

    Map<String, String> headers() {
        return unsubscribe == null
                ? Map.of()
                : Map.of(
                        "List-Unsubscribe", "<" + unsubscribe + ">",
                        "List-Unsubscribe-Post", "List-Unsubscribe=One-Click");
    }

    /** The same words without the layout. Resend makes this by itself, and SES does not. */
    String text() {
        String text =
                html.replaceAll("\\s+", " ")
                        .replaceAll("(?i)<a [^>]*href=\"([^\"]*)\"[^>]*>(.*?)</a>", "$2: $1")
                        .replaceAll("(?i)<br ?/?>|</(p|div|tr|li|h[1-6])>", "\n")
                        .replaceAll("<[^>]+>", " ");
        return HtmlUtils.htmlUnescape(text)
                .replaceAll("[ \\u00a0]+", " ")
                .replaceAll(" ?\\n ?", "\n")
                .replaceAll("\\n{3,}", "\n\n")
                .strip();
    }
}
