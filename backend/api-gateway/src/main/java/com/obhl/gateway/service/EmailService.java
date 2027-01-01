package com.obhl.gateway.service;

import com.obhl.gateway.service.Mail.Outcome;

import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.HtmlUtils;

/**
 * Sends the league's emails, through Resend (https://resend.com) or Amazon SES. Resend is used until
 * app_settings holds mail_provider = 'ses'. See docs/email.md.
 */
@Service
public class EmailService {

    private static final Logger logger = LoggerFactory.getLogger(EmailService.class);

    private final RestTemplate restTemplate;
    private final SesMail ses;
    private final JdbcTemplate db;

    /** For mail nobody is waiting on. The shared one never gives up on a slow answer. */
    private final RestTemplate hurried;

    /** Point this somewhere else to see what would be sent without sending it. */
    @Value("${resend.api.url:https://api.resend.com/emails}")
    private String resendApiUrl;

    @Value("${resend.api.key:}")
    private String resendApiKey;

    @Value("${resend.from.email:OBHL <onboarding@resend.dev>}")
    private String fromEmail;

    /**
     * Catch-all Reply-To for messages with no specific person behind them (a password reset has no
     * coordinator). Unset by default, which preserves today's behaviour exactly; set
     * RESEND_REPLY_EMAIL to give those messages a monitored address instead of noreply@.
     */
    @Value("${resend.reply.email:}")
    private String defaultReplyTo;

    public EmailService(RestTemplate restTemplate, SesMail ses, JdbcTemplate db) {
        this.restTemplate = restTemplate;
        this.ses = ses;
        this.db = db;
        SimpleClientHttpRequestFactory limits = new SimpleClientHttpRequestFactory();
        limits.setConnectTimeout(5_000);
        limits.setReadTimeout(15_000);
        this.hurried = new RestTemplate(limits);
    }

    public void sendPasswordResetEmail(String toEmail, String resetLink) {
        String subject = "Reset your OBHL password";
        String html = "<p>We received a request to reset your OBHL password.</p>"
                + "<p><a href=\"" + resetLink + "\">Click here to reset your password</a></p>"
                + "<p>This link will expire in 1 hour. If you didn't request this, you can safely ignore this email.</p>";

        send(toEmail, subject, html);
    }

    /**
     * Email A — please confirm this shift. {@code resend} marks a coordinator re-sending the link
     * (usually because the first one expired): the subject says it's a new link and the body says any
     * earlier one is dead, so nobody goes back to the old email and hits "link expired" again.
     *
     * @return true only if the mail service took the message — a re-send has to know, see
     *         {@code CoordinatorService#resendConfirmation}.
     */
    public boolean sendShiftProposalEmail(String toEmail, String name, String roleLabel, String gameDescription,
            String confirmLink, String gamePreviewLink, String weekScheduleHtml, String replyTo, boolean resend) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String subject = resend
                ? "OBHL " + roleLabel + " shift — new confirmation link"
                : "OBHL " + roleLabel + " shift — please confirm";
        String previewBlock = (gamePreviewLink != null && !gamePreviewLink.isBlank())
                ? "<p>See the matchup details: <a href=\"" + gamePreviewLink + "\">view the game preview</a>.</p>"
                : "";
        String scheduleBlock = (weekScheduleHtml != null && !weekScheduleHtml.isBlank()) ? weekScheduleHtml : "";
        String resendNote = resend
                ? "<p>Here's a fresh link for this shift. Any earlier confirmation link we sent you for it no longer works.</p>"
                : "";
        String html = "<p>" + greeting + "</p>"
                + resendNote
                + "<p>You've been assigned a " + roleLabel + " shift:</p>"
                + "<p><strong>" + gameDescription + "</strong></p>"
                + previewBlock
                + "<p>Please let us know if you can make it:</p>"
                + "<p><a href=\"" + confirmLink + "\">Confirm or decline this shift</a></p>"
                + "<p>If you can't make the link work, copy and paste this into your browser:<br>"
                + confirmLink + "</p>"
                + scheduleBlock;

        return send(toEmail, subject, html, replyTo);
    }

    /**
     * Email B — final goalie assignment (post-publish). The goalie's exact game AND team are now
     * locked, unlike the earlier confirm-your-time email which only pinned the time slot.
     */
    public void sendGoalieFinalAssignmentEmail(String toEmail, String name, String gameDescription, String teamName,
            String gamePreviewLink, String weekScheduleHtml, String replyTo) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String subject = "OBHL goalie assignment — you're set for " + (teamName != null ? teamName : "your game");
        String team = (teamName != null && !teamName.isBlank())
                ? ("<p>You're in net for <strong>" + teamName + "</strong>.</p>")
                : "";
        String previewBlock = (gamePreviewLink != null && !gamePreviewLink.isBlank())
                ? "<p>See the matchup details: <a href=\"" + gamePreviewLink + "\">view the game preview</a>.</p>"
                : "";
        String scheduleBlock = (weekScheduleHtml != null && !weekScheduleHtml.isBlank()) ? weekScheduleHtml : "";
        String html = "<p>" + greeting + "</p>"
                + "<p>Your goalie assignment is final:</p>"
                + "<p><strong>" + gameDescription + "</strong></p>"
                + team
                + previewBlock
                + "<p>Thanks for playing — see you at the rink. No further action is needed.</p>"
                + scheduleBlock;

        send(toEmail, subject, html, replyTo);
    }

    /**
     * To somebody who offered to help, once a commissioner or admin says yes. {@code role} is said in
     * plain words, such as "scorekeeper". Reply-To is whoever approved them.
     *
     * @return true only if the mail service took it, so the page can say when it didn't go out
     */
    public boolean sendVolunteerApprovedEmail(String toEmail, String name, String role, String league,
            String dashboardLink, String replyTo) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + HtmlUtils.htmlEscape(name) + ",") : "Hi,";
        String html = "<p>" + greeting + "</p>"
                + "<p>Thanks for offering to help. You're now a <strong>" + role + "</strong> in the "
                + HtmlUtils.htmlEscape(league) + " League.</p>"
                + "<p>There's nothing you need to do yet. When you're put on a game, it shows on "
                + "<a href=\"" + dashboardLink + "\">your dashboard</a>.</p>"
                + "<p>Thanks,<br>Old Buzzard Hockey League</p>";
        return send(toEmail, "OBHL: you're now a " + league + " League " + role, html, replyTo);
    }

    /**
     * Sent to a full-time goalie who drew no slot in a week, at the moment that week's confirmation
     * requests go out. Goalies were previously left to read silence as the answer, which is
     * indistinguishable from an email that never arrived — so the week now tells everyone on the
     * roster where they stand, not just the ones who are playing.
     *
     * <p>Leads with "nothing to do" because that is the whole message; the week schedule sits below
     * as context so they can see who did draw the slots. A goalie who marked themselves unavailable
     * gets that reflected back instead of a line implying they were passed over.
     *
     * @return whether the mail service took the message. The caller counts these, and that count is what
     *         the coordinator sees — so it has to be deliveries, not attempts.
     */
    public boolean sendGoalieNoAssignmentEmail(String toEmail, String name, Integer week,
            boolean markedUnavailable, String weekScheduleHtml,
            String coordinatorName, String coordinatorEmail) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String weekLabel = week == null ? "this week" : ("Week " + week);
        // "in Week 12" vs "this week" — the label alone reads as a dangling noun mid-sentence.
        String weekPhrase = week == null ? "this week" : ("in Week " + week);
        String subject = "OBHL goalies — you're not scheduled for " + weekLabel;
        String reason = markedUnavailable
                ? "<p>You marked yourself unavailable for " + weekLabel + ", so you haven't been given a game. "
                        + "Nothing to do.</p>"
                : "<p>You don't have a game " + weekPhrase + " — nothing to do, and nothing has gone missing. "
                        + "You're still in the rotation for the weeks ahead.</p>";
        String scheduleBlock = (weekScheduleHtml != null && !weekScheduleHtml.isBlank()) ? weekScheduleHtml : "";

        // Only invite a reply when one will actually reach someone. From is always noreply@, so with
        // no coordinator address the honest instruction is to go find them, not to hit reply.
        boolean canReply = coordinatorEmail != null && !coordinatorEmail.isBlank();
        String who = (coordinatorName != null && !coordinatorName.isBlank())
                ? coordinatorName
                : "the goalie coordinator";
        String closing = canReply
                ? "<p>If this looks wrong, or something opens up and you want it, just reply to this email — "
                        + "it goes straight to " + who + " (<a href=\"mailto:" + coordinatorEmail + "\">"
                        + coordinatorEmail + "</a>).</p>"
                : "<p>If this looks wrong, or something opens up and you want it, let the goalie coordinator "
                        + "know — this address isn't monitored.</p>";

        String html = "<p>" + greeting + "</p>"
                + reason
                + "<p>Here's the full " + weekLabel + " schedule so you can see who's in net:</p>"
                + scheduleBlock
                + closing;

        return send(toEmail, subject, html, canReply ? coordinatorEmail : null);
    }

    /**
     * Final assignment for a referee or scorekeeper, sent on publish. Informational — no confirm or
     * decline links, because by this point they've already agreed.
     *
     * <p>Deliberately not modelled on the goalie version. A goalie's email leads with the team whose
     * net they're in; refs and scorekeepers have no side, so the card leads with <em>when and
     * where</em> — the only things they act on — and keeps the matchup and slot below as context.
     *
     * <p>{@code matchupHtml} and {@code weekScheduleHtml} arrive pre-rendered and pre-escaped from
     * {@code CoordinatorService}, which owns the team-color map and the schedule templates.
     */
    public void sendStaffFinalAssignmentEmail(String toEmail, String name, String roleLabel, String weekLabel,
            String dayDate, String time, String rink, String matchupHtml, String slotLabel,
            String weekScheduleHtml, String coordinatorName, String coordinatorEmail) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String when = dayDate + (time == null || time.isBlank() ? "" : ("  &middot;  " + time));
        String subject = "OBHL " + roleLabel + " assignment — you're set for " + dayDate;
        String weekPhrase = (weekLabel != null && !weekLabel.isBlank()) ? (" for " + weekLabel) : "";
        String scheduleBlock = (weekScheduleHtml != null && !weekScheduleHtml.isBlank()) ? weekScheduleHtml : "";

        String contact = (coordinatorEmail != null && !coordinatorEmail.isBlank())
                ? "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                        + "If something comes up and you can't work this game, tell "
                        + (coordinatorName != null && !coordinatorName.isBlank() ? coordinatorName : "your coordinator")
                        + " as early as you can — <a href=\"mailto:" + coordinatorEmail
                        + "\" style=\"color:#1a5fb4;\">" + coordinatorEmail + "</a>.</p>"
                : "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                        + "If something comes up and you can't work this game, tell your coordinator as early as you can.</p>";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + greeting + "</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 18px;\">"
                + "Your " + roleLabel + " shift" + weekPhrase + " is final. Nothing to confirm — this is just so you have it.</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#ffffff;"
                + "border:1px solid #dfe3e8;border-radius:8px;margin:0 0 20px;\">"
                + "<tr><td style=\"padding:18px 20px 16px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#8a929b;padding-bottom:6px;\">You're working</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;line-height:1.2;"
                + "color:#1a1d21;\">" + when + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#41474e;padding-top:4px;\">"
                + rink + "</div>"
                + "</td></tr>"
                + "<tr><td style=\"padding:0 20px;\">"
                + "<div style=\"height:1px;background:#e8ebee;font-size:0;line-height:1px;\">&nbsp;</div>"
                + "</td></tr>"
                + "<tr><td style=\"padding:14px 20px 18px;\">"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>"
                + "<td valign=\"middle\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1.1px;"
                + "text-transform:uppercase;color:#8a929b;padding-bottom:5px;\">Game</div>"
                + matchupHtml
                + "</td>"
                + "<td align=\"right\" valign=\"middle\" style=\"padding-left:12px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:10px;font-weight:bold;letter-spacing:1.1px;"
                + "text-transform:uppercase;color:#8a929b;padding-bottom:5px;\">Your slot</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#1a1d21;\">"
                + slotLabel + "</div>"
                + "</td></tr></table>"
                + "</td></tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 20px;\">"
                + "Please be at the rink 15 minutes before puck drop.</p>"
                + scheduleBlock
                + contact
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        // The body already names this coordinator; Reply-To makes hitting reply reach them.
        send(toEmail, subject, html, coordinatorEmail);
    }

    /**
     * Sent when a published official is removed from a game. Deliberately short: the failure mode is
     * someone driving to a rink they're no longer working, so the struck-through game line plus the
     * one bold sentence have to land in a two-second phone glance. No week-schedule block — anything
     * below the fold competes with the one fact that stops the drive.
     *
     * <p>Callers pass pre-escaped, pre-formatted lines (see {@code CoordinatorService.htmlEscape}).
     * {@code coordinatorName}/{@code coordinatorEmail} may be null when the acting coordinator can't
     * be resolved; the copy degrades to an impersonal phrasing rather than printing "null".
     */
    public boolean sendShiftCancelledEmail(String toEmail, String name, String roleLabel, String shortDate,
            String gameLine, String matchupLine, String coordinatorName, String coordinatorEmail) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String subject = "OBHL " + roleLabel + " shift — you're no longer scheduled"
                + (shortDate != null && !shortDate.isBlank() ? (" for " + shortDate) : "");
        boolean hasCoordinator = coordinatorName != null && !coordinatorName.isBlank();
        String who = hasCoordinator ? coordinatorName : "Your coordinator";

        String contact = (coordinatorEmail != null && !coordinatorEmail.isBlank())
                ? "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                        + "If this looks like a mistake, reply to this email or contact "
                        + (hasCoordinator ? coordinatorName : "your coordinator") + " at "
                        + "<a href=\"mailto:" + coordinatorEmail + "\" style=\"color:#1a5fb4;\">" + coordinatorEmail + "</a>.</p>"
                : "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                        + "If this looks like a mistake, reply to this email.</p>";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#fdecea;"
                + "border:1px solid #f0c4bf;border-radius:8px;margin:0 0 20px;\">"
                + "<tr>"
                + "<td width=\"4\" style=\"background-color:#B3261E;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:18px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#B3261E;padding-bottom:7px;\">You're off this game</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:bold;line-height:1.25;"
                + "color:#5c1d17;text-decoration:line-through;\">" + gameLine + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#7a352e;padding-top:5px;"
                + "text-decoration:line-through;\">" + matchupLine + "</div>"
                + "<div style=\"height:1px;background:#f0c4bf;font-size:0;line-height:1px;margin:14px 0;\">&nbsp;</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:bold;line-height:1.45;"
                + "color:#1a1d21;\">You are not needed at the rink for this game.</div>"
                + "</td></tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + who + " has taken you off this game and it's no longer on your schedule. "
                + "Your other games this season are unchanged.</p>"
                + contact
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        return send(toEmail, subject, html, coordinatorEmail);
    }

    /**
     * Tells a coordinator that someone turned a shift down. Declines only — a confirm needs no
     * action, and mailing those too would train the coordinator to ignore the sender, which would
     * cost us the one message that actually needs a response.
     *
     * <p>The decline reason is the point of the email: without it the coordinator has to text the
     * person to find out what happened, which is the situation this replaces.
     */
    public void sendDeclineNoticeEmail(String toEmail, String coordinatorName, String whoDeclined,
            String roleLabel, String gameDescription, String reason, String consoleLink, String replyTo) {
        String greeting = (coordinatorName != null && !coordinatorName.isBlank())
                ? ("Hi " + coordinatorName + ",") : "Hi,";
        String subject = whoDeclined + " declined a " + roleLabel + " shift — " + gameDescription;
        String reasonBlock = (reason != null && !reason.isBlank())
                ? "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;"
                        + "color:#1a1d21;margin:0 0 14px;\">They said: &ldquo;" + reason + "&rdquo;</p>"
                : "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;"
                        + "color:#6b7480;margin:0 0 14px;\">They didn't give a reason.</p>";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#fdecea;"
                + "border:1px solid #f0c4bf;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#B3261E;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#B3261E;padding-bottom:6px;\">Shift declined</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;line-height:1.3;"
                + "color:#1a1d21;\">" + whoDeclined + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#41474e;padding-top:4px;\">"
                + gameDescription + "</div>"
                + "</td></tr></table>"
                + reasonBlock
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "The slot is waiting for a replacement: <a href=\"" + consoleLink
                + "\" style=\"color:#1a5fb4;\">open the coordinator console</a>.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        send(toEmail, subject, html, replyTo);
    }

    /**
     * Tells a coordinator that someone has given up a shift they had already confirmed.
     *
     * <p>Deliberately louder than the decline notice. A decline means "I never agreed to this"; a drop
     * means the person had agreed, and if the slot was published their name was on the public
     * schedule until a moment ago — so the coordinator has to find a replacement <em>and</em>
     * republish the matchup. The subject line says "dropped" rather than "declined" for the same
     * reason: the two need to be tellable apart in an inbox.
     */
    public void sendShiftDroppedEmail(String toEmail, String coordinatorName, String whoDropped,
            String roleLabel, String gameDescription, boolean wasPublished, String consoleLink,
            String replyTo) {
        String greeting = (coordinatorName != null && !coordinatorName.isBlank())
                ? ("Hi " + coordinatorName + ",") : "Hi,";
        String subject = whoDropped + " dropped a confirmed " + roleLabel + " shift — " + gameDescription;

        String impact = wasPublished
                ? "This shift was already published, so they have been taken off the public schedule "
                        + "and the slot is open again. The matchup will need republishing once you fill it."
                : "This shift had not been published yet, so nothing public has changed — the slot is "
                        + "simply open again.";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#fdecea;"
                + "border:1px solid #f0c4bf;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#B3261E;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#B3261E;padding-bottom:6px;\">Confirmed shift dropped</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;line-height:1.3;"
                + "color:#1a1d21;\">" + whoDropped + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#41474e;padding-top:4px;\">"
                + gameDescription + "</div>"
                + "</td></tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + impact + "</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "<a href=\"" + consoleLink + "\" style=\"color:#1a5fb4;\">Open the coordinator console</a> to fill the slot.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        send(toEmail, subject, html, replyTo);
    }

    /**
     * Tells a coordinator that someone accepted a shift. Opt-in only, and off by default: a five-game
     * week produces roughly ten of these per role, and on by default would train the recipient to
     * filter the sender — taking the drop and decline notices down with it.
     *
     * <p>Deliberately the quietest of the three: green rather than red, and no call to action,
     * because nothing needs doing.
     */
    public void sendShiftAcceptedNoticeEmail(String toEmail, String coordinatorName, String whoConfirmed,
            String roleLabel, String gameDescription, String consoleLink, String replyTo) {
        String greeting = (coordinatorName != null && !coordinatorName.isBlank())
                ? ("Hi " + coordinatorName + ",") : "Hi,";
        String subject = whoConfirmed + " confirmed a " + roleLabel + " shift — " + gameDescription;

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#f1f8f4;"
                + "border:1px solid #cfe6da;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#2E8B57;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#2E8B57;padding-bottom:6px;\">Shift confirmed</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;line-height:1.3;"
                + "color:#1a1d21;\">" + whoConfirmed + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#41474e;padding-top:4px;\">"
                + gameDescription + "</div>"
                + "</td></tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "No action needed — this slot is set. You're getting this because you asked for confirmations; "
                + "you can turn them off in <a href=\"" + consoleLink + "\" style=\"color:#1a5fb4;\">the coordinator console</a>.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        send(toEmail, subject, html, replyTo);
    }

    /** Courtesy confirmation when a coordinator confirms a shift the official signed up for (no action needed). */
    public void sendShiftConfirmedEmail(String toEmail, String name, String roleLabel, String gameDescription,
            String replyTo) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String subject = "OBHL " + roleLabel + " shift — confirmed";
        String html = "<p>" + greeting + "</p>"
                + "<p>Your " + roleLabel + " shift is confirmed:</p>"
                + "<p><strong>" + gameDescription + "</strong></p>"
                + "<p>Thanks for signing up — no further action is needed.</p>";

        send(toEmail, subject, html, replyTo);
    }

    // ---- staff pay (end-of-season referee / scorekeeper totals) ----

    /**
     * Asks a referee or scorekeeper to confirm their season totals before the rink is invoiced.
     * The two numbers they are being asked about come first; the game list underneath is the
     * evidence. Both buttons are plain links (no login) carrying a single-use token.
     *
     * <p>{@code replyTo} must be the admin who finalized: the dispute copy tells the person to
     * reply with what is wrong, and that reply has to land with someone who can fix it.
     *
     * @return whether the mail service took the message, so the caller can record it as sent
     */
    public boolean sendStaffPayConfirmEmail(String toEmail, String name, String roleLabel, String seasonName,
            int games, int soloGames, String totalFormatted, String gameRowsHtml,
            String confirmLink, String disputeLink, String adminName, String replyTo) {
        String greeting = (name != null && !name.isBlank()) ? ("Hi " + name + ",") : "Hi,";
        String subject = "OBHL " + seasonName + " — please confirm your " + roleLabel.toLowerCase() + " pay total";
        String gamesLine = games + (games == 1 ? " game" : " games");
        String soloLine = soloGames > 0
                ? "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#41474e;padding-top:4px;\">"
                        + "includes " + soloGames + (soloGames == 1 ? " game" : " games")
                        + " you worked alone, paid double (counted twice above)</div>"
                : "";
        String who = (adminName != null && !adminName.isBlank()) ? adminName : "the league";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + "Before we send the " + seasonName + " pay sheet to the rink, please check the "
                + roleLabel.toLowerCase() + " games we have on record for you.</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#e8f3f4;"
                + "border:1px solid #b9dcdf;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#2C8C94;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#2C8C94;padding-bottom:6px;\">Your " + roleLabel.toLowerCase() + " total</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:22px;font-weight:bold;line-height:1.25;"
                + "color:#1a1d21;\">" + gamesLine + " &middot; " + totalFormatted + "</div>"
                + soloLine
                + "</td></tr></table>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;margin:0 0 20px;\">"
                + "<tr>"
                + "<td style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1px;"
                + "text-transform:uppercase;color:#6b7480;padding:0 8px 6px 0;border-bottom:1px solid #e3e6ea;\">Date</td>"
                + "<td style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1px;"
                + "text-transform:uppercase;color:#6b7480;padding:0 8px 6px;border-bottom:1px solid #e3e6ea;\">Game</td>"
                + "<td style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1px;"
                + "text-transform:uppercase;color:#6b7480;padding:0 0 6px 8px;border-bottom:1px solid #e3e6ea;\"></td>"
                + "</tr>"
                + gameRowsHtml
                + "</table>"
                + "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"margin:0 0 20px;\">"
                + "<tr>"
                + "<td style=\"padding:0 10px 0 0;\"><a href=\"" + confirmLink + "\" style=\"display:inline-block;"
                + "font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#ffffff;background:#2E8B57;"
                + "padding:11px 22px;border-radius:6px;text-decoration:none;\">Looks right &mdash; confirm</a></td>"
                + "<td><a href=\"" + disputeLink + "\" style=\"display:inline-block;"
                + "font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;color:#B3261E;background:#ffffff;"
                + "border:1px solid #B3261E;padding:10px 22px;border-radius:6px;text-decoration:none;\">Something's off</a></td>"
                + "</tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "If a game is missing, listed twice, or the rate is wrong, click <strong>Something's off</strong> and "
                + "type what needs fixing. You can also reply to this email. It goes straight to " + who
                + ", who will correct the record and send you an updated total.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#6b7480;margin:0 0 14px;"
                + "padding-top:12px;border-top:1px solid #e3e6ea;\">"
                + "These links work once and expire in 7 days. Rates: $20 no training &middot; $30 OBHL clinic &middot; "
                + "$40 USA Hockey certified &middot; scorekeeping $15. A ref who works a game alone is paid double for it.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        return send(toEmail, subject, html, replyTo);
    }

    /** One row of the game table in {@link #sendStaffPayConfirmEmail}. Callers pre-escape. */
    public static String staffPayGameRow(String dateLabel, String matchup, boolean solo) {
        String cell = "font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.4;color:#1a1d21;"
                + "padding:7px 8px 7px 0;border-bottom:1px solid #eef0f2;";
        String tag = solo
                ? "<span style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;color:#8a5a00;"
                        + "background:#fff3d6;border-radius:4px;padding:2px 6px;white-space:nowrap;\">solo &middot; x2</span>"
                : "";
        return "<tr>"
                + "<td style=\"" + cell + "white-space:nowrap;\">" + dateLabel + "</td>"
                + "<td style=\"" + cell + "padding-left:8px;\">" + matchup + "</td>"
                + "<td style=\"" + cell + "padding-left:8px;padding-right:0;text-align:right;\">" + tag + "</td>"
                + "</tr>";
    }

    /** Tells the admin who finalized that someone disputed their totals, with whatever they wrote. */
    public void sendStaffPayDisputeNoticeEmail(String toEmail, String adminName, String whoDisputed,
            String roleLabel, String seasonName, String totalsLine, String note, String adminLink) {
        String greeting = (adminName != null && !adminName.isBlank()) ? ("Hi " + adminName + ",") : "Hi,";
        String subject = whoDisputed + " disputed their " + roleLabel.toLowerCase() + " pay total — " + seasonName;
        String noteBlock = (note != null && !note.isBlank())
                ? "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;"
                        + "color:#1a1d21;margin:0 0 14px;\">They wrote: &ldquo;" + note + "&rdquo;</p>"
                : "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;"
                        + "color:#6b7480;margin:0 0 14px;\">They didn't add a note — check your inbox for a reply to the "
                        + "confirmation email.</p>";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + greeting + "</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#fdecea;"
                + "border:1px solid #f0c4bf;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#B3261E;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#B3261E;padding-bottom:6px;\">Pay total disputed</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:bold;line-height:1.3;"
                + "color:#1a1d21;\">" + whoDisputed + " &middot; " + roleLabel + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#41474e;padding-top:4px;\">"
                + totalsLine + "</div>"
                + "</td></tr></table>"
                + noteBlock
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "Fix the assignments, re-finalize the season and resend their confirmation from "
                + "<a href=\"" + adminLink + "\" style=\"color:#1a5fb4;\">Staff Pay</a>. The rink report stays locked until "
                + "every total is confirmed.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        send(toEmail, subject, html, null);
    }

    /**
     * Sends the finished pay workbook to the rink's finance contact. The body is short on
     * purpose: the attachment is the deliverable, and the totals line is there so the recipient
     * can see at a glance whether the file is worth opening.
     */
    public boolean sendStaffPayReportEmail(String toEmail, String seasonName, String senderName,
            String summaryLine, String filename, byte[] xlsx, String replyTo) {
        String subject = "OBHL " + seasonName + " — referee and scorekeeper pay sheet";
        String from = (senderName != null && !senderName.isBlank()) ? senderName : "the OBHL";

        String html = "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + "Hi,</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">"
                + "Attached is the OBHL referee and scorekeeper pay sheet for <strong>" + seasonName + "</strong>, "
                + "in the usual layout. Every total in it has been confirmed by the person it's for.</p>"
                + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#f1f8f4;"
                + "border:1px solid #cfe6da;border-radius:8px;margin:0 0 18px;\">"
                + "<tr><td width=\"4\" style=\"background-color:#2E8B57;font-size:0;line-height:1px;\">&nbsp;</td>"
                + "<td style=\"padding:16px 20px;\">"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:bold;letter-spacing:1.2px;"
                + "text-transform:uppercase;color:#2E8B57;padding-bottom:6px;\">" + seasonName + "</div>"
                + "<div style=\"font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:1.3;"
                + "color:#1a1d21;\">" + summaryLine + "</div>"
                + "</td></tr></table>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0 0 14px;\">"
                + "Questions about any line can go straight back to " + from + " by replying to this email.</p>"
                + "<p style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1a1d21;margin:0;\">"
                + "Thanks,<br>Old Buzzard Hockey League</p>"
                + "</div>";

        return send(toEmail, subject, html, replyTo, List.of(new Mail.Attachment(filename, xlsx)));
    }

    private boolean send(String toEmail, String subject, String html) {
        return send(toEmail, subject, html, null);
    }

    /**
     * The From address is always the league's own {@code noreply@}, which is what keeps the domain's
     * sending reputation intact. {@code replyTo} is therefore the only way a recipient can answer a
     * message and reach a person — without it, "reply to this email" is a lie, because the reply
     * lands on an unmonitored mailbox.
     *
     * @return true only if the mail service took the message. Most callers ignore this — their email
     *         is best-effort — but the cancellation flow needs it, because "removed from the game but
     *         never told" is a state the coordinator has to chase down by phone.
     */
    private boolean send(String toEmail, String subject, String html, String replyTo) {
        return send(toEmail, subject, html, replyTo, List.of());
    }

    private boolean send(String toEmail, String subject, String html, String replyTo, List<Mail.Attachment> attachments) {
        Mail mail = mail(toEmail, subject, html, replyTo, null, attachments);
        if (bySes()) return ses.send("to " + toEmail, mail) == Outcome.SENT;
        if (!hasKey()) {
            logger.warn("RESEND_API_KEY is not configured; skipping email send to {}", toEmail);
            return false;
        }

        try {
            restTemplate.postForEntity(resendApiUrl, forResend(mail, null), String.class);
            return true;
        } catch (Exception e) {
            logger.error("Failed to send email to {}: {}", toEmail, e.getMessage());
            return false;
        }
    }

    /** Whether there is anything to send with. Without a key or SES nothing is ever sent. */
    public boolean ready() {
        return bySes() || hasKey();
    }

    /**
     * Whether a second copy of the same {@link #sendOnce} email is dropped on the way. Resend does
     * that for 24 hours. SES sends whatever it is given.
     */
    boolean dropsRepeats() {
        return !bySes();
    }

    /**
     * For mail that is tried again after a failure, by its key. NOT_SENT is safe to try again. UNSURE
     * only comes from SES and is not, because the first one may have gone out.
     */
    Outcome sendOnce(String key, String toEmail, String subject, String html, String replyTo, String unsubscribe) {
        Mail mail = mail(toEmail, subject, html, replyTo, unsubscribe, List.of());
        if (bySes()) return ses.send(key, mail);
        try {
            hurried.postForEntity(resendApiUrl, forResend(mail, key), String.class);
            return Outcome.SENT;
        } catch (HttpClientErrorException.Conflict e) {
            // The same key with other wording, such as a new headcount: the earlier one went out.
            if (e.getResponseBodyAsString().contains("invalid_idempotent_request")) return Outcome.SENT;
            logger.error("Failed to send email {}: {}", key, e.getMessage());
            return Outcome.NOT_SENT;
        } catch (Exception e) {
            logger.error("Failed to send email {}: {}", key, e.getMessage());
            return Outcome.NOT_SENT;
        }
    }

    /** Read every time, so changing the setting takes effect at once. Anything but ses is Resend. */
    private boolean bySes() {
        return db.queryForList("SELECT setting_value FROM app_settings WHERE setting_key='mail_provider'", String.class)
                .contains("ses");
    }

    private boolean hasKey() {
        return resendApiKey != null && !resendApiKey.isBlank();
    }

    private Mail mail(String toEmail, String subject, String html, String replyTo, String unsubscribe,
            List<Mail.Attachment> attachments) {
        String reply = (replyTo != null && !replyTo.isBlank()) ? replyTo : defaultReplyTo;
        return new Mail(fromEmail, toEmail, subject, html, reply, unsubscribe, attachments);
    }

    private HttpEntity<Map<String, Object>> forResend(Mail mail, String key) {
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.setBearerAuth(resendApiKey);
        if (key != null) {
            headers.set("Idempotency-Key", key);
        }

        Map<String, Object> body = new java.util.HashMap<>();
        body.put("from", mail.from());
        body.put("to", mail.to());
        body.put("subject", mail.subject());
        body.put("html", mail.html());
        if (mail.hasReplyTo()) {
            body.put("reply_to", mail.replyTo());
        }
        if (!mail.headers().isEmpty()) {
            body.put("headers", mail.headers());
        }
        if (!mail.attachments().isEmpty()) {
            body.put("attachments", mail.attachments().stream()
                    .map(each -> Map.of("filename", each.filename(),
                            "content", java.util.Base64.getEncoder().encodeToString(each.content())))
                    .toList());
        }
        return new HttpEntity<>(body, headers);
    }
}
