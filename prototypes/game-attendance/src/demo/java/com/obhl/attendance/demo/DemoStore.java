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
        // Saved replies and local mail use account IDs. 108 and 208 belong to former skaters.
        HERONS("Herons", 190,
                new Person(101, "Avery Park", "Defense", 19), new Person(102, "Lee Rowan", "Forward", 20),
                new Person(103, "Kai Lin", "Forward", 21), new Person(104, "Sage Lane", "Defense", 22),
                new Person(105, "Parker Bell", "Forward", 23), new Person(106, "Jo Tanner", "Forward", 24),
                new Person(107, "Jules Ash", "Defense", 25), new Person(109, "Casey Bell", "Forward", 26)),
        OTTERS("Otters", 290,
                new Person(201, "Rowan Cole", "Defense", 19), new Person(202, "Jamie Marsh", "Forward", 20),
                new Person(203, "Dana Lake", "Forward", 21), new Person(204, "Reese Oak", "Defense", 22),
                new Person(205, "Quinn Stone", "Forward", 23), new Person(206, "Taylor Sage", "Forward", 24),
                new Person(207, "Rory Chen", "Defense", 25), new Person(209, "Morgan Lane", "Forward", 26));
        final String name;
        final List<Person> skaters;
        final long goalieId;
        Team(String name, long goalieId, Person... skaters) {
            this.name = name;
            this.goalieId = goalieId;
            this.skaters = List.of(skaters);
        }
        Set<Long> skaterIds() {
            List<Member> fullRoster = new ArrayList<>(skaters.stream().map(p -> new Member(p.id(), false)).toList());
            fullRoster.add(new Member(goalieId, true));
            return Attendance.skaters(fullRoster);
        }
        List<Member> confirmed(int game) {
            return this == HERONS && game == 1 ? List.of(new Member(351, false)) : List.of();
        }
    }

    enum Persona {
        HOME_PLAYER("Herons player", Team.HERONS, 101, false),
        AWAY_PLAYER("Otters player", Team.OTTERS, 201, false),
        HOME_GM("Herons GM", Team.HERONS, 109, true),
        AWAY_GM("Otters GM", Team.OTTERS, 209, true);
        final String role, name;
        final Team team;
        final boolean gm;
        private final long account;
        /** A GM is a rostered player with one more permission, as on the real site. */
        Persona(String role, Team team, long accountId, boolean gm) {
            Person person = team.skaters.stream().filter(p -> p.id() == accountId).findFirst().orElseThrow();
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
        for (long skater : new long[]{102, 103, 104, 105, 106})
            p.setProperty(key(1, Team.HERONS, skater), Rsvp.GOING.name());
        for (long skater : new long[]{202, 203, 204, 205, 206, 207, 209})
            p.setProperty(key(1, Team.OTTERS, skater), Rsvp.GOING.name());
        p.setProperty(key(1, Team.HERONS, 107), Rsvp.OUT.name());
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

    /** Throws Attendance.GameStarted, and saves nothing, when a tab left open at puck drop submits a change. */
    synchronized void reply(int game, Persona actor, long skater, Rsvp choice) throws IOException {
        Instant puckDrop = start(game), now = now();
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
