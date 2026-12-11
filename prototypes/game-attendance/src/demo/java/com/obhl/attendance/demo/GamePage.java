package com.obhl.attendance.demo;

import com.obhl.attendance.Attendance;
import com.obhl.attendance.Attendance.Rsvp;
import com.obhl.attendance.demo.DemoStore.*;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.Map;

final class GamePage {
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("EEE, MMM d", Locale.US).withZone(DemoStore.ZONE);
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("h:mm a z", Locale.US).withZone(DemoStore.ZONE);

    static String render(DemoStore db, Persona actor, int game, String contextToken) {
        StringBuilder h = new StringBuilder("""
                <!doctype html><html lang="en"><head><meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Game attendance · OBHL</title>
                <link rel="stylesheet" href="/attendance.css"></head><body><header class="site"><div class="frame mast">
                <span class="brand"><b aria-hidden="true">O</b>OBHL</span><span class="masttitle">Game attendance</span>
                <span class="local">Local demo</span></div></header><main class="frame">
                """);
        h.append("<nav class='schedule' aria-label='Demo games'><span>Game schedule</span>");
        for (int id = 1; id <= 2; id++) h.append("<a ").append(id == game ? "aria-current='page' " : "").append("href='/?game=")
                .append(id).append("'>").append(DATE.format(db.start(id))).append("</a>");
        h.append("</nav><section class='game'><div class='ice-lines' aria-hidden='true'></div><div class='gameinfo'><p class='eyebrow'>League game</p>")
                .append("<h1>Herons <span>vs.</span> Otters</h1><p>").append(DATE.format(db.start(game))).append(" · ")
                .append(TIME.format(db.start(game))).append(" · Sun Prairie Ice Arena</p></div></section>");
        var responses = db.responses(game, actor.team);
        if (!actor.gm) {
            Rsvp current = responses.get(actor.account());
            h.append("<section class='card response'><div class='cardtop'><div><p class='eyebrow'>").append(actor.team.name)
                    .append(" · ").append(actor.name).append("</p><h2>Your attendance</h2></div><span class='reply ")
                    .append(css(current)).append("' aria-live='polite'>").append(status(current)).append("</span></div>")
                    .append("<form action='/rsvp' method='post' class='choices'>").append(hidden(game, contextToken));
            for (Rsvp choice : Rsvp.values())
                h.append("<button type='submit' name='choice' value='").append(choice).append("' aria-label='").append(status(choice)).append("' aria-pressed='")
                        .append(current == choice).append("' class='").append(choice == Rsvp.GOING ? "primary " : "")
                        .append(current == choice ? "active" : "").append("'>").append(status(choice)).append("</button>");
            int count = Attendance.going(actor.team.skaterIds(), responses, actor.team.confirmed(game));
            h.append("</form><p class='own-count' data-team='").append(actor.team.name())
                    .append("' data-going='").append(count).append("'><strong>").append(count).append("</strong> ")
                    .append(actor.team.name).append(" skaters going</p></section>");
        } else {
            h.append("<section class='card'><div class='cardtop'><h2>Skaters going</h2><span class='note'>Target ")
                    .append(Attendance.REQUIRED_SKATERS).append("</span></div><div class='teams'>");
            for (Team team : Team.values()) {
                int count = Attendance.going(team.skaterIds(), db.responses(game, team), team.confirmed(game));
                h.append("<div class='team' data-team='").append(team.name()).append("' data-going='").append(count)
                        .append("'><div class='team-head'><span>").append(team.name).append("</span><strong>").append(count)
                        .append("</strong></div><div class='bars' aria-hidden='true'>");
                for (int i = 0; i < Attendance.REQUIRED_SKATERS; i++) h.append(i < count ? "<i class='on'></i>" : "<i></i>");
                h.append("</div></div>");
            }
            h.append("</div><p class='muted'>Counts include confirmed game-only skaters. Goalies are counted separately.</p></section>");
            roster(h, actor.team, responses, game);
        }
        h.append("<details class='demo'><summary>Demo role · ").append(actor.role).append("</summary><form action='/persona' method='post'>")
                .append(hidden(game, contextToken)).append("<label for='persona'>Preview as</label><select id='persona' name='persona'>");
        for (Persona p : Persona.values()) h.append("<option value='").append(p.name()).append("' ").append(actor == p ? "selected" : "")
                .append(">").append(p.role).append(" · ").append(p.name).append("</option>");
        return h.append("</select><button>Switch role</button></form><p class='muted'>These local identities and games are synthetic.</p></details></main></body></html>").toString();
    }

    private static void roster(StringBuilder h, Team team, Map<Long,Rsvp> replies, int game) {
        h.append("<section class='card roster'><div class='cardtop'><div><p class='eyebrow'>Team GM view</p><h2>")
                .append(team.name).append(" attendance</h2></div><span class='note'>Private roster</span></div><table>")
                .append("<caption class='sr'>").append(team.name).append(" game attendance</caption><thead><tr><th>Skater</th><th>Position</th><th>Reply</th></tr></thead><tbody>");
        for (Person p : team.skaters) {
            Rsvp reply = replies.get(p.id());
            h.append("<tr><td><span class='number'>").append(p.number()).append("</span>").append(p.name())
                    .append("</td><td>").append(p.position()).append("</td><td><span class='reply ").append(css(reply)).append("'>")
                    .append(status(reply)).append("</span></td></tr>");
        }
        if (!team.confirmed(game).isEmpty()) h.append("<tr><td><span class='number'>S</span>Pat Miller</td><td>Defense</td><td><span class='reply going'>Confirmed sub</span></td></tr>");
        h.append("</tbody></table></section>");
    }

    private static String hidden(int game, String token) {
        return "<input type='hidden' name='game' value='" + game + "'><input type='hidden' name='context' value='" + token + "'>";
    }
    private static String css(Rsvp r) { return r == null ? "none" : r.name().toLowerCase(Locale.ROOT); }
    private static String status(Rsvp r) {
        if (r == null) return "No reply";
        return switch (r) { case GOING -> "Going"; case OUT -> "Out"; };
    }
}
