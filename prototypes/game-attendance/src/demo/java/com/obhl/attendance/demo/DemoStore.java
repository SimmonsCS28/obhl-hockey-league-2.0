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
        HERONS("Herons", List.of("Avery Park", "Lee Rowan", "Kai Lin", "Sage Lane", "Parker Bell", "Jo Tanner", "Jules Ash", "Ash Ellis")),
        OTTERS("Otters", List.of("Rowan Cole", "Jamie Marsh", "Dana Lake", "Reese Oak", "Quinn Stone", "Taylor Sage", "Rory Chen", "Cameron Field"));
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
        HOME_PLAYER("Herons player", "Avery Park", Team.HERONS, false),
        AWAY_PLAYER("Otters player", "Rowan Cole", Team.OTTERS, false),
        HOME_GM("Herons GM", "Casey Bell", Team.HERONS, true),
        AWAY_GM("Otters GM", "Morgan Lane", Team.OTTERS, true);
        final String role, name;
        final Team team;
        final boolean gm;
        Persona(String role, String name, Team team, boolean gm) {
            this.role = role; this.name = name; this.team = team; this.gm = gm;
        }
        long account() {
            if (gm) throw new IllegalStateException("A GM cannot set a roster member's response");
            return team.skaters.get(0).id();
        }
    }

    private final Path dir, snapshot;
    private final FileChannel lockChannel;
    private final FileLock lock;
    private Properties data;
    DemoStore(Path dir) throws IOException {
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
            for (int game = 1; game <= 2; game++) {
                start(game);
                for (Team team : Team.values()) Attendance.validate(team.skaterIds(), responses(game, team));
            }
            if (migrated) persist(data);
        } else persist(seed());
    }

    private static Properties seed() {
        Properties p = new Properties();
        p.setProperty("schema", "1");
        var first = ZonedDateTime.now(ZONE).with(TemporalAdjusters.next(DayOfWeek.SATURDAY))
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

    synchronized void reply(int game, Persona actor, Rsvp choice, Instant now) throws IOException {
        long account = actor.account();
        Instant puckDrop = start(game);
        // A player may submit a tab left open at puck drop. Return them to the closed game with their saved reply.
        if (!now.isBefore(puckDrop)) return;
        var old = responses(game, actor.team);
        var updated = Attendance.reply(actor.team.skaterIds(), old, account, choice, puckDrop, now);
        if (old == updated) return;
        Properties next = new Properties();
        next.putAll(data);
        next.setProperty(key(game, actor.team, account), choice.name());
        persist(next);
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
