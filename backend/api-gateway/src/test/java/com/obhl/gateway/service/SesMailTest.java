package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.obhl.gateway.service.Mail.Outcome;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Against a stand-in for SES on this computer. Nothing leaves it. */
class SesMailTest {
    private static final Mail PLAIN =
            new Mail("OBHL <noreply@league.test>", "casey@league.test", "Héllo", "<p>Hi</p>", null, null, List.of());

    private final List<JsonNode> sent = Collections.synchronizedList(new ArrayList<>());
    private final List<Integer> answers = Collections.synchronizedList(new ArrayList<>());
    private HttpServer standIn;
    private SesMail ses;
    private String error = "MessageRejected";
    private boolean hangUp;

    @BeforeEach
    void start() throws Exception {
        standIn = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        standIn.createContext("/v2/email/outbound-emails", this::answer);
        standIn.start();
        ses = new SesMail("http://127.0.0.1:" + standIn.getAddress().getPort());
    }

    private void answer(HttpExchange exchange) throws IOException {
        sent.add(new ObjectMapper().readTree(exchange.getRequestBody().readAllBytes()));
        if (hangUp) {
            exchange.close();
            return;
        }
        int status = answers.isEmpty() ? 200 : answers.remove(0);
        byte[] body = (status == 200 ? "{\"MessageId\":\"1\"}" : "{\"message\":\"No\"}").getBytes(StandardCharsets.UTF_8);
        if (status != 200) exchange.getResponseHeaders().add("x-amzn-ErrorType", error);
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }

    @AfterEach
    void stop() {
        standIn.stop(0);
    }

    @Test
    void everyPartOfTheEmailArrives() {
        Mail mail =
                new Mail("OBHL <noreply@league.test>", "casey@league.test", "Pay — sheet", "<p>Hi</p><p>Bye</p>", "pat@league.test",
                        "https://league.test/stop?player=3&code=x", List.of(new Mail.Attachment("pay.xlsx", new byte[] {1, 2, 3})));
        assertEquals(Outcome.SENT, ses.send("1", mail));
        JsonNode body = sent.get(0), simple = body.at("/Content/Simple");
        assertEquals("OBHL <noreply@league.test>", body.at("/FromEmailAddress").asText());
        assertEquals("[\"casey@league.test\"]", body.at("/Destination/ToAddresses").toString());
        assertEquals("[\"pat@league.test\"]", body.at("/ReplyToAddresses").toString());
        assertEquals("Pay — sheet", simple.at("/Subject/Data").asText());
        assertEquals("<p>Hi</p><p>Bye</p>", simple.at("/Body/Html/Data").asText());
        assertEquals("Hi\nBye", simple.at("/Body/Text/Data").asText());
        assertEquals("pay.xlsx", simple.at("/Attachments/0/FileName").asText());
        assertEquals("AQID", simple.at("/Attachments/0/RawContent").asText());
        List<String> headers = new ArrayList<>();
        simple.at("/Headers").forEach(each -> headers.add(each.at("/Name").asText() + ": " + each.at("/Value").asText()));
        Collections.sort(headers);
        assertEquals(
                List.of("List-Unsubscribe-Post: List-Unsubscribe=One-Click", "List-Unsubscribe: <https://league.test/stop?player=3&code=x>"),
                headers);
    }

    @Test
    void anOrdinaryEmailHasNoExtras() {
        assertEquals(Outcome.SENT, ses.send("1", PLAIN));
        assertEquals("Héllo", sent.get(0).at("/Content/Simple/Subject/Data").asText());
        assertEquals(0, sent.get(0).at("/ReplyToAddresses").size());
        assertEquals(0, sent.get(0).at("/Content/Simple/Headers").size());
    }

    @Test
    void aRefusalIsNotSentAndNotTriedAgain() {
        for (int status : new int[] {400, 403, 500, 503}) {
            sent.clear();
            answers.add(status);
            assertEquals(Outcome.NOT_SENT, ses.send("1", PLAIN), "" + status);
            assertEquals(1, sent.size(), "" + status);
        }
    }

    @Test
    void goingTooFastIsTriedAgain() {
        error = "TooManyRequestsException";
        answers.add(429);
        assertEquals(Outcome.SENT, ses.send("1", PLAIN));
        assertEquals(2, sent.size());
    }

    @Test
    void noAnswerMeansItMayHaveGoneOutSoThereIsNoSecondTry() {
        // On a connection that already worked, which is the one HTTP clients like to try again on.
        assertEquals(Outcome.SENT, ses.send("1", PLAIN));
        hangUp = true;
        assertEquals(Outcome.UNSURE, ses.send("2", PLAIN));
        assertEquals(2, sent.size());
    }

    @Test
    void nobodyListeningMeansItDidNotGoOut() throws Exception {
        int nobody;
        try (ServerSocket free = new ServerSocket(0)) {
            nobody = free.getLocalPort();
        }
        assertEquals(Outcome.NOT_SENT, new SesMail("http://127.0.0.1:" + nobody).send("1", PLAIN));
    }

    @Test
    void theWordsAreKeptWithoutTheLayout() {
        Mail mail =
                new Mail("a", "b", "c",
                        "<div style=\"x\"><p>Hi Ice &amp; &lt;Fire&gt;,</p><p><a href=\"https://league.test/a?b=1&amp;c=2\" style=\"y\">Choose</a></p>"
                                + "<table><tr><td>7:15 PM&nbsp; Cardinal</td></tr></table><p>Thanks,<br>OBHL</p></div>",
                        null, null, List.of());
        assertEquals("Hi Ice & <Fire>,\nChoose: https://league.test/a?b=1&c=2\n7:15 PM Cardinal\nThanks,\nOBHL", mail.text());
    }
}
