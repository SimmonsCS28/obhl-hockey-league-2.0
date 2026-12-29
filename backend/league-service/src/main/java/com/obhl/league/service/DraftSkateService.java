package com.obhl.league.service;

import java.security.SecureRandom;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.BiPredicate;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import lombok.RequiredArgsConstructor;

/**
 * The draft skate: who is new to the league, what they wear on the ice, and what each GM thinks of
 * them. It ends when the league's next draft is finalized.
 *
 * <p>A commissioner's calls name the skate, and the api-gateway has checked that it is theirs. A
 * GM's calls carry a token and nothing else. GMs only get a role when the draft is finalized, so at
 * the skate nothing on the site can tell who they are.
 */
@Service
@RequiredArgsConstructor
public class DraftSkateService {

    private final JdbcTemplate jdbc;

    private static final SecureRandom RANDOM = new SecureRandom();
    /** More pages than any league has GMs. The link is open to whoever has it, so there is an end to it. */
    static final int MAX_GMS = 40;
    /** The same reason: anybody with the link can add players, so there is an end to that too. */
    static final int MAX_ADDED = 40;

    /**
     * {@code average} is rounded to a whole number, and empty for somebody nobody rated or who was not there.
     * {@code addedBy} is the GM who added them at the rink, and empty for everybody from the file.
     * {@code age} is from the registration file, and empty when it gave none.
     */
    public record Rookie(Long id, String firstName, String lastName, String email, String position,
            String jerseyColor, String jerseyNumber, boolean absent, int ratings, Integer average, String addedBy,
            Integer age) {}

    public record Gm(Long id, String name, String token, int rated, Instant finalizedAt) {}

    public record Skate(Long id, String fileName, String joinToken, List<Rookie> rookies, List<Gm> gms) {}

    /** {@code missing} is how many were on the sheet already and are not in this file. They stay on it. */
    public record Upload(Skate skate, int added, int missing) {}

    /** Anything left out stays as it is. An empty jersey clears it. */
    public record RookieEdit(String jerseyColor, String jerseyNumber, Boolean absent) {}

    /** What one GM sees. No email, no other GM and no average. */
    public record SheetRookie(Long id, String firstName, String lastName, String position, String jerseyColor,
            String jerseyNumber, boolean absent, Integer rating, String addedBy, Integer age) {}

    /** Somebody a GM saw at the skate who is not on the sheet. Everything is needed to tell them apart on the ice. */
    public record NewSkater(String firstName, String lastName, String position, String jerseyColor, String jerseyNumber) {}

    static final List<String> SKATER_POSITIONS = List.of("Forward", "Defense");

    public record Sheet(String league, String gmName, Instant finalizedAt, List<SheetRookie> rookies) {}

    // ===== The commissioner =====

    /** The skate whose ratings the league's next draft will use, or null. */
    @Transactional(readOnly = true)
    public Skate current(long leagueId) {
        return jdbc.queryForList("SELECT id FROM draft_skates WHERE league_definition_id=? AND status='open'",
                Long.class, leagueId).stream().findFirst().map(this::skate).orElse(null);
    }

    /**
     * Puts a registration file's new players on the sheet, and starts the skate when there is none.
     * A newer file adds people and corrects names and positions. It never takes anybody off, because
     * their ratings would go with them.
     */
    @Transactional
    public Upload addFile(long leagueId, String fileName, List<Map<String, Object>> newPlayers) {
        if (newPlayers.isEmpty()) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST,
                    "Nobody in this file answered Yes to \u201cNew to the league?\u201d.");
        }
        // Held to the end, so two uploads at once cannot both start a skate or add somebody twice.
        jdbc.queryForList("SELECT id FROM league_definitions WHERE id=? FOR NO KEY UPDATE", Long.class, leagueId);
        Skate open = current(leagueId);
        Long skateId = open != null ? open.id() : jdbc.queryForObject(
                "INSERT INTO draft_skates(league_definition_id,file_name,join_token) VALUES(?,?,?) RETURNING id",
                Long.class, leagueId, fileName, newToken());

        List<Rookie> left = new ArrayList<>(open == null ? List.of() : open.rookies());
        // Somebody who signed up twice is one skater. Without an email there is no telling.
        Set<String> seen = new HashSet<>();
        List<Map<String, Object>> toAdd = new ArrayList<>(newPlayers);
        toAdd.removeIf(row -> !text(row, "email").isEmpty()
                && !seen.add((text(row, "email") + " " + text(row, "firstName") + " " + text(row, "lastName")).toLowerCase()));
        // Both first, because a family can share one email. Then either one, for somebody who has
        // since corrected the other.
        claim(toAdd, left, (row, r) -> sameEmail(row, r) && sameName(row, r));
        claim(toAdd, left, (row, r) -> sameName(row, r) && (r.email().isEmpty() || text(row, "email").isEmpty()));
        claim(toAdd, left, DraftSkateService::sameEmail);
        for (Map<String, Object> row : toAdd) {
            jdbc.update("INSERT INTO draft_skate_rookies(skate_id,first_name,last_name,email,position,age) VALUES(?,?,?,?,?,?)",
                    skateId, text(row, "firstName"), text(row, "lastName"), text(row, "email"), text(row, "position"),
                    age(row));
        }
        jdbc.update("UPDATE draft_skates SET file_name=? WHERE id=?", fileName, skateId);
        return new Upload(skate(skateId), toAdd.size(), left.size());
    }

    /** Takes out of both lists everybody who is in both, bringing their row up to date. */
    private void claim(List<Map<String, Object>> rows, List<Rookie> rookies, BiPredicate<Map<String, Object>, Rookie> same) {
        rows.removeIf(row -> {
            Rookie known = rookies.stream().filter(r -> same.test(row, r)).findFirst().orElse(null);
            if (known == null) {
                return false;
            }
            rookies.remove(known);
            // A newer file without ages keeps the ones from before.
            jdbc.update("UPDATE draft_skate_rookies SET first_name=?,last_name=?,email=?,position=?,age=coalesce(?,age) WHERE id=?",
                    text(row, "firstName"), text(row, "lastName"), text(row, "email"), text(row, "position"),
                    age(row), known.id());
            return true;
        });
    }

    private static boolean sameEmail(Map<String, Object> row, Rookie r) {
        return !r.email().isEmpty() && r.email().equals(text(row, "email"));
    }

    private static boolean sameName(Map<String, Object> row, Rookie r) {
        return (r.firstName() + " " + r.lastName()).equalsIgnoreCase(text(row, "firstName") + " " + text(row, "lastName"));
    }

    private static String text(Map<String, Object> row, String field) {
        return String.valueOf(row.getOrDefault(field, "")).trim();
    }

    /** The age from the registration file, else from their profile. */
    private static Integer age(Object fromFile, java.sql.Date born) {
        return fromFile instanceof Integer age ? age : ProfileAges.ageOf(born);
    }

    private static Integer age(Map<String, Object> row) {
        return row.get("age") instanceof Integer age ? age : null;
    }

    @Transactional
    public Skate editRookies(long skateId, Map<Long, RookieEdit> edits) {
        requireOpen(skateId);
        edits.forEach((id, edit) -> {
            String number = trimmed(edit.jerseyNumber());
            if (number != null && !number.matches("\\d{0,3}")) {
                throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "A jersey number is up to three digits.");
            }
            String color = trimmed(edit.jerseyColor());
            if (color != null && color.length() > 30) {
                throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "That jersey color is too long.");
            }
            jdbc.update("""
                    UPDATE draft_skate_rookies SET jersey_color=coalesce(?,jersey_color),
                           jersey_number=coalesce(?,jersey_number), absent=coalesce(?,absent)
                     WHERE id=? AND skate_id=?
                    """, color, number, edit.absent(), id, skateId);
        });
        return skate(skateId);
    }

    private static String trimmed(String value) {
        return value == null ? null : value.trim();
    }

    @Transactional
    public Skate removeRookie(long skateId, long rookieId) {
        requireOpen(skateId);
        jdbc.update("DELETE FROM draft_skate_rookies WHERE id=? AND skate_id=?", rookieId, skateId);
        return skate(skateId);
    }

    /** The old link stops working. GMs who already have a page keep it. */
    @Transactional
    public Skate replaceLink(long skateId) {
        requireOpen(skateId);
        jdbc.update("UPDATE draft_skates SET join_token=? WHERE id=?", newToken(), skateId);
        return skate(skateId);
    }

    @Transactional
    public Skate reopenGm(long skateId, long gmId) {
        requireOpen(skateId);
        jdbc.update("UPDATE draft_skate_gms SET finalized_at=NULL WHERE id=? AND skate_id=?", gmId, skateId);
        return skate(skateId);
    }

    /** For a page somebody made by mistake. Its ratings stop counting. */
    @Transactional
    public Skate removeGm(long skateId, long gmId) {
        requireOpen(skateId);
        jdbc.update("DELETE FROM draft_skate_gms WHERE id=? AND skate_id=?", gmId, skateId);
        return skate(skateId);
    }

    /** The rows stay, so it can be brought back by hand. Every link stops working. */
    @Transactional
    public void discard(long skateId) {
        requireOpen(skateId);
        jdbc.update("UPDATE draft_skates SET status='discarded' WHERE id=?", skateId);
    }

    /** The league has drafted, so what comes next is for the draft after that. */
    @Transactional
    public void closeAfterDraft(long seasonId) {
        jdbc.update("""
                UPDATE draft_skates k SET status='drafted', season_id=s.id FROM seasons s
                 WHERE s.id=? AND k.league_definition_id=s.league_definition_id AND k.status='open'
                """, seasonId);
    }

    /** SHARE lock: other edits go on side by side, but the skate cannot end half way through this one. */
    private void requireOpen(long skateId) {
        if (jdbc.queryForList("SELECT id FROM draft_skates WHERE id=? AND status='open' FOR SHARE", Long.class, skateId).isEmpty()) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "This draft skate is over. Reload the page.");
        }
    }

    /** Postgres rounds a half up, so 5 and 6 make 6. */
    private Skate skate(long id) {
        List<Rookie> rookies = jdbc.query("""
                SELECT r.id, r.first_name, r.last_name, r.email, r.position, r.jersey_color, r.jersey_number, r.absent,
                       count(x.rating), round(avg(x.rating))::int, coalesce(r.added_by, ''), r.age, %s
                  FROM draft_skate_rookies r LEFT JOIN draft_skate_ratings x ON x.rookie_id=r.id AND NOT r.absent
                 WHERE r.skate_id=? GROUP BY r.id ORDER BY lower(r.last_name), lower(r.first_name), r.id
                """.formatted(ProfileAges.bornFor("r.email")), (rs, n) -> new Rookie(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getString(7), rs.getBoolean(8), rs.getInt(9),
                        (Integer) rs.getObject(10), rs.getString(11), age(rs.getObject(12), rs.getDate(13))), id);
        List<Gm> gms = jdbc.query("""
                SELECT g.id, g.name, g.token, g.finalized_at,
                       (SELECT count(*) FROM draft_skate_ratings x JOIN draft_skate_rookies r ON r.id=x.rookie_id
                         WHERE x.gm_id=g.id AND NOT r.absent)
                  FROM draft_skate_gms g WHERE g.skate_id=? ORDER BY lower(g.name)
                """, (rs, n) -> new Gm(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getInt(5),
                        instant(rs.getObject(4, OffsetDateTime.class))), id);
        return jdbc.queryForObject("SELECT file_name, join_token FROM draft_skates WHERE id=?",
                (rs, n) -> new Skate(id, rs.getString(1), rs.getString(2), rookies, gms), id);
    }

    private static Instant instant(OffsetDateTime at) {
        return at == null ? null : at.toInstant();
    }

    // ===== A GM, with a link =====

    private record Page(long id, long skateId, String league, String name, Instant finalizedAt) {}

    /** Whose draft skate this link is for. */
    @Transactional(readOnly = true)
    public String leagueOf(String joinToken) {
        return jdbc.queryForList("""
                SELECT l.name FROM draft_skates k JOIN league_definitions l ON l.id=k.league_definition_id
                 WHERE k.join_token=? AND k.status='open'
                """, String.class, joinToken).stream().findFirst().orElseThrow(DraftSkateService::deadLink);
    }

    /** Gives a GM a page of their own, and returns the token that opens it. */
    @Transactional
    public String join(String joinToken, String typedName) {
        // Waits for another GM who is joining, so the count below cannot be passed by two at once.
        Long skateId = jdbc.queryForList("SELECT id FROM draft_skates WHERE join_token=? AND status='open' FOR UPDATE",
                Long.class, joinToken).stream().findFirst().orElseThrow(DraftSkateService::deadLink);
        String name = typedName == null ? "" : typedName.trim().replaceAll("\\s+", " ");
        if (name.length() < 2 || name.length() > 60) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Type your first and last name.");
        }
        Integer pages = jdbc.queryForObject("SELECT count(*) FROM draft_skate_gms WHERE skate_id=?", Integer.class, skateId);
        if (pages != null && pages >= MAX_GMS) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "This draft skate is full. Ask the commissioner to remove a page nobody uses.");
        }
        String token = newToken();
        if (jdbc.update("INSERT INTO draft_skate_gms(skate_id,name,token) VALUES(?,?,?) ON CONFLICT DO NOTHING",
                skateId, name, token) == 0) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, name + " already has a page. If that\u2019s you, open it on the"
                    + " phone you started with, or ask the commissioner for your own link.");
        }
        return token;
    }

    @Transactional(readOnly = true)
    public Sheet sheet(String token) {
        return sheet(page(token, false));
    }

    /** Saves some of a GM's ratings. An empty one takes the rating back. Somebody no longer on the sheet is skipped. */
    @Transactional
    public Sheet rate(String token, Map<Long, Integer> ratings) {
        Page page = page(token, true);
        if (page.finalizedAt() != null) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "Your ratings are finalized. Ask the commissioner to reopen them.");
        }
        ratings.forEach((rookieId, rating) -> {
            if (rating == null) {
                jdbc.update("DELETE FROM draft_skate_ratings WHERE gm_id=? AND rookie_id=?", page.id(), rookieId);
                return;
            }
            if (rating < 1 || rating > 10) {
                throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "A rating is from 1 to 10.");
            }
            jdbc.update("""
                    INSERT INTO draft_skate_ratings(gm_id,rookie_id,rating)
                    SELECT ?, r.id, ? FROM draft_skate_rookies r WHERE r.id=? AND r.skate_id=?
                    ON CONFLICT (gm_id,rookie_id) DO UPDATE SET rating=excluded.rating
                    """, page.id(), rating, rookieId, page.skateId());
        });
        return sheet(page);
    }

    @Transactional
    public Sheet finalizeSheet(String token) {
        Page page = page(token, true);
        jdbc.update("UPDATE draft_skate_gms SET finalized_at=now() WHERE id=? AND finalized_at IS NULL", page.id());
        return sheet(page(token, true));
    }

    /**
     * Puts somebody on the sheet who came to the skate without being on it, for every GM to rate.
     * They have no email, so the draft setup wizard finds them in the registration file by name.
     * A finalized page can still add somebody: it is the other GMs who rate them.
     */
    @Transactional
    public Sheet addSkater(String token, NewSkater skater) {
        // The skate first and on its own, so two GMs adding the same player wait for each other.
        Long skateId = jdbc.queryForList("""
                SELECT k.id FROM draft_skates k JOIN draft_skate_gms g ON g.skate_id=k.id
                 WHERE g.token=? AND k.status='open' FOR UPDATE OF k
                """, Long.class, token).stream().findFirst().orElseThrow(DraftSkateService::deadLink);
        Page page = page(token, false);
        String first = name(skater == null ? null : skater.firstName());
        String last = name(skater == null ? null : skater.lastName());
        if (first.isEmpty() || last.isEmpty() || first.length() > 40 || last.length() > 40) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Type the player\u2019s first and last name.");
        }
        String position = SKATER_POSITIONS.stream().filter(p -> p.equalsIgnoreCase(trimmed(skater.position())))
                .findFirst().orElseThrow(() -> new DraftRefusedException(HttpStatus.BAD_REQUEST, "Pick Forward or Defense."));
        String color = trimmed(skater.jerseyColor());
        String number = trimmed(skater.jerseyNumber());
        if (color == null || color.isEmpty() || color.length() > 30) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Pick the color of their jersey.");
        }
        if (number == null || !number.matches("\\d{1,3}")) {
            throw new DraftRefusedException(HttpStatus.BAD_REQUEST, "Type their jersey number, up to three digits.");
        }
        Skate skate = skate(skateId);
        skate.rookies().stream()
                .filter(r -> (r.firstName() + " " + r.lastName()).equalsIgnoreCase(first + " " + last))
                .findFirst().ifPresent(r -> {
                    throw new DraftRefusedException(HttpStatus.CONFLICT, r.firstName() + " " + r.lastName() + " is already on the sheet.");
                });
        skate.rookies().stream()
                .filter(r -> !r.absent() && color.equalsIgnoreCase(r.jerseyColor()) && number.equals(r.jerseyNumber()))
                .findFirst().ifPresent(r -> {
                    throw new DraftRefusedException(HttpStatus.CONFLICT,
                            r.jerseyColor() + " " + number + " is " + r.firstName() + " " + r.lastName() + "\u2019s jersey. Check the number.");
                });
        if (skate.rookies().stream().filter(r -> !r.addedBy().isEmpty()).count() >= MAX_ADDED) {
            throw new DraftRefusedException(HttpStatus.CONFLICT, "No more players can be added. Ask the commissioner.");
        }
        jdbc.update("""
                INSERT INTO draft_skate_rookies(skate_id,first_name,last_name,email,position,jersey_color,jersey_number,added_by)
                VALUES(?,?,?,'',?,?,?,?)
                """, skateId, first, last, position, color, number, page.name());
        return sheet(page);
    }

    private static String name(String typed) {
        return typed == null ? "" : typed.trim().replaceAll("\\s+", " ");
    }

    /** {@code toWrite} holds the page until the transaction ends, so a late rating cannot slip in after Finalize. */
    private Page page(String token, boolean toWrite) {
        return jdbc.query("""
                SELECT g.id, g.skate_id, l.name, g.name, g.finalized_at
                  FROM draft_skate_gms g JOIN draft_skates k ON k.id=g.skate_id
                  JOIN league_definitions l ON l.id=k.league_definition_id
                 WHERE g.token=? AND k.status='open'
                """ + (toWrite ? " FOR UPDATE OF g FOR SHARE OF k" : ""),
                (rs, n) -> new Page(rs.getLong(1), rs.getLong(2), rs.getString(3), rs.getString(4),
                        instant(rs.getObject(5, OffsetDateTime.class))), token)
                .stream().findFirst().orElseThrow(DraftSkateService::deadLink);
    }

    private Sheet sheet(Page page) {
        return new Sheet(page.league(), page.name(), page.finalizedAt(), jdbc.query("""
                SELECT r.id, r.first_name, r.last_name, r.position, r.jersey_color, r.jersey_number, r.absent, x.rating,
                       coalesce(r.added_by, ''), r.age, %s
                  FROM draft_skate_rookies r LEFT JOIN draft_skate_ratings x ON x.rookie_id=r.id AND x.gm_id=?
                 WHERE r.skate_id=? ORDER BY lower(r.last_name), lower(r.first_name), r.id
                """.formatted(ProfileAges.bornFor("r.email")), (rs, n) -> new SheetRookie(rs.getLong(1), rs.getString(2), rs.getString(3), rs.getString(4),
                        rs.getString(5), rs.getString(6), rs.getBoolean(7), (Integer) rs.getObject(8), rs.getString(9),
                        age(rs.getObject(10), rs.getDate(11))),
                page.id(), page.skateId()));
    }

    /** One answer for every reason, so a link that never existed looks the same as one that ended. */
    private static DraftRefusedException deadLink() {
        return new DraftRefusedException(HttpStatus.NOT_FOUND,
                "This link doesn\u2019t work. The draft skate may be over, or the link was replaced.");
    }

    private static String newToken() {
        byte[] raw = new byte[24];
        RANDOM.nextBytes(raw);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(raw);
    }
}
