package com.obhl.gateway.service;

import com.obhl.gateway.service.MerchIdentity.Account;
import java.time.Instant;
import java.util.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/** One league-wide pickup counter. No vendor, stock reservation, card data or external calls. */
@Service
@Profile("merch-demo")
public class MerchService {
    public record Product(String code, String name, String color, int unitCents, List<String> sizes,
                          List<String> unavailable) {}
    public record Item(String sku, int quantity) {}
    public record Checkout(UUID attempt, List<Item> items, boolean simulateDecline) {}
    public record Line(String sku, String product, String variant, int unitCents, int quantity) {}
    public record Order(UUID id, Instant createdAt, String status, String payment, String fulfillment,
                        int totalCents, List<Line> lines) {}
    public enum Action { READY, COLLECT, CANCEL }

    private static final List<String> SIZES = List.of("S", "M", "L", "XL", "2XL");
    public static final List<Product> CATALOG = List.of(
            new Product("crew", "Rink crewneck", "Midnight", 4200, SIZES, List.of()),
            new Product("tee", "League tee", "Bone", 2200, SIZES, List.of("2XL")),
            new Product("hat", "Cuffed beanie", "Gold", 1800, List.of("One size"), List.of()));

    private final JdbcTemplate db;

    public MerchService(JdbcTemplate db) {
        this.db = db;
    }

    @jakarta.annotation.PostConstruct
    void requireDemoDatabase() {
        if (!"obhl_merch_demo".equals(db.queryForObject("SELECT current_database()", String.class))) {
            throw new IllegalStateException("The merch-demo profile requires a disposable obhl_merch_demo database.");
        }
    }

    private static ResponseStatusException badCart() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Choose 1–10 items, with at most 5 of each available size.");
    }

    private static List<Line> price(List<Item> items) {
        if (items == null || items.isEmpty() || items.size() > 10) throw badCart();
        var lines = new TreeMap<String, Line>();
        int count = 0;
        for (var item : items) {
            if (item == null || item.quantity() < 1 || item.quantity() > 5
                    || item.sku() == null || lines.containsKey(item.sku())) throw badCart();
            count += item.quantity();
            if (count > 10) throw badCart();
            var line = CATALOG.stream().flatMap(p -> p.sizes().stream()
                    .filter(size -> !p.unavailable().contains(size))
                    .filter(size -> (p.code() + "-" + size).equals(item.sku()))
                    .map(size -> new Line(item.sku(), p.name(), size, p.unitCents(), item.quantity())))
                    .findFirst().orElseThrow(MerchService::badCart);
            lines.put(item.sku(), line);
        }
        return List.copyOf(lines.values());
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "Account unavailable.");
    }

    // Never resolve an owner by username alone, even after successful authentication.
    private long member(Account account, boolean lock) {
        return db.queryForList("SELECT id FROM users WHERE id=? AND username=? AND is_active" +
                (lock ? " FOR UPDATE" : ""), Long.class, account.id(), account.username()).stream().findFirst()
                .orElseThrow(MerchService::unavailable);
    }

    // The shared filter resolves roles by username. Confirm global ADMIN for this signed ID too.
    private void requireAdmin(Account account) {
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM users u
                    JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
                    WHERE u.id=? AND u.username=? AND u.is_active AND r.name='ADMIN')
                """, Boolean.class, account.id(), account.username()))) throw unavailable();
    }

    public List<Product> catalog(Account account) {
        member(account, false);
        return CATALOG;
    }

    @Transactional
    public Order checkout(Account account, Checkout request) {
        if (request == null || request.attempt() == null) throw badCart();
        var lines = price(request.items());
        // Serialize a member's retry with the first transaction, including its line inserts.
        long user = member(account, true);
        var previous = db.query("SELECT id, simulate_decline FROM merch_orders WHERE user_id=? AND attempt=?",
                (r, i) -> Map.entry(r.getObject(1, UUID.class), r.getBoolean(2)), user, request.attempt());
        if (!previous.isEmpty()) {
            var prior = previous.getFirst();
            var order = get(prior.getKey());
            if (prior.getValue() != request.simulateDecline() || !order.lines().equals(lines))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This checkout already used a different cart.");
            return order;
        }
        UUID id = UUID.randomUUID();
        int total = lines.stream().mapToInt(l -> l.quantity() * l.unitCents()).sum();
        boolean decline = request.simulateDecline();
        db.update("""
                INSERT INTO merch_orders(id,user_id,attempt,simulate_decline,total_cents,order_status,payment,fulfillment)
                VALUES (?,?,?,?,?,?,?,?)
                """, id, user, request.attempt(), decline, total, decline ? "CANCELLED" : "OPEN",
                decline ? "MOCK_DECLINED" : "MOCK_PAID", decline ? "STOPPED" : "QUEUED");
        for (var line : lines) {
            db.update("INSERT INTO merch_lines(order_id,sku,product,variant,unit_cents,quantity) VALUES (?,?,?,?,?,?)",
                    id, line.sku(), line.product(), line.variant(), line.unitCents(), line.quantity());
        }
        return get(id);
    }

    public List<Order> history(Account account) {
        return orders("WHERE user_id=? ORDER BY created_at DESC LIMIT 50", member(account, false));
    }

    public List<Order> queue(Account account) {
        requireAdmin(account);
        return orders("WHERE order_status='OPEN' ORDER BY created_at LIMIT 50");
    }

    private Order get(UUID id) {
        return orders("WHERE id=?", id).getFirst();
    }

    // Fetch all lines for the bounded page in one query, retaining the original receipt prices.
    private List<Order> orders(String filter, Object... args) {
        var result = new LinkedHashMap<UUID, Order>();
        db.query("""
                SELECT o.*, l.sku, l.product, l.variant, l.unit_cents, l.quantity
                FROM (SELECT * FROM merch_orders %s) o JOIN merch_lines l ON l.order_id=o.id
                ORDER BY o.created_at DESC, o.id, l.sku
                """.formatted(filter), r -> {
            UUID id = r.getObject("id", UUID.class);
            if (!result.containsKey(id)) {
                result.put(id, new Order(id, r.getTimestamp("created_at").toInstant(),
                        r.getString("order_status"), r.getString("payment"), r.getString("fulfillment"),
                        r.getInt("total_cents"), new ArrayList<>()));
            }
            result.get(id).lines().add(new Line(r.getString("sku"), r.getString("product"),
                    r.getString("variant"), r.getInt("unit_cents"), r.getInt("quantity")));
        }, args);
        return List.copyOf(result.values());
    }

    @Transactional
    public Order cancel(Account account, UUID id) {
        int changed = db.update("""
                UPDATE merch_orders SET order_status='CANCELLED', payment='MOCK_VOID', fulfillment='STOPPED'
                WHERE id=? AND user_id=? AND order_status='OPEN' AND fulfillment='QUEUED'
                """, id, member(account, false));
        if (changed != 1) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No cancellable order found.");
        return get(id);
    }

    @Transactional
    public Order advance(Account account, UUID id, Action action) {
        requireAdmin(account);
        // Compare-and-set prevents a stale counter screen from skipping pickup or reviving a cancellation.
        String update = switch (action) {
            case READY -> "SET fulfillment='READY' WHERE id=? AND fulfillment='QUEUED'";
            case COLLECT -> "SET fulfillment='COLLECTED', order_status='COMPLETE' WHERE id=? AND fulfillment='READY'";
            case CANCEL -> "SET fulfillment='STOPPED', order_status='CANCELLED', payment='MOCK_VOID' WHERE id=?";
        };
        if (db.update("UPDATE merch_orders " + update + " AND order_status='OPEN' AND payment='MOCK_PAID'", id) != 1)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Order changed or unavailable. Refresh the queue.");
        return get(id);
    }
}
