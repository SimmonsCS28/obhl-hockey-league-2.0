package com.obhl.league.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.obhl.league.dto.DraftPlayerDTO;

import lombok.RequiredArgsConstructor;

/**
 * Leads a sign-up to the person the site already knows, whatever address they used this time
 * (migration 088). Without this a new email makes a new person, and their history is split.
 */
@Component
@RequiredArgsConstructor
public class KnownPeople {

    private final JdbcTemplate jdbc;

    /** The address the site uses for whoever signed up with this one. The same one, for somebody new. */
    @Transactional(readOnly = true)
    public String currentEmail(String email, String firstName, String lastName) {
        if (email == null || email.isBlank()) {
            return email;
        }
        return jdbc.queryForList("""
                SELECT coalesce(u.email,p.email_lower) FROM people p LEFT JOIN users u ON u.id=p.user_id
                 WHERE p.id=obhl_person_for(?,?,?) AND p.email_lower<>lower(trim(?))
                """, String.class, email, firstName, lastName, email).stream().findFirst().orElse(email);
    }

    /**
     * The address to save a drafted player under. When draft setup was told they are the same person
     * as somebody here, that is recorded first. In its own transaction, because the player is then
     * saved by another service, which has to see it.
     *
     * <p>The name has to match as well: the answer was about two people with one name, and a saved
     * draft comes from a browser.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public String settle(DraftPlayerDTO player) {
        if (player.getSamePersonEmail() != null || player.getDbId() != null) {
            jdbc.query("""
                    SELECT obhl_same_person(p.id,?) FROM people p
                     WHERE p.id=coalesce((SELECT k.id FROM people k WHERE k.email_lower=lower(trim(?))),
                                         (SELECT r.person_id FROM players r WHERE r.id=?))
                       AND (obhl_plain_name(p.first_name,p.last_name)=obhl_plain_name(?,?)
                         OR EXISTS (SELECT FROM players r WHERE r.person_id=p.id
                                     AND obhl_plain_name(r.first_name,r.last_name)=obhl_plain_name(?,?)))
                    """, rs -> { }, player.getEmail(), player.getSamePersonEmail(), player.getDbId(),
                    player.getFirstName(), player.getLastName(), player.getFirstName(), player.getLastName());
        }
        return currentEmail(player.getEmail(), player.getFirstName(), player.getLastName());
    }
}
