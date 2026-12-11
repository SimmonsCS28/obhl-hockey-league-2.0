package com.obhl.demo.substitutes;

import static com.obhl.demo.substitutes.Fixtures.*;
import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class CoordinatorStoreTest {
    @TempDir Path data;
    private static final Instant START = Instant.parse("2026-12-13T02:15:00Z");
    private static final Clock CLOCK = Clock.fixed(START.minusSeconds(3600), ZoneOffset.UTC);
    private static final Duration WINDOW = Duration.ofMinutes(3);

    private static JsonNode view(CoordinatorStore store, Person actor) {
        return CoordinatorStore.JSON.valueToTree(store.view(actor));
    }
    private static long countType(JsonNode inbox, String type) {
        long n = 0;
        for (var m : inbox) if (m.path("type").asText().equals(type)) n++;
        return n;
    }

    @Test void passThenAcceptIsRecipientBoundAndSurvivesRestart() throws Exception {
        var taylor=lookup("taylor").orElseThrow();
        var blake=lookup("blake").orElseThrow();
        UUID second;
        try(var store=new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            store.apply(SICK,new CoordinatorStore.Command("open","goalie",null,null));
            UUID id=UUID.fromString(view(store,taylor).get("inbox").get(0).get("offerId").asText());
            assertThrows(SecurityException.class,()->store.apply(blake,new CoordinatorStore.Command("accept","goalie",null,id)));
            store.apply(taylor,new CoordinatorStore.Command("pass","goalie",null,id));
            second=UUID.fromString(view(store,blake).get("inbox").get(0).get("offerId").asText());
            assertTrue(store.mail(taylor,second).isEmpty());
        }
        try(var store=new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            store.tick();
            var answer=new CoordinatorStore.Command("accept","goalie",null,second);
            store.apply(blake,answer);
            store.apply(blake,answer);
            assertEquals("Blake Chen",view(store,COORD).get("game").get("goalie").asText());
            assertEquals(1,countType(view(store,COORD).get("inbox"),"filled"));
        }
    }

    @Test void backgroundExpiryEventuallyNotifiesCoordinatorOnce() throws Exception {
        try (var store = new CoordinatorStore(data, WINDOW, CLOCK, START)) {
            store.apply(SICK, new CoordinatorStore.Command("open","goalie",List.of(),null));
            assertEquals("Taylor Reed",view(store,COORD).path("workflow").path("offeredTo").asText());
        }
        for (int n=1; n<=4; n++) {
            try (var store = new CoordinatorStore(data, WINDOW, Clock.offset(CLOCK, WINDOW.multipliedBy(n)), START)) {
                store.tick();
                store.tick();
                if (n>=3) {
                    assertEquals("exhausted",view(store, COORD).path("workflow").path("status").asText());
                    assertEquals(1, countType(view(store, COORD).get("inbox"),"escalation"));
                }
            }
        }
    }
}
