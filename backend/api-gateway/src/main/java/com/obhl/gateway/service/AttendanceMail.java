package com.obhl.gateway.service;

import static org.springframework.web.util.HtmlUtils.htmlEscape;

import com.obhl.gateway.service.AttendanceService.Club;
import com.obhl.gateway.service.AttendanceService.Game;
import com.obhl.gateway.service.AttendanceService.Roster;
import com.obhl.gateway.service.AttendanceService.Row;
import com.obhl.gateway.service.AttendanceService.Skater;
import com.obhl.gateway.service.MembershipService.Manager;

import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/** The wording of the attendance emails. A name or a rink is typed by people, so all of it is escaped. */
record AttendanceMail(String to, String subject, String html, String replyTo, String unsubscribe) {
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("h:mm a", Locale.US);
    private static final String FONT = "font-family:Arial,Helvetica,sans-serif;";

    /** To a player who has not answered. The button only opens the page: some mail programs open links by themselves. */
    static AttendanceMail reminder(Roster roster, Row row, String link, String stop, String unsubscribe) {
        Game game = roster.game();
        String team = htmlEscape(roster.club(row).name());
        String why =
                row.movedFrom() == null
                        ? "Your " + team + " game is coming up, and we don't have your answer yet."
                        : "Your " + team + " game moved from "
                                + AttendanceRules.LONG_DATE.format(row.movedFrom())
                                + " to a new night, so we need your answer again.";
        return new AttendanceMail(
                row.email(),
                "Are you playing " + night(game) + "?",
                page(
                        row.skater().firstName(),
                        line(why)
                                + card(game, null)
                                + button(link, "Choose Going or Out")
                                + line("Nothing is saved until you tap Going or Out on that page. You can switch until the game starts.")
                                + small("Button not working? Copy this into your browser:<br>" + htmlEscape(link))
                                + small("You get one of these per game, and only when you haven't answered. "
                                        + "Replies to this email don't count as an answer. "
                                        + "<a href=\"" + htmlEscape(stop) + "\" style=\"color:#5b636b;\">Stop these reminders</a>")),
                null,
                unsubscribe);
    }

    /** To a GM whose player went Out in the last hours. A reply goes to the player. */
    static AttendanceMail lateOut(Roster roster, Row row, Manager manager, String link) {
        return alert(roster, row, manager, link, "said Out", "marked Out", "is out for");
    }

    /** To a GM who was told this player was Out, and does not need to replace them any more. */
    static AttendanceMail backIn(Roster roster, Row row, Manager manager, String link) {
        return alert(
                roster, row, manager, link, "changed back to Going", "marked Going", "is going after all:");
    }

    private static AttendanceMail alert(
            Roster roster,
            Row row,
            Manager manager,
            String link,
            String themselves,
            String byManager,
            String news) {
        Game game = roster.game();
        Skater skater = row.skater();
        String name = (skater.firstName() + " " + skater.lastName()).trim();
        String what = "GM".equals(skater.answeredVia()) ? "was " + byManager : themselves;
        Club team = roster.club(row);
        int going = roster.going(row.teamId()), more = AttendanceRules.NEEDED_SKATERS - going;
        String left =
                more > 0
                        ? more + " more to reach " + AttendanceRules.NEEDED_SKATERS + "."
                        : "You still have your " + AttendanceRules.NEEDED_SKATERS + ".";
        return new AttendanceMail(
                manager.email(),
                name + " " + news + " " + night(game) + " at " + clock(game.startsAt()),
                page(
                        manager.firstName(),
                        line("<strong>" + htmlEscape(name) + "</strong> " + what + " at "
                                        + clock(skater.answeredAt()) + ".")
                                + card(game, htmlEscape(team.name()) + ": " + going + " going. " + left)
                                + button(link, "Open your Game day list")
                                + (row.email() == null
                                        ? ""
                                        : line("Reply to this email to reach " + htmlEscape(name) + "."))),
                row.email(),
                null);
    }

    private static String night(Game game) {
        return AttendanceRules.LONG_DATE.format(game.night());
    }

    private static String clock(Instant when) {
        return CLOCK.format(when.atZone(AttendanceRules.LEAGUE_TZ));
    }

    private static String page(String firstName, String body) {
        String hello = firstName == null || firstName.isBlank() ? "Hi," : "Hi " + htmlEscape(firstName) + ",";
        return "<div style=\"max-width:600px;margin:0 auto;padding:0 8px;\">"
                + line(hello)
                + body
                + line("Thanks,<br>Old Buzzard Hockey League")
                + "</div>";
    }

    private static String line(String html) {
        return "<p style=\"" + FONT + "font-size:15px;line-height:1.5;color:#1a1d21;margin:0 0 16px;\">" + html + "</p>";
    }

    private static String small(String html) {
        return "<p style=\"" + FONT + "font-size:13px;line-height:1.5;color:#5b636b;margin:0 0 14px;word-break:break-word;\">"
                + html + "</p>";
    }

    private static String card(Game game, String count) {
        String where = game.rink() == null || game.rink().isBlank() ? "" : "  &middot;  " + htmlEscape(game.rink());
        return "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\""
                + " style=\"max-width:600px;width:100%;border-collapse:collapse;background:#ffffff;"
                + "border:1px solid #dfe3e8;border-radius:8px;margin:0 0 20px;\"><tr><td style=\"padding:18px 20px;" + FONT + "\">"
                + "<div style=\"font-size:21px;font-weight:bold;line-height:1.25;color:#1a1d21;\">" + night(game) + "</div>"
                + "<div style=\"font-size:15px;color:#1a1d21;padding-top:4px;\">" + clock(game.startsAt()) + where + "</div>"
                + "<div style=\"font-size:15px;color:#41474e;padding-top:4px;\">"
                + name(game.home()) + " vs " + name(game.away()) + "  &middot;  " + htmlEscape(game.league()) + "</div>"
                + (count == null
                        ? ""
                        : "<div style=\"font-size:15px;font-weight:bold;color:#1a1d21;padding-top:12px;\">" + count + "</div>")
                + "</td></tr></table>";
    }

    private static String name(Club club) {
        return club == null ? "TBD" : htmlEscape(club.name());
    }

    private static String button(String link, String text) {
        return "<p style=\"margin:0 0 20px;\"><a href=\"" + htmlEscape(link) + "\" style=\"display:inline-block;" + FONT
                + "font-size:17px;font-weight:bold;color:#1a1d21;background:#F6A91C;text-decoration:none;"
                + "padding:14px 26px;border-radius:8px;\">" + text + "</a></p>";
    }
}
