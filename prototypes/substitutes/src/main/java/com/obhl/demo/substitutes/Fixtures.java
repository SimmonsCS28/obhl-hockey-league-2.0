package com.obhl.demo.substitutes;

import com.obhl.gateway.substitutes.SubstituteWorkflow.Candidate;
import com.obhl.gateway.substitutes.SubstituteWorkflow.Kind;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

final class Fixtures {
    static final long GAME_ID = 140;
    static final long TEAM_ID = 40;
    static final int TARGET_RATING = 6;
    static final String LEAGUE = "C";

    record Person(String id, long account, String name, String role) {
        boolean gm() { return role.equals("home-gm") || role.equals("away-gm"); }
        boolean coordinator() { return role.equals("coordinator"); }
        Map<String, String> publicPersona() { return Map.of("id", id, "name", name, "role", role); }
    }
    record Entry(Person person, Kind kind, Integer rating, String league, boolean optedIn,
                 boolean conflict, String position) { }

    static final Person COORD = new Person("coord", 101, "Robin Ellis", "coordinator");
    static final Person HOME = new Person("home", 102, "Casey Bell", "home-gm");
    static final Person AWAY = new Person("away", 103, "Morgan Lane", "away-gm");
    static final Person SICK = new Person("sick", 104, "Lee Banks", "goalie");

    private static Entry candidate(String id, long account, String name, Kind kind, Integer rating,
                                   String league, boolean optedIn, boolean conflict, String position) {
        return new Entry(new Person(id, account, name, "sub"), kind, rating, league, optedIn, conflict, position);
    }

    static final List<Entry> POOL = List.of(
            candidate("taylor", 201, "Taylor Reed", Kind.GOALIE, 6, "D", true, false, "Goalie"),
            candidate("blake", 202, "Blake Chen", Kind.GOALIE, 6, "B", true, false, "Goalie"),
            candidate("jules", 203, "Jules West", Kind.GOALIE, 5, "C", true, false, "Goalie"),
            candidate("pat", 301, "Pat Miller", Kind.PLAYER, 6, "D", true, false, "Defense"),
            candidate("jamie", 302, "Jamie Flores", Kind.PLAYER, 6, "B", true, false, "Defense"),
            candidate("riley", 304, "Riley Hart", Kind.PLAYER, 6, "C", true, false, "Defense"),
            candidate("erin", 303, "Erin Cole", Kind.PLAYER, 5, "C", true, false, "Defense"),
            candidate("finley", 401, "Finley Gray", Kind.GOALIE, 6, "C", true, true, "Goalie"),
            candidate("sam", 402, "Sam Finch", Kind.PLAYER, 6, "C", false, false, "Defense"),
            candidate("chris", 403, "Chris Dale", Kind.PLAYER, 6, "C", true, false, "Forward"),
            new Entry(SICK, Kind.GOALIE, 6, "C", true, false, "Goalie")
    );

    static boolean eligible(Entry entry, Kind kind) {
        String required = kind == Kind.GOALIE ? "Goalie" : "Defense";
        return entry.kind == kind && entry.optedIn && !entry.conflict
                && !entry.person.equals(SICK) && required.equals(entry.position);
    }

    static List<Candidate> candidates(Kind kind) {
        return POOL.stream().filter(p -> p.kind == kind)
                .map(p -> new Candidate(p.person.account, p.rating, p.league, eligible(p, kind), p.conflict)).toList();
    }

    static final List<Person> HOME_ROSTER = roster("h", 500, List.of("Cam Young","Drew Green","Alex Shore","Harper Snow",
            "Sage Burke","Emery Glen","Devon Fox","Rowan Hill"));
    static final List<Person> AWAY_ROSTER = roster("a", 600, List.of("Ari Brooks","Hayden Vale","Jesse Wells","Shawn Hayes",
            "Parker Stone","Reese Day","Kelly Wood","Lynn Perry"));

    private static List<Person> roster(String prefix, int base, List<String> names) {
        List<Person> players = new ArrayList<>();
        for (int i = 0; i < names.size(); i++)
            players.add(new Person(prefix + (i+1), base+i+1, names.get(i), "skater"));
        return List.copyOf(players);
    }

    static List<Person> personas() {
        List<Person> result = new ArrayList<>(List.of(COORD, HOME, AWAY, SICK));
        POOL.stream().filter(p -> eligible(p, p.kind)).map(Entry::person).forEach(result::add);
        result.addAll(HOME_ROSTER);
        result.addAll(AWAY_ROSTER);
        return result;
    }

    static Optional<Person> lookup(String id) {
        return personas().stream().filter(p -> p.id.equals(id)).findFirst();
    }

    static Person byAccount(long id) {
        return personas().stream().filter(p -> p.account == id).findFirst().orElseThrow();
    }

    static String position(Kind kind) { return kind == Kind.GOALIE ? "Goalie" : "Defense"; }
    private Fixtures() { }
}
