package com.obhl.league.service;

import java.sql.Date;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import lombok.RequiredArgsConstructor;

/**
 * Ages from what people put on their own profile, for anyone the registration file gave none for.
 * The same rule as the player card: the profile's birth date, else one on any season's player row.
 * Only the age leaves here.
 */
@Component
@RequiredArgsConstructor
public class ProfileAges {

    private final JdbcTemplate jdbc;

    /** SQL for the birth date on file for whoever has the email in {@code email}, or null. An empty email is nobody. */
    static String bornFor(String email) {
        return """
                (CASE WHEN coalesce(%1$s,'')<>'' THEN coalesce(
                    (SELECT pp.birth_date FROM player_profiles pp WHERE pp.email_lower=lower(%1$s)),
                    (SELECT max(p.birth_date) FROM players p WHERE lower(p.email)=lower(%1$s))) END)""".formatted(email);
    }

    /** The age for a birth date out of the database, or null. */
    static Integer ageOf(Date born) {
        return born == null ? null : Ages.of(born.toLocalDate().toString(), null, Ages.today());
    }

    /** Fills in {@code age} on every row that has none, from that email's profile. */
    public void fillIn(List<Map<String, Object>> rows) {
        List<String> emails = rows.stream()
                .filter(row -> row.get("age") == null)
                .map(row -> Objects.toString(row.get("email"), "").trim().toLowerCase())
                .filter(email -> !email.isEmpty())
                .distinct().toList();
        if (emails.isEmpty()) {
            return;
        }
        Map<String, LocalDate> born = new HashMap<>();
        jdbc.query("SELECT e, " + bornFor("e") + " FROM unnest(?) AS e",
                ps -> ps.setArray(1, ps.getConnection().createArrayOf("text", emails.toArray())),
                rs -> {
                    Date date = rs.getDate(2);
                    if (date != null) {
                        born.put(rs.getString(1), date.toLocalDate());
                    }
                });
        for (Map<String, Object> row : rows) {
            LocalDate date = born.get(Objects.toString(row.get("email"), "").trim().toLowerCase());
            if (row.get("age") == null && date != null) {
                row.put("age", Ages.of(date.toString(), null, Ages.today()));
            }
        }
    }
}
