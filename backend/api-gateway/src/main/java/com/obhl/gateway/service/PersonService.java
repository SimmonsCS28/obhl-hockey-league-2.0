package com.obhl.gateway.service;

import java.sql.SQLException;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;

import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import lombok.RequiredArgsConstructor;

/**
 * One record per person (migration 088). People are recognised by email, so somebody who comes back
 * with a new address used to become a second person, with their seasons and stats split in two. This
 * finds those pairs, joins them, and keeps old addresses leading to the right person.
 */
@Service
@RequiredArgsConstructor
public class PersonService {

    /** The state of a refusal our own database functions raise. Everything else is a fault, not an answer. */
    private static final String RAISED = "P0001";

    private final JdbcTemplate jdbc;

    /** A season somebody was on the player list of. The team is null when they were never placed. */
    public record Played(String season, String team, boolean goalie) {}

    /** One of two records that may be the same person, with what an admin needs to tell. */
    public record Side(long personId, String firstName, String lastName, String email, boolean hasAccount,
            String lastSignIn, List<Played> seasons, int goals, int assists, int inNet, int refereed, int scorekept,
            List<String> staffRoles, String newestSeasonStart) {}

    /** {@code suggested} is the record to keep: the sign-in that is used, or else the latest sign-up. */
    public record Pair(Side a, Side b, long suggested) {}

    /** Somebody on the player list of a current season who cannot sign in yet. */
    public record WithoutAccount(long personId, String firstName, String lastName, String email, String season) {}

    /** Whose address it is, when it belongs to a record without an account. */
    public record Owner(long personId, String name, String seasons, boolean canBeSame) {}

    /** Every pair with one name and no season in common that nobody has answered yet. */
    @Transactional(readOnly = true)
    public List<Pair> possiblySame() {
        List<long[]> ids = jdbc.query("SELECT person_a,person_b FROM possible_same_people",
                (rs, n) -> new long[] {rs.getLong(1), rs.getLong(2)});
        Map<Long, Side> sides = new HashMap<>();
        for (long[] pair : ids) {
            for (long id : pair) {
                sides.computeIfAbsent(id, this::side);
            }
        }
        return ids.stream()
                .map(pair -> pairOf(sides.get(pair[0]), sides.get(pair[1])))
                .sorted(Comparator.comparing((Pair p) -> plain(p.a().lastName())).thenComparing(p -> plain(p.a().firstName())))
                .toList();
    }

    static Pair pairOf(Side a, Side b) {
        Comparator<Side> use = Comparator
                .comparing(Side::lastSignIn, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(Side::newestSeasonStart, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(Side::hasAccount);
        return new Pair(a, b, use.compare(a, b) >= 0 ? a.personId() : b.personId());
    }

    private static String plain(String name) {
        return name == null ? "" : name.trim().toLowerCase();
    }

    private Side side(long personId) {
        List<Played> seasons = jdbc.query("""
                SELECT s.name,t.name,r.position='G' FROM players r JOIN seasons s ON s.id=r.season_id
                LEFT JOIN teams t ON t.id=r.team_id WHERE r.person_id=? ORDER BY s.start_date DESC,s.id DESC
                """, (rs, n) -> new Played(rs.getString(1), rs.getString(2), rs.getBoolean(3)), personId);
        return jdbc.queryForObject("""
                SELECT coalesce(nullif(trim(p.first_name),''),u.first_name),coalesce(nullif(trim(p.last_name),''),u.last_name),
                    coalesce(u.email,p.email_lower),coalesce(u.is_active,false),to_char(u.last_login,'YYYY-MM-DD'),
                    (SELECT count(*) FROM game_events e JOIN players r ON r.id=e.player_id WHERE r.person_id=p.id AND lower(e.event_type)='goal'),
                    (SELECT count(*) FROM game_events e JOIN players r ON r.id IN (e.assist1_player_id,e.assist2_player_id)
                        WHERE r.person_id=p.id AND lower(e.event_type)='goal'),
                    (SELECT count(*) FROM games g WHERE u.id IN (g.goalie1_id,g.goalie2_id) AND g.status='completed'),
                    (SELECT count(*) FROM games g WHERE u.id IN (g.referee1_id,g.referee2_id) AND g.status='completed'),
                    (SELECT count(*) FROM games g WHERE u.id=g.scorekeeper_id AND g.status='completed'),
                    ARRAY(SELECT DISTINCT role_code FROM league_roles WHERE person_id=p.id ORDER BY role_code)::text[],
                    (SELECT to_char(max(s.start_date),'YYYY-MM-DD') FROM players r JOIN seasons s ON s.id=r.season_id WHERE r.person_id=p.id)
                FROM people p LEFT JOIN users u ON u.id=p.user_id WHERE p.id=?
                """, (rs, n) -> new Side(personId, rs.getString(1), rs.getString(2), rs.getString(3), rs.getBoolean(4),
                        rs.getString(5), seasons, rs.getInt(6), rs.getInt(7), rs.getInt(8), rs.getInt(9), rs.getInt(10),
                        List.of((String[]) rs.getArray(11).getArray()), rs.getString(12)), personId);
    }

    /** Makes one person of the two. The kept one's email and sign-in stay. There is no undo. */
    @Transactional
    public void join(long keep, long joined, String actor) {
        try {
            jdbc.query("SELECT obhl_join_people(?,?,(SELECT id FROM users WHERE username=?))", rs -> { }, keep, joined, actor);
        } catch (DataAccessException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, reason(e), e);
        }
    }

    /** Remembers that these two only share a name, so nobody is asked about them again. */
    @Transactional
    public void notSame(long one, long other, String actor) {
        if (one == other) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose two different people");
        }
        jdbc.update("""
                INSERT INTO people_not_same(person_a,person_b,decided_by)
                SELECT a.id,b.id,(SELECT id FROM users WHERE username=?) FROM people a,people b WHERE a.id=? AND b.id=?
                ON CONFLICT DO NOTHING
                """, actor, Math.min(one, other), Math.max(one, other));
    }

    /** Somebody said this address belongs to this person, so a sign-up with it finds them from now on. */
    @Transactional
    public void alsoUses(long personId, String email) {
        Integer known = jdbc.queryForObject("SELECT count(*) FROM people WHERE id=?", Integer.class, personId);
        if (known == null || known == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "That person is not there any more");
        }
        jdbc.query("SELECT obhl_same_person(?,?)", rs -> { }, personId, email);
    }

    /**
     * The address the site uses for whoever signed up with this one: the same address, unless it is
     * one they used before.
     */
    @Transactional(readOnly = true)
    public String currentEmail(String email, String firstName, String lastName) {
        return jdbc.queryForList("""
                SELECT coalesce(u.email,p.email_lower) FROM people p LEFT JOIN users u ON u.id=p.user_id
                WHERE p.id=obhl_person_for(?,?,?) AND p.email_lower<>lower(trim(?))
                """, String.class, email, firstName, lastName, email).stream().findFirst().orElse(email);
    }

    /** True when an account already belongs to whoever used this address, now or before. */
    @Transactional(readOnly = true)
    public boolean hasAccount(String email, String firstName, String lastName) {
        return Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT EXISTS (SELECT FROM people WHERE id=obhl_person_for(?,?,?) AND user_id IS NOT NULL)",
                Boolean.class, email, firstName, lastName));
    }

    /** The person behind an account. */
    @Transactional(readOnly = true)
    public Optional<Long> personOf(long userId) {
        return jdbc.queryForList("SELECT id FROM people WHERE user_id=?", Long.class, userId).stream().findFirst();
    }

    /** Another person's record that holds this address, when an account wants to use it. */
    @Transactional(readOnly = true)
    public Optional<Owner> otherOwner(String email, long userId) {
        return jdbc.query("""
                SELECT p.id,trim(concat_ws(' ',p.first_name,p.last_name)),
                    (SELECT string_agg(s.name,', ' ORDER BY s.start_date DESC) FROM players r JOIN seasons s ON s.id=r.season_id WHERE r.person_id=p.id),
                    obhl_plain_name(p.first_name,p.last_name)=obhl_plain_name(m.first_name,m.last_name)
                        AND NOT EXISTS (SELECT FROM players x JOIN players y ON y.season_id=x.season_id WHERE x.person_id=p.id AND y.person_id=m.id)
                FROM people p JOIN people m ON m.user_id=? WHERE p.email_lower=lower(trim(?)) AND p.id<>m.id
                """, (rs, n) -> new Owner(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getBoolean(4)), userId, email)
                .stream().findFirst();
    }

    /**
     * Players in a current or coming season who have no account. Finished seasons are left out: that
     * history goes back years, and most of those people do not play here any more. So are the made-up
     * addresses the tournament draft gives to people who signed up on paper.
     */
    @Transactional(readOnly = true)
    public List<WithoutAccount> withoutAccount() {
        return jdbc.query("""
                SELECT * FROM (
                    SELECT DISTINCT ON (p.id) p.id,trim(r.first_name),trim(r.last_name) AS last_name,lower(trim(r.email)),s.name,s.start_date
                    FROM people p JOIN players r ON r.person_id=p.id JOIN seasons s ON s.id=r.season_id
                    WHERE p.user_id IS NULL AND r.is_active AND s.status NOT IN ('completed','cancelled')
                      AND nullif(trim(r.email),'') IS NOT NULL AND lower(trim(r.email)) NOT LIKE '%.invalid'
                      AND NOT EXISTS (SELECT FROM users u WHERE lower(trim(r.email)) IN (lower(u.email),lower(u.username)))
                    ORDER BY p.id,s.start_date DESC,s.id DESC) found
                ORDER BY start_date DESC,name,lower(last_name)
                """, (rs, n) -> new WithoutAccount(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5)));
    }

    /** The unanswered pairs that involve any of these people. */
    @Transactional(readOnly = true)
    public List<Pair> possiblySameAs(Set<Long> people) {
        return possiblySame().stream()
                .filter(pair -> people.contains(pair.a().personId()) || people.contains(pair.b().personId())).toList();
    }

    /** Somebody the site knows under this name, for a goalie file with an address nobody has used. */
    public record SameName(long personId, String email, Integer rating, String lastSeason) {}

    @Transactional(readOnly = true)
    public Optional<SameName> sameName(String firstName, String lastName, String email, Long seasonId, Set<String> alsoInFile) {
        return jdbc.query("""
                SELECT p.id,coalesce(u.email,p.email_lower),
                    (SELECT r.skill_rating FROM players r JOIN seasons s ON s.id=r.season_id WHERE r.person_id=p.id AND r.skill_rating>0
                        ORDER BY s.start_date DESC,s.id DESC LIMIT 1),
                    (SELECT s.name FROM players r JOIN seasons s ON s.id=r.season_id WHERE r.person_id=p.id ORDER BY s.start_date DESC,s.id DESC LIMIT 1)
                FROM people p LEFT JOIN users u ON u.id=p.user_id
                WHERE obhl_plain_name(p.first_name,p.last_name)=obhl_plain_name(?,?) AND obhl_plain_name(?,?)<>''
                  AND p.email_lower IS DISTINCT FROM lower(trim(?))
                  AND NOT EXISTS (SELECT FROM players r WHERE r.person_id=p.id AND r.season_id=?)
                  AND (coalesce(u.is_active,false) OR EXISTS (SELECT FROM players r WHERE r.person_id=p.id))
                ORDER BY u.last_login DESC NULLS LAST,p.id
                """, (rs, n) -> new SameName(rs.getLong(1), rs.getString(2), (Integer) rs.getObject(3), rs.getString(4)),
                firstName, lastName, firstName, lastName, email, seasonId).stream()
                .filter(found -> !alsoInFile.contains(plain(found.email()))).findFirst();
    }

    /** What the database said, in words, for a refusal it was written to give. */
    public static String reason(Throwable error) {
        return Stream.iterate(error, e -> e != null, Throwable::getCause)
                .filter(SQLException.class::isInstance).map(SQLException.class::cast)
                .filter(e -> RAISED.equals(e.getSQLState()))
                .map(e -> e.getMessage().lines().findFirst().orElse("").replaceFirst("^ERROR: ", "")).findFirst()
                .orElse("That could not be saved. Nothing was changed.");
    }

    static Set<Long> ids(List<WithoutAccount> people) {
        return people.stream().map(WithoutAccount::personId).collect(Collectors.toSet());
    }
}
