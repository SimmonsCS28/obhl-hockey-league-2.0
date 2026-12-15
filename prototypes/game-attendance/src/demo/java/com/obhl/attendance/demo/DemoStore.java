package com.obhl.attendance.demo;

import com.obhl.attendance.Attendance;
import com.obhl.attendance.Attendance.Member;
import com.obhl.attendance.Attendance.Rsvp;
import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.*;
import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;

import static java.nio.file.StandardCopyOption.*;
import static java.nio.file.StandardOpenOption.*;

final class DemoStore implements AutoCloseable {
    static final ZoneId ZONE = ZoneId.of("America/Chicago");
    record Person(long id, String name, String position, int number) {}
    enum Team {
        HERONS("Herons", List.of("Avery Park", "Lee Rowan", "Kai Lin", "Sage Lane", "Parker Bell", "Jo Tanner", "Jules Ash", "Casey Bell")),
        OTTERS("Otters", List.of("Rowan Cole", "Jamie Marsh", "Dana Lake", "Reese Oak", "Quinn Stone", "Taylor Sage", "Rory Chen", "Morgan Lane"));
        final String name;
        final List<Person> skaters;
        Team(String name, List<String> names) {
            this.name = name;
            List<Person> roster = new ArrayList<>();
            for (int i = 0; i < names.size(); i++) {
                roster.add(new Person(100L * (ordinal() + 1) + i + 1, names.get(i), i % 3 == 0 ? "Defense" : "Forward", 19 + i));
            }
            skaters = List.copyOf(roster);
        }
        Set<Long> skaterIds() {
            List<Member> fullRoster = new ArrayList<>(skaters.stream().map(p -> new Member(p.id(), false)).toList());
            fullRoster.add(new Member(100L * (ordinal() + 1) + 90, true));
            return Attendance.skaters(fullRoster);
        }
        List<Member> confirmed(int game) {
            return this == HERONS && game == 1 ? List.of(new Member(351, false)) : List.of();
        }
    }

    enum Persona {
        HOME_PLAYER("Herons player", Team.HERONS, 0, false),
        AWAY_PLAYER("Otters player", Team.OTTERS, 0, false),
        HOME_GM("Herons GM", Team.HERONS, 7, true),
        AWAY_GM("Otters GM", Team.OTTERS, 7, true);
        final String role, name;
        final Team team;
        final boolean gm;
        private final long account;
        /** A GM is a rostered player with one more permission, as on the real site. */
        Persona(String role, Team team, int rosterIndex, boolean gm) {
            Person person = team.skaters.get(rosterIndex);
            this.role = role; this.name = person.name(); this.team = team; this.gm = gm; this.account = person.id();
        }
        long account() { return account; }
        static Persona gmOf(Team team) { return team == Team.HERONS ? HOME_GM : AWAY_GM; }
    }

    /** Emails stay in the local snapshot. Nothing is ever sent. */
    record Email(String subject, String body) {}

    private final Path dir, snapshot;
    private final FileChannel lockChannel;
    private final FileLock lock;
    private final Clock clock;
    private Properties data;
    DemoStore(Path dir, Clock clock) throws IOException {
        this.clock = clock;
        this.dir = Files.createDirectories(dir);
        snapshot = dir.resolve("attendance.properties");
        lockChannel = FileChannel.open(dir.resolve("attendance.lock"), CREATE, WRITE);
        lock = lockChannel.tryLock();
        if (lock == null) throw new IOException("Another attendance demo already uses this data directory");
        if (Files.exists(snapshot)) {
            data = new Properties();
            try (var in = Files.newInputStream(snapshot)) { data.load(in); }
            if (!"1".equals(data.getProperty("schema"))) throw new IOException("Unknown attendance demo data format");
            // Migrate only a known attendance value. Other snapshot properties remain intact.
            boolean migrated = false;
            for (String key : data.stringPropertyNames()) {
                if (key.matches("rsvp\\.[12]\\.(HERONS|OTTERS)\\.[1-9][0-9]*") && Attendance.storedReply(data.getProperty(key)).isEmpty()) {
                    data.remove(key);
                    migrated = true;
                }
            }
            for (int game = 1; game <= 2; game++) start(game);
            if (migrated) persist(data);
        } else persist(seed());
    }

    private Properties seed() {
        Properties p = new Properties();
        p.setProperty("schema", "1");
        var first = now().atZone(ZONE).with(TemporalAdjusters.next(DayOfWeek.SATURDAY))
                .withHour(19).withMinute(0).withSecond(0).withNano(0);
        p.setProperty("game.1", first.toInstant().toString());
        p.setProperty("game.2", first.plusWeeks(1).toInstant().toString());
        for (Team team : Team.values()) {
            for (int i = 1; i <= (team == Team.HERONS ? 5 : 7); i++)
                p.setProperty(key(1, team, team.skaters.get(i).id()), Rsvp.GOING.name());
        }
        p.setProperty(key(1, Team.HERONS, Team.HERONS.skaters.get(6).id()), Rsvp.OUT.name());
        return p;
    }

    Instant now() { return clock.instant(); }

    synchronized Instant start(int game) {
        if (game < 1 || game > 2) throw new IllegalArgumentException("Unknown game");
        return Instant.parse(data.getProperty("game." + game));
    }

    static String key(int game, Team team, long id) { return "rsvp." + game + "." + team + "." + id; }

    synchronized Map<Long, Rsvp> responses(int game, Team team) {
        Map<Long, Rsvp> result = new HashMap<>();
        String prefix = "rsvp." + game + "." + team + ".";
        for (String key : data.stringPropertyNames()) {
            if (key.startsWith(prefix))
                result.put(Long.parseLong(key.substring(prefix.length())), Rsvp.valueOf(data.getProperty(key)));
        }
        return Map.copyOf(result);
    }

    synchronized void reply(int game, Persona actor, long skater, Rsvp choice) throws IOException {
        Instant puckDrop = start(game), now = now();
        // A player may submit a tab left open at puck drop. Return them to the closed game with their saved reply.
        if (!now.isBefore(puckDrop)) return;
        var old = responses(game, actor.team);
        var updated = Attendance.replyFor(actor.team.skaterIds(), old, actor.account(), actor.gm, skater, choice, puckDrop, now);
        if (old == updated) return;
        Properties next = new Properties();
        next.putAll(data);
        next.setProperty(key(game, actor.team, skater), choice.name());
        if (Attendance.alertsGm(old.get(skater), choice, actor.gm, puckDrop, now)) {
            int going = Attendance.going(actor.team.skaterIds(), updated, actor.team.confirmed(game));
            email(next, Persona.gmOf(actor.team).account(), actor.name + " is out for " + GamePage.when(puckDrop),
                    actor.name + " changed to Out at " + GamePage.TIME.format(now) + ". " + actor.team.name + " now have "
                            + going + " going. The target is " + Attendance.REQUIRED_SKATERS + ".");
        }
        persist(next);
    }

    /** Safe to call as often as you like. Each skater gets at most one reminder for a scheduled start. */
    synchronized void sendReminders() throws IOException {
        Properties next = new Properties();
        next.putAll(data);
        for (int game = 1; game <= 2; game++) {
            Instant puckDrop = start(game);
            for (Team team : Team.values()) {
                Set<Long> reminded = new HashSet<>();
                for (long id : team.skaterIds())
                    if (puckDrop.toString().equals(data.getProperty(reminderKey(game, team, id)))) reminded.add(id);
                for (long id : Attendance.needReminder(team.skaterIds(), responses(game, team), reminded, puckDrop, now(), ZONE)) {
                    next.setProperty(reminderKey(game, team, id), puckDrop.toString());
                    email(next, id, "Are you playing " + GamePage.when(puckDrop) + "?",
                            "You have not answered for " + team.name + " yet. Open the game and tap Going or Out.");
                }
            }
        }
        if (!next.equals(data)) persist(next);
    }

    private static String reminderKey(int game, Team team, long id) { return "reminder." + game + "." + team + "." + id; }

    private static void email(Properties p, long to, String subject, String body) {
        int n = 1;
        while (p.containsKey("email." + to + "." + n + ".subject")) n++;
        p.setProperty("email." + to + "." + n + ".subject", subject);
        p.setProperty("email." + to + "." + n + ".body", body);
    }

    /** One account's emails, newest first. */
    synchronized List<Email> emails(long account) {
        List<Email> emails = new ArrayList<>();
        String prefix = "email." + account + ".";
        for (int n = 1; data.containsKey(prefix + n + ".subject"); n++)
            emails.add(0, new Email(data.getProperty(prefix + n + ".subject"), data.getProperty(prefix + n + ".body")));
        return emails;
    }

    private void persist(Properties next) throws IOException {
        Path temp = Files.createTempFile(dir, "attendance-", ".pending");
        try {
            try (OutputStream out = Files.newOutputStream(temp)) { next.store(out, "Synthetic OBHL attendance demo"); }
            try (var file = FileChannel.open(temp, WRITE)) { file.force(true); }
            Files.move(temp, snapshot, ATOMIC_MOVE, REPLACE_EXISTING);
            data = next;
        } finally { Files.deleteIfExists(temp); }
    }

    @Override public void close() throws IOException { lock.release(); lockChannel.close(); }
}
