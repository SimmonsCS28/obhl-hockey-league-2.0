package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.sql.SQLException;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.UncategorizedSQLException;

import com.obhl.gateway.service.PersonService.Side;

class PersonServiceTest {

    private static Side side(long id, boolean account, String lastSignIn, String newestSeason) {
        return new Side(id, "Pat", "Example", id + "@example.com", account, lastSignIn, List.of(), 0, 0, 0, 0, 0,
                List.of(), newestSeason);
    }

    private static long suggested(Side a, Side b) {
        long one = PersonService.pairOf(a, b).suggested();
        assertEquals(one, PersonService.pairOf(b, a).suggested(), "the order they come in must not matter");
        return one;
    }

    @Test
    void theSignInThatIsUsedIsKept() {
        assertEquals(2, suggested(side(1, true, null, "2026-09-10"), side(2, true, "2026-11-15", "2026-01-09")));
        assertEquals(2, suggested(side(1, true, "2026-05-01", null), side(2, true, "2026-11-15", null)));
    }

    @Test
    void otherwiseTheLatestSeasonAndThenAnyAccount() {
        assertEquals(2, suggested(side(1, true, null, "2026-06-04"), side(2, false, null, "2026-09-10")));
        assertEquals(1, suggested(side(1, true, null, "2026-06-04"), side(2, false, null, "2026-06-04")));
        assertEquals(1, suggested(side(1, true, null, "2026-06-04"), side(2, true, null, null)));
    }

    @Test
    void onlyOurOwnRefusalsAreShown() {
        assertEquals("Keep the one with the admin account", PersonService.reason(failure(
                "ERROR: Keep the one with the admin account\n  Where: PL/pgSQL function obhl_join_people", "P0001")));
        assertEquals("That could not be saved. Nothing was changed.", PersonService.reason(failure(
                "ERROR: duplicate key value violates unique constraint", "23505")));
    }

    private static UncategorizedSQLException failure(String message, String state) {
        return new UncategorizedSQLException("join", "SELECT 1", new SQLException(message, state));
    }
}
