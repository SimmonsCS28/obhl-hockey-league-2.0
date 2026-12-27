package com.obhl.attendance.demo;

import com.obhl.attendance.Attendance;
import com.obhl.attendance.Attendance.Rsvp;
import com.obhl.attendance.demo.DemoStore.*;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;

final class GamePage {
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("EEE, MMM d", Locale.US).withZone(DemoStore.ZONE);
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("h:mm a z", Locale.US).withZone(DemoStore.ZONE);

    static String when(Instant start) { return DATE.format(start) + " at " + TIME.format(start); }

    /** A change submitted after puck drop, which was not saved. */
    record LateTap(int game, long skater, Rsvp choice) {}

    static String render(DemoStore db, Persona actor, int game, String contextToken, LateTap late) {
        boolean open = db.now().isBefore(db.start(game));
        Map<Long,Rsvp> replies = db.responses(game, actor.team);
        StringBuilder h = new StringBuilder("""
                <!doctype html><html lang="en"><head><meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Game attendance · OBHL</title>
                <link rel="stylesheet" href="/brand/fonts/fonts.css"><link rel="stylesheet" href="/site.css">
                <link rel="stylesheet" href="/attendance.css"><script src="/attendance-navigation.js" defer></script></head><body><div class="obi-public-layout">
                """);
        header(h, actor);
        if (actor.gm) {
            h.append("<main class='dash'><section class='dash-banner'><div class='dash-avatar attendance-avatar'>")
                    .append(initials(actor)).append("</div><div class='dash-banner-id'><div class='dash-eyebrow'>Welcome back</div><h1 class='dash-name'>")
                    .append(actor.name).append("</h1><div class='dash-meta'>").append(actor.team.name)
                    .append(" · General Manager</div></div></section><nav class='dash-subnav' aria-label='GM dashboard sections'>")
                    .append("<div class='obi-container dash-subnav-inner'><a class='dash-subnav-link' href='#games'>My Week</a>")
                    .append("<a class='dash-subnav-link' href='#team'>Team Management</a></div></nav>")
                    .append("<section class='obi-container attendance-content'>");
            games(h, db, game);
            response(h, actor, game, contextToken, replies, open, late);
            h.append("<div class='attendance-summary dash-commit-card'><div><p class='obi-eyebrow'>Game attendance</p>")
                    .append("<h2 class='dash-zone-h2'>Herons <span class='obi-gd-title-vs'>vs</span> Otters</h2>");
            metadata(h, db, game);
            h.append("</div><div class='attendance-counts'>");
            for (Team team : Team.values()) {
                int count = Attendance.going(team.skaterIds(), db.responses(game, team), team.confirmed(game));
                h.append("<div class='attendance-tally' data-team='").append(team.name()).append("' data-going='").append(count)
                        .append("'><strong>").append(count).append("</strong><span>").append(team.name).append(" going</span></div>");
            }
            h.append("</div></div>");
            if (open) answerFor(h, actor, game, contextToken, replies);
            roster(h, actor.team, replies, game);
        } else {
            h.append("<main class='obi-page obi-gd'><section class='obi-page-hero'><img src='/assets/images/buzzard-full.jpg' alt='' class='obi-page-hero-bg'>")
                    .append("<div class='obi-page-hero-overlay'></div><div class='obi-page-hero-inner'><div class='obi-eyebrow'>Game attendance</div>")
                    .append("<h1 class='obi-gd-title'>Herons<span class='obi-gd-title-vs'>vs</span>Otters</h1>");
            metadata(h, db, game);
            h.append("</div></section><section class='obi-gd-body attendance-content'>");
            games(h, db, game);
            response(h, actor, game, contextToken, replies, open, late);
        }
        emails(h, db, actor);
        roleSwitcher(h, actor, game, contextToken);
        return h.append("</section></main></div></body></html>").toString();
    }

    /** The signed-in dashboard and game detail share PublicLayout's masthead and user pill. */
    private static void header(StringBuilder h, Persona actor) {
        h.append("<header class='obi-header'><div class='obi-header-inner'><a class='obi-brand' href='/' aria-label='Open game attendance'>")
                .append("<img src='/assets/images/buzzard-logo.png' alt='OBHL' class='obi-brand-logo'><span class='obi-wordmark'>")
                .append("<span class='obi-wordmark-top'>OLD BUZZARD</span><span class='obi-wordmark-sub'>HOCKEY LEAGUE</span></span></a>");
        String links = "<a class='obi-nav-link' href='#games'>Schedule</a>"
                + "<a class='obi-nav-link is-active' href='" + (actor.gm ? "#team'>Team Management" : "#attendance'>My attendance") + "</a>"
                + "<a href='#role' class='obi-user-pill attendance-account' aria-label='Demo role for " + actor.name + "'>"
                + "<span class='obi-pill-avatar attendance-avatar'>" + initials(actor) + "</span><span class='obi-pill-name'><span class='obi-pill-first'>"
                + actor.name.split(" ")[0] + "</span><span class='obi-pill-team'>" + actor.team.name + "</span></span></a>";
        h.append("<nav class='obi-nav attendance-wide' aria-label='League sections'>").append(links).append("</nav>")
                .append("<details class='attendance-menu'><summary class='obi-burger' aria-label='Menu'><span></span><span></span><span></span></summary>")
                .append("<nav class='obi-nav' aria-label='League sections'>").append(links)
                .append("</nav></details></div></header>");
    }

    private static String initials(Persona p) {
        return p.name.substring(0, 1) + p.name.substring(p.name.indexOf(' ') + 1, p.name.indexOf(' ') + 2);
    }

    private static void metadata(StringBuilder h, DemoStore db, int game) {
        h.append("<p class='obi-page-sub attendance-meta'>").append(DATE.format(db.start(game))).append(" · ")
                .append(TIME.format(db.start(game))).append(" · Sun Prairie Ice Arena</p>");
    }

    private static void games(StringBuilder h, DemoStore db, int game) {
        h.append("<nav class='obi-schedule-tabs attendance-games' id='games' aria-label='Demo games'>");
        for (int id = 1; id <= 2; id++) h.append("<a class='obi-chip ").append(id == game ? "is-active' aria-current='page'" : "'")
                .append(" href='/?game=").append(id).append("'>").append(DATE.format(db.start(id))).append("</a>");
        h.append("</nav>");
    }

    private static void response(StringBuilder h, Persona actor, int game, String token, Map<Long,Rsvp> responses, boolean open, LateTap late) {
        Rsvp current = responses.get(actor.account());
        h.append("<section class='obi-gd-detail' id='attendance'><div class='attendance-top'><div><div class='obi-eyebrow'>")
                .append(actor.team.name).append(" · ").append(actor.name).append("</div><h2 class='dash-zone-h2'>Your attendance</h2></div>")
                .append("<span class='dash-commit-status ").append(statusClass(current)).append("' aria-live='polite'>")
                .append(status(current)).append("</span></div>");
        if (late != null) notSaved(h, actor, late, responses.get(late.skater()));
        if (open) choices(h, game, token, current);
        else h.append("<p class='dash-commit-meta'>Attendance closed at puck drop.</p>");
        // The GM page shows both teams' counts in its own summary.
        if (!actor.gm) {
            int count = Attendance.going(actor.team.skaterIds(), responses, actor.team.confirmed(game));
            h.append("<p class='dash-commit-meta' data-team='").append(actor.team.name()).append("' data-going='")
                    .append(count).append("'><strong>").append(count).append("</strong> ").append(actor.team.name).append(" skaters going</p>");
        }
        h.append("</section>");
    }

    private static void notSaved(StringBuilder h, Persona actor, LateTap late, Rsvp saved) {
        boolean own = late.skater() == actor.account();
        h.append("<p class='attendance-late' role='alert'><strong>Not saved. The game has started.</strong><span>You tapped ").append(status(late.choice()));
        if (!own) for (Person p : actor.team.skaters) if (p.id() == late.skater()) h.append(" for ").append(p.name());
        h.append(" after puck drop. ");
        if (saved == null) h.append(own ? "You have" : "They have").append(" no saved answer for this game.");
        else h.append(own ? "Your" : "Their").append(" saved answer is still ").append(status(saved)).append('.');
        h.append("</span></p>");
    }

    /** For the player who texts their GM instead of opening the site. */
    private static void answerFor(StringBuilder h, Persona gm, int game, String token, Map<Long,Rsvp> replies) {
        h.append("<section class='obi-gd-detail attendance-for' id='answer-for'><h2 class='dash-zone-h2'>Answer for a player</h2>")
                .append("<form action='/rsvp' method='post' class='choices'>").append(hidden(game, token))
                .append("<label class='sr' for='skater'>Player</label><select class='obi-season-select' id='skater' name='skater' required>")
                .append("<option value=''>Choose a player</option>");
        for (Person p : gm.team.skaters) if (p.id() != gm.account())
            h.append("<option value='").append(p.id()).append("'>").append(p.name()).append(" · ").append(status(replies.get(p.id()))).append("</option>");
        h.append("</select>");
        for (Rsvp choice : Rsvp.values())
            h.append("<button type='submit' name='choice' value='").append(choice).append("' class='obi-ghost-btn' aria-label='Set player to ")
                    .append(status(choice)).append("'>").append(status(choice)).append("</button>");
        h.append("</form></section>");
    }

    private static void emails(StringBuilder h, DemoStore db, Persona actor) {
        var emails = db.emails(actor.account());
        if (emails.isEmpty()) return;
        h.append("<section class='obi-gd-detail attendance-emails' id='emails'><h2 class='dash-zone-h2'>Emails to ").append(actor.name)
                .append("</h2><p class='dash-commit-meta'>Shown here for review. This demo never sends email.</p><ul>");
        for (var email : emails) h.append("<li><strong>").append(email.subject()).append("</strong><span>").append(email.body()).append("</span></li>");
        h.append("</ul></section>");
    }

    private static void choices(StringBuilder h, int game, String token, Rsvp current) {
        h.append("<form action='/rsvp' method='post' class='choices'>").append(hidden(game, token));
        for (Rsvp choice : Rsvp.values()) {
            boolean selected = current == choice;
            String style = selected || current == null && choice == Rsvp.GOING ? "obi-cta-btn" : "obi-ghost-btn";
            h.append("<button type='submit' name='choice' value='").append(choice).append("' aria-label='").append(status(choice))
                    .append("' aria-pressed='").append(selected).append("' class='").append(style).append("'>")
                    .append(selected ? "<span aria-hidden='true'>✓</span>" : "").append(status(choice)).append("</button>");
        }
        h.append("</form>");
    }

    private static void roster(StringBuilder h, Team team, Map<Long,Rsvp> replies, int game) {
        h.append("<section id='team' class='dash-team-editor gm-team'><div class='gm-team-head'><div><p class='obi-eyebrow'>Team Management</p>")
                .append("<h2 class='gm-team-title'>").append(team.name).append(" attendance</h2><p class='dash-zone-intro'>Private roster · Target ")
                .append(Attendance.REQUIRED_SKATERS).append(" going skaters</p></div></div><div class='gm-roster'><table class='attendance-table'>")
                .append("<caption class='sr'>").append(team.name).append(" game attendance</caption><thead><tr class='gm-roster-head'>")
                .append("<th scope='col'>#</th><th scope='col'>Player</th><th scope='col'>Position</th><th scope='col'>Reply</th></tr></thead><tbody>");
        for (Person p : team.skaters) {
            Rsvp reply = replies.get(p.id());
            row(h, "" + p.number(), p.name(), p.position(), status(reply), statusClass(reply));
        }
        if (!team.confirmed(game).isEmpty()) row(h, "S", "Pat Miller", "Defense", "Confirmed sub", statusClass(Rsvp.GOING));
        h.append("</tbody></table></div></section>");
    }

    private static void row(StringBuilder h, String jersey, String name, String position, String response, String style) {
        h.append("<tr class='gm-roster-row'><td class='gm-hash'>").append(jersey).append("</td><td class='gm-col-player'>")
                .append(name).append("</td><td><span class='gm-pos-chip'>").append(position)
                .append("</span></td><td><span class='dash-commit-status ").append(style).append("'>").append(response).append("</span></td></tr>");
    }

    private static void roleSwitcher(StringBuilder h, Persona actor, int game, String token) {
        h.append("<details class='demo' id='role'><summary>Demo role · ").append(actor.role).append("</summary><form action='/persona' method='post'>")
                .append(hidden(game, token)).append("<label for='persona'>Preview as</label><select class='obi-season-select' id='persona' name='persona'>");
        for (Persona p : Persona.values()) h.append("<option value='").append(p.name()).append("' ").append(actor == p ? "selected" : "")
                .append(">").append(p.role).append(" · ").append(p.name).append("</option>");
        h.append("</select><button class='obi-ghost-btn'>Switch role</button></form><p class='dash-commit-meta'>These local identities and games are synthetic.</p></details>");
    }

    private static String hidden(int game, String token) {
        return "<input type='hidden' name='game' value='" + game + "'><input type='hidden' name='context' value='" + token + "'>";
    }

    private static String statusClass(Rsvp r) {
        return r == null ? "dash-commit-status--signed" : r == Rsvp.GOING ? "dash-commit-status--confirmed" : "dash-commit-status--declined";
    }
    private static String status(Rsvp r) {
        return r == null ? "No reply" : r == Rsvp.GOING ? "Going" : "Out";
    }
}
