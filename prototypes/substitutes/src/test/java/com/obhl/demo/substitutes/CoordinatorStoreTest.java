package com.obhl.demo.substitutes;

import static com.obhl.demo.substitutes.Fixtures.*;
import static org.junit.jupiter.api.Assertions.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import com.fasterxml.jackson.databind.node.ObjectNode;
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
    private static void act(CoordinatorStore store, Person actor, String action, String... candidates) throws Exception {
        store.apply(actor, new CoordinatorStore.Command(action,"player",List.of(candidates),null));
    }
    private static long countType(JsonNode inbox, String type) {
        long n = 0;
        for (var m : inbox) if (m.path("type").asText().equals(type)) n++;
        return n;
    }

    @Test void equalRatingInvitationsPrecedeTwoVotesAndSurviveRestart() throws Exception {
        UUID id;
        var pat = lookup("pat").orElseThrow();
        try (var store = new CoordinatorStore(data, WINDOW, CLOCK, START)) {
            act(store, AWAY, "open");
            assertEquals(0, countType(view(store, HOME).get("inbox"),"approval"));
            for (var eligible : List.of("pat","jamie","riley"))
                assertEquals(1,countType(view(store,lookup(eligible).orElseThrow()).get("inbox"),"interest"));
            assertTrue(view(store,lookup("erin").orElseThrow()).get("inbox").isEmpty());
            var mail = view(store,pat).get("inbox").get(0);
            id=UUID.fromString(mail.get("offerId").asText());
            assertTrue(mail.get("body").asText().contains("The Otters are gathering interest"));
            store.apply(pat,new CoordinatorStore.Command("interested","player",List.of(),id,"away",null,null));
            store.apply(AWAY,new CoordinatorStore.Command("approve","player",List.of("pat"),null,"away",null,null));
            assertTrue(view(store,AWAY).get("game").get("singleGameSubstitutes").isEmpty());
            assertTrue(store.mail(COORD,id).isEmpty());
        }
        try (var store = new CoordinatorStore(data, WINDOW, CLOCK, START.plusSeconds(86400))) {
            var approval=new CoordinatorStore.Command("approve","player",List.of("pat"),null,"away",null,null);
            store.apply(HOME,approval);
            store.apply(HOME,approval);
            assertEquals(1,countType(view(store,COORD).get("inbox"),"filled"));
            var game=view(store,AWAY).get("game");
            assertEquals("Otters",game.get("singleGameSubstitutes").get(0).get("team").asText());
            assertEquals(1,game.get("singleGameSubstitutes").size());
        }
    }

    @Test void forfeitRequiresOwnerConfirmationAndFreshHeadcount() throws Exception {
        try (var store = new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            var pat=lookup("pat").orElseThrow();
            var seventh=lookup("h7").orElseThrow();
            act(store,HOME,"open");
            var id=UUID.fromString(view(store,pat).path("inbox").get(0).get("offerId").asText());
            store.apply(pat,new CoordinatorStore.Command("interested","player",List.of(),id,"home",null,null));
            store.apply(AWAY,new CoordinatorStore.Command("deny","player",List.of("pat"),null,"home",null,null));
            assertTrue(view(store,HOME).path("game").get("outcome").isNull());
            var preview=new CoordinatorStore.Command("forfeit-preview","player",List.of("pat"),null,"home",null,null);
            assertThrows(SecurityException.class,()->store.apply(AWAY,preview));
            var reply=CoordinatorStore.JSON.valueToTree(store.apply(HOME,preview));
            var token=UUID.fromString(reply.path("forfeitPreview").get("token").asText());
            var field=new CoordinatorStore.Command("field-forfeit","player",List.of("pat"),null,"home",null,token);
            store.apply(seventh,new CoordinatorStore.Command("attendance","player",null,null,null,"going",null));
            assertThrows(IllegalStateException.class,()->store.apply(HOME,field));
            store.apply(seventh,new CoordinatorStore.Command("attendance","player",null,null,null,"out",null));
            store.apply(HOME,field);
            store.apply(HOME,field);
            var game=view(store,HOME).get("game");
            assertEquals("Otters",game.get("outcome").get("winner").asText());
            assertEquals(1,game.get("outcome").get("awayScore").asInt());
            assertEquals("forfeitAppearance",game.get("singleGameSubstitutes").get(0).get("status").asText());
            assertEquals(1,countType(view(store,COORD).get("inbox"),"forfeit"));
            store.apply(seventh,new CoordinatorStore.Command("attendance","player",null,null,null,"going",null));
            var updated=view(store,seventh);
            assertEquals("going",updated.path("attendance").path("myResponse").asText());
            assertEquals("Otters",updated.path("game").path("outcome").path("winner").asText());
        }
    }

    @Test void onlyGoingAndOutAreAcceptedAndTheGmSeesUnansweredUntilFirstReply() throws Exception {
        var skater=lookup("h7").orElseThrow();
        try(var store=new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            assertEquals("no-reply",view(store,skater).path("attendance").get("myResponse").asText());
            for(String invalid:List.of("undecided","maybe","no-reply","")) {
                var cmd=new CoordinatorStore.Command("attendance","player",null,null,null,invalid,null);
                assertThrows(IllegalArgumentException.class,()->store.apply(skater,cmd));
            }
            var going=new CoordinatorStore.Command("attendance","player",null,null,null,"going",null);
            var out=new CoordinatorStore.Command("attendance","player",null,null,null,"out",null);
            store.apply(skater,going);
            store.apply(skater,going);
            assertEquals(7,view(store,HOME).path("attendance").path("teams").get(0).get("skatingCount").asInt());
            store.apply(skater,out);
            JsonNode team=view(store,HOME).path("attendance").path("teams").get(0);
            assertEquals(6,team.get("skatingCount").asInt());
            assertEquals(1,team.get("out").asInt());
            assertEquals(1,team.get("noReply").asInt());
            assertFalse(team.has("undecided"));
        }
    }

    @Test void schemaThreeLegacyUndecidedBecomesNoReplyWithoutDisturbingOtherRecords() throws Exception {
        var seventh=lookup("h7").orElseThrow();
        var eighth=lookup("h8").orElseThrow();
        Path file=data.resolve("coordinator.json");
        try(var store=new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            act(store,HOME,"open");
            var out=new CoordinatorStore.Command("attendance","player",null,null,null,"out",null);
            store.apply(seventh,out);
            store.apply(eighth,out);
            store.apply(SICK,new CoordinatorStore.Command("open","goalie",null,null));
        }
        var raw=CoordinatorStore.JSON.readTree(file.toFile());
        var replies=(ObjectNode)raw.at("/skaters/teams/home/attendance");
        replies.put(Long.toString(seventh.account()),"UNDECIDED");
        CoordinatorStore.JSON.writeValue(file.toFile(),raw);
        for(int run=0;run<2;run++) try(var store=new CoordinatorStore(data,WINDOW,CLOCK,START)) {
            assertEquals("no-reply",view(store,seventh).path("attendance").get("myResponse").asText());
            assertEquals("out",view(store,eighth).path("attendance").get("myResponse").asText());
            var home=view(store,HOME).path("attendance").path("teams").get(0);
            assertEquals(6,home.get("going").asInt());
            assertEquals(1,home.get("out").asInt());
            assertEquals(1,home.get("noReply").asInt());
            assertEquals(1,countType(view(store,lookup("pat").orElseThrow()).get("inbox"),"interest"));
            assertEquals("offering",view(store,COORD).path("workflows").path("goalie").get("status").asText());
            var saved=CoordinatorStore.JSON.readTree(file.toFile());
            assertFalse(saved.at("/skaters/teams/home/attendance").has(Long.toString(seventh.account())));
            assertFalse(saved.at("/skaters/touched").has(Long.toString(seventh.account())));
            assertTrue(saved.at("/skaters/touched").has(Long.toString(eighth.account())));
        }
    }

    @Test void backgroundExpiryEventuallyNotifiesCoordinatorOnce() throws Exception {
        try (var store = new CoordinatorStore(data, WINDOW, CLOCK, START)) {
            store.apply(SICK, new CoordinatorStore.Command("open","goalie",List.of(),null));
            assertEquals("Taylor Reed",view(store,COORD).path("workflows").path("goalie").path("offeredTo").asText());
        }
        for (int n=1; n<=4; n++) {
            try (var store = new CoordinatorStore(data, WINDOW, Clock.offset(CLOCK, WINDOW.multipliedBy(n)), START)) {
                store.tick();
                store.tick();
                if (n>=3) {
                    assertEquals("exhausted",view(store, COORD).path("workflows").path("goalie").path("status").asText());
                    assertEquals(1, countType(view(store, COORD).get("inbox"),"escalation"));
                }
            }
        }
    }
}
