package com.obhl.gateway.controller;

import com.obhl.gateway.service.AttendanceLinks;
import com.obhl.gateway.service.AttendanceService;
import com.obhl.gateway.service.AttendanceService.Answer;
import com.obhl.gateway.service.AttendanceService.Linked;
import com.obhl.gateway.service.AttendanceService.Reply;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;

/**
 * The pages a reminder links to: one answers for one skater and one game, one turns that skater's
 * reminders off. There is no sign-in, only the code in the link: everything under /api/v1/auth is open,
 * like the shift confirmation links. Opening either saves nothing, because some mail programs open
 * links by themselves.
 */
@RestController
@RequestMapping("/api/v1/auth/attendance")
public class AttendanceLinkController {
    public record LinkedAnswer(long game, long player, String code, Reply reply, LocalDate gameNight) {}

    public record LinkedReminders(long player, String code, boolean on) {}

    public record Reminders(boolean on) {}

    private final AttendanceService attendance;
    private final AttendanceLinks links;

    public AttendanceLinkController(AttendanceService attendance, AttendanceLinks links) {
        this.attendance = attendance;
        this.links = links;
    }

    @GetMapping
    public Linked open(@RequestParam long game, @RequestParam long player, @RequestParam String code) {
        check(game, player, code);
        return attendance.linked(game, player);
    }

    @PostMapping
    public Linked answer(@RequestBody LinkedAnswer answer) {
        check(answer.game(), answer.player(), answer.code());
        return attendance.answerLinked(
                answer.game(), answer.player(), new Answer(answer.reply(), answer.gameNight()));
    }

    @GetMapping("/reminders")
    public Reminders reminders(@RequestParam long player, @RequestParam String code) {
        check(links.validForReminders(player, code));
        return new Reminders(attendance.reminders(player));
    }

    @PutMapping("/reminders")
    public Reminders turn(@RequestBody LinkedReminders change) {
        check(links.validForReminders(change.player(), change.code()));
        return new Reminders(attendance.turnReminders(change.player(), change.on()));
    }

    /** What a mail program calls when someone taps its own Unsubscribe button (RFC 8058). */
    @PostMapping("/reminders")
    public Reminders unsubscribe(@RequestParam long player, @RequestParam String code) {
        check(links.validForReminders(player, code));
        return new Reminders(attendance.turnReminders(player, false));
    }

    private void check(long game, long player, String code) {
        check(links.valid(game, player, code));
    }

    private static void check(boolean valid) {
        if (!valid)
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "This link doesn't work anymore.");
    }
}
