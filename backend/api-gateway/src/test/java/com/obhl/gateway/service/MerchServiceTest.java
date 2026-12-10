package com.obhl.gateway.service;

import com.obhl.gateway.service.MerchService.*;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class MerchServiceTest {
    private MerchService store;
    private final Checkout cart = new Checkout(UUID.randomUUID(),
            List.of(new Item("tee-M", 2), new Item("hat-One size", 1)), false);

    @BeforeEach
    void freshStore() throws Exception {
        var db = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", ""));
        db.execute("CREATE TABLE users(id BIGINT PRIMARY KEY, username VARCHAR(20), is_active BOOLEAN)");
        db.update("INSERT INTO users VALUES (1,'sam',true),(2,'pat',true),(3,'inactive',false)");
        // Run the actual schema after the PostgreSQL-specific disposable database guard.
        String sql = Files.readString(Path.of("../../database/prototypes/merch/up.sql"));
        db.execute(sql.substring(sql.indexOf("-- Schema starts here")).replace("COMMIT;", ""));
        store = new MerchService(db);
    }

    @Test void snapshotsPricesAndScopesRetriesToMember() {
        var receipt = store.checkout("sam", cart);
        assertEquals(6200, receipt.totalCents());
        assertEquals(2, receipt.lines().size());
        assertEquals(receipt, store.checkout("sam", cart));
        assertEquals(1, store.history("sam").size());
        assertTrue(store.history("pat").isEmpty());
        assertThrows(ResponseStatusException.class, () -> store.cancel("pat", receipt.id()));
        assertNotEquals(receipt.id(), store.checkout("pat", cart).id());
        assertThrows(ResponseStatusException.class, () -> store.checkout("inactive", cart));
        assertThrows(ResponseStatusException.class, () ->
                store.checkout("sam", new Checkout(cart.attempt(), cart.items(), true)));
    }

    @Test void rejectsUnknownDuplicateAndOversizeLines() {
        for (List<Item> items : List.of(List.of(new Item("unknown", 1)),
                List.of(new Item("tee-2XL", 1)), List.of(new Item("tee-S", 0)),
                List.of(new Item("tee-L", 6)), List.of(new Item("tee-S", 1), new Item("tee-S", 2)),
                List.of(new Item("tee-S", 5), new Item("tee-M", 5), new Item("tee-L", 1)))) {
            assertThrows(ResponseStatusException.class, () ->
                    store.checkout("sam", new Checkout(UUID.randomUUID(), items, false)));
        }
        assertTrue(store.history("sam").isEmpty());
    }

    @Test void paymentDoesNotCompletePickupAndStaleWritesFail() {
        var receipt = store.checkout("sam", cart);
        assertEquals("MOCK_PAID", receipt.payment());
        assertEquals("QUEUED", receipt.fulfillment());
        assertEquals(1, store.queue().size());
        assertThrows(ResponseStatusException.class, () -> store.advance(receipt.id(), Action.COLLECT));
        assertEquals("OPEN", store.advance(receipt.id(), Action.READY).status());
        assertThrows(ResponseStatusException.class, () -> store.cancel("sam", receipt.id()));
        var collected = store.advance(receipt.id(), Action.COLLECT);
        assertEquals("COMPLETE", collected.status());
        assertEquals("MOCK_PAID", collected.payment());
        assertTrue(store.queue().isEmpty());
        assertThrows(ResponseStatusException.class, () -> store.advance(receipt.id(), Action.CANCEL));
    }

    @Test void cancelledAndDeclinedOrdersNeverEnterPickup() {
        var receipt = store.checkout("sam", cart);
        assertEquals("MOCK_VOID", store.cancel("sam", receipt.id()).payment());
        assertEquals("CANCELLED", store.checkout("sam", cart).status());
        var declined = store.checkout("sam", new Checkout(UUID.randomUUID(), cart.items(), true));
        assertEquals("MOCK_DECLINED", declined.payment());
        assertTrue(store.queue().isEmpty());
        assertThrows(ResponseStatusException.class, () -> store.advance(declined.id(), Action.READY));
    }
}
