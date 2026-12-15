package com.obhl.demo.substitutes;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.obhl.attendance.Attendance;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.obhl.gateway.substitutes.SubstituteWorkflow;
import com.obhl.gateway.substitutes.SubstituteWorkflow.*;
import static com.obhl.demo.substitutes.Fixtures.*;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

final class CoordinatorStore implements AutoCloseable {
    static final ObjectMapper JSON = new ObjectMapper().registerModule(new JavaTimeModule())
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    static final ZoneId LOCAL = ZoneId.of("America/Chicago");

    record Mail(UUID id, String type, Kind kind, long recipient, String subject, String body, Instant created, String team) {
        Mail(UUID id,String type,Kind kind,long recipient,String subject,String body,Instant created) {
            this(id,type,kind,recipient,subject,body,created,null);
        }
    }
    record Event(Kind kind, String text, Instant at) { }
    record Snapshot(int schema, Instant start, Map<Kind,State> requests, List<Mail> mail, List<Event> events, SkaterDesk.Data skaters) { }
    record Command(String action, String kind, List<String> candidateIds, UUID offerId, String team, String response, UUID confirmation) {
        Command(String action,String kind,List<String> candidates,UUID offerId) {
            this(action,kind,candidates,offerId,null,null,null);
        }
    }
    private final SkaterDesk skaters = new SkaterDesk();

    private final Path file;
    private final FileChannel lockChannel;
    private final FileLock lock;
    private final Duration offerWindow;
    private final Clock clock;
    private Snapshot db;

    CoordinatorStore(Path dir, Duration offerWindow, Clock clock, Instant initialStart) throws IOException {
        Files.createDirectories(dir);
        this.file = dir.resolve("coordinator.json");
        this.clock = clock;
        this.offerWindow = offerWindow;
        this.lockChannel = FileChannel.open(dir.resolve("coordinator.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        FileLock acquired = null;
        try {
            acquired = lockChannel.tryLock();
            if (acquired == null) throw new IOException("Another coordinator is using this data directory");
            if (Files.exists(file)) {
                var tree = JSON.readTree(file.toFile());
                if (tree.path("schema").asInt(-1) != 3)
                    throw new IOException("Earlier or unknown fixture schema. Choose a new OBHL_SUBS_DATA directory to preserve the previous rehearsal.");
                boolean migrated = migrateAttendance(tree);
                db = JSON.treeToValue(tree, Snapshot.class);
                if (db.start == null || db.requests == null || db.mail == null || db.events == null || db.skaters == null)
                    throw new IOException("Incomplete demo data snapshot");
                if (migrated) save(db);
            } else {
                save(new Snapshot(3, initialStart, Map.of(), List.of(), List.of(), SkaterDesk.seed(initialStart)));
            }
            this.lock = acquired;
        } catch (IOException | RuntimeException e) {
            if (acquired != null) acquired.release();
            lockChannel.close();
            throw e;
        }
    }

    // The previous fixture allowed an explicit Undecided. The current UI treats
    // those entries as unanswered. Only the regular skater reply and its timestamp change.
    private static boolean migrateAttendance(JsonNode tree) {
        JsonNode skaters = tree.path("skaters");
        JsonNode touched = skaters.path("touched");
        boolean changed = false;
        for (String side : SkaterDesk.SIDES) {
            JsonNode attendance = skaters.path("teams").path(side).path("attendance");
            if (!(attendance instanceof ObjectNode replies)) continue;
            List<String> unanswered = new ArrayList<>();
            replies.properties().forEach(entry -> {
                JsonNode value = entry.getValue();
                if (value.isTextual() && Attendance.storedReply(value.textValue()).isEmpty())
                    unanswered.add(entry.getKey());
            });
            for (String account : unanswered) {
                replies.remove(account);
                if (touched instanceof ObjectNode timestamps) timestamps.remove(account);
                changed = true;
            }
        }
        return changed;
    }

    private void save(Snapshot next) throws IOException {
        Path staging = file.resolveSibling("coordinator.next");
        try (FileChannel fh = FileChannel.open(staging, StandardOpenOption.CREATE, StandardOpenOption.WRITE,
                StandardOpenOption.TRUNCATE_EXISTING)) {
            ByteBuffer json = ByteBuffer.wrap(JSON.writeValueAsBytes(next));
            while (json.hasRemaining()) fh.write(json);
            fh.force(true);
        }
        Files.move(staging, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        db = next;
    }

    private Game game() { return game(TEAM_ID); }

    private Game game(long teamId) {
        return new Game(GAME_ID, teamId, HOME.account(), AWAY.account(), COORD.account(), db.start, db.start.minusSeconds(1));
    }

    synchronized void tick() throws IOException {
        Instant now = clock.instant();
        for (Kind kind : List.of(Kind.GOALIE)) {
            State state = db.requests.get(kind);
            if (state != null) {
                State next = SubstituteWorkflow.advance(state, candidates(kind), offerWindow, now);
                if (!next.equals(state)) commit(kind, state, next, null, now);
            }
        }
    }

    private void commit(Kind kind, State before, State after, String event, Instant now) throws IOException {
        var requests = new EnumMap<Kind,State>(Kind.class);
        requests.putAll(db.requests);
        requests.put(kind, after);
        var messages = new ArrayList<>(db.mail);
        var events = new ArrayList<>(db.events);
        if (event != null) events.add(new Event(kind, event, now));
        if (after.offer() != null && messages.stream().noneMatch(m -> m.id.equals(after.offer().id()))) {
            var to = byAccount(after.offer().accountId());
            String when = db.start.atZone(LOCAL).format(java.time.format.DateTimeFormatter.ofPattern("EEE, MMM d 'at' h:mm a z", Locale.US));
            String limit = after.offer().expiresAt().atZone(LOCAL).format(java.time.format.DateTimeFormatter.ofPattern("h:mm:ss a z", Locale.US));
            String team = teamName(after);
            String opponent = team.equals("Herons") ? "Otters" : "Herons";
            String subject = "Can you play " + position(kind).toLowerCase(Locale.ROOT) + " for the " + team + "?";
            String body = "Hi " + to.name() + ",\n\nThe " + team + " need a " + position(kind).toLowerCase(Locale.ROOT)
                    + " substitute against the " + opponent + " on " + when + " at the East rink, Sun Prairie Ice Arena. "
                    + "Open your local OBHL preview inbox to accept or pass by " + limit + ".\n\nOBHL coordinator · simulated delivery";
            messages.add(new Mail(after.offer().id(), "offer", kind, to.account(), subject, body, now));
            events.add(new Event(kind, "Offer queued for " + to.name(), now));
        }
        if (before != null && before.offer() != null && !before.offer().expiresAt().isAfter(now))
            events.add(new Event(kind, "Offer to " + byAccount(before.offer().accountId()).name() + " expired", now));
        if (after.phase() == Phase.CLOSED && before != null && before.phase() != Phase.CLOSED && event == null)
            events.add(new Event(kind, "The game cutoff closed the request", now));
        if (after.phase() == Phase.FILLED && (before == null || before.phase() != Phase.FILLED)) {
            String pickup = byAccount(after.assignment().accountId()).name();
            for (Person manager : List.of(COORD, HOME, AWAY)) addNotice(messages, after, "filled", manager,
                    "The " + teamName(after) + " have a substitute", pickup + " accepted the single-game "
                            + position(kind).toLowerCase(Locale.ROOT) + " assignment.", now);
        }
        if (status(kind, after).equals("exhausted") && !after.attempted().isEmpty()) {
            for (Person manager : List.of(COORD))
                addNotice(messages, after, "escalation", manager, "Substitute list exhausted",
                        "No more approved " + position(kind).toLowerCase(Locale.ROOT)
                                + " candidates remain for the " + teamName(after) + ". Open the coordinator to arrange coverage.", now);
        }
        save(new Snapshot(3, db.start, requests, messages, events, db.skaters));
    }

    private static String teamName(State state) { return state.game().teamId() == TEAM_ID ? "Herons" : "Otters"; }

    private static void addNotice(List<Mail> mail, State state, String type, Person recipient, String subject, String body, Instant now) {
        String key = state.requestId() + "/" + type + "/" + recipient.account();
        UUID id = UUID.nameUUIDFromBytes(key.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        if (mail.stream().noneMatch(m -> m.id.equals(id)))
            mail.add(new Mail(id, type, state.kind(), recipient.account(), subject, body, now));
    }

    synchronized Map<String,Object> apply(Person actor, Command cmd) throws IOException {
        tick();
        if (cmd.action == null || cmd.kind == null) throw new IllegalArgumentException("Choose a workflow and action");
        Kind kind;
        try { kind = Kind.valueOf(cmd.kind.toUpperCase(Locale.ROOT)); }
        catch (IllegalArgumentException e) { throw new IllegalArgumentException("Unknown workflow"); }
        if (kind == Kind.PLAYER) {
            var change = skaters.apply(db.skaters, db.mail, actor, cmd, clock.instant());
            if (change.preview() != null) {
                var result = new LinkedHashMap<>(view(actor));
                result.put("forfeitPreview", change.preview());
                return result;
            }
            if (!change.data().equals(db.skaters) || !change.mail().equals(db.mail))
                save(new Snapshot(3, db.start, db.requests, change.mail(), db.events, change.data()));
            return view(actor);
        }
        State state = db.requests.get(kind);
        Instant now = clock.instant();
        if (state != null && cmd.action.equals("accept") && state.assignment() != null &&
                state.assignment().accountId() == actor.account() && state.assignment().offerId().equals(cmd.offerId))
            return view(actor);
        List<String> allowed = actions(actor, kind, state);
        if (!allowed.contains(cmd.action)) {
            if (actor.role().equals("sub") && ("pass".equals(cmd.action) || "accept".equals(cmd.action))
                    && db.mail.stream().anyMatch(m -> m.recipient == actor.account() && m.kind == kind && m.id.equals(cmd.offerId)))
                throw new IllegalStateException("This offer has already been answered or expired");
            throw new SecurityException("This action is unavailable for the current user and request");
        }
        State next;
        String event;
        switch (cmd.action) {
            case "open" -> {
                next = SubstituteWorkflow.open(UUID.randomUUID(), kind, game(), TARGET_RATING, LEAGUE, now);
                {
                    var eligibleIds = POOL.stream().filter(p -> eligible(p, kind)).map(p -> p.person().account()).collect(Collectors.toSet());
                    next = SubstituteWorkflow.release(next, COORD.account(), eligibleIds, now);
                }
                event = actor.name() + " reported a goalie callout";
            }
            case "accept", "pass" -> {
                if (cmd.offerId == null) throw new IllegalArgumentException("An offer ID is required");
                next = SubstituteWorkflow.respond(state, actor.account(), cmd.offerId, cmd.action.equals("accept"),
                        candidates(kind), offerWindow, now);
                event = actor.name() + (cmd.action.equals("accept") ? " accepted the single-game assignment" : " passed on this offer");
            }
            case "cancel" -> {
                next = SubstituteWorkflow.close(state, actor.account(), now);
                event = actor.name() + " closed this request";
            }
            default -> throw new IllegalArgumentException("Unknown action");
        }
        next = SubstituteWorkflow.advance(next, candidates(kind), offerWindow, now);
        commit(kind, state, next, event, now);
        return view(actor);
    }

    private List<String> actions(Person actor, Kind kind, State state) {
        if (!clock.instant().isBefore(game().cutoff())) return List.of();
        if (state == null) {
            boolean canOpen = actor.coordinator() || actor.equals(SICK);
            return canOpen ? List.of("open") : List.of();
        }
        if (state.phase() == Phase.FILLED || state.phase() == Phase.CLOSED) return List.of();
        if (kind == Kind.GOALIE && actor.coordinator()) return List.of("cancel");
        if (state.offer() != null && state.offer().accountId() == actor.account()) return List.of("accept", "pass");
        return List.of();
    }

    private static String label(Kind kind) { return kind.name().toLowerCase(Locale.ROOT); }

    private String status(Kind kind, State state) {
        if (state == null) return "idle";
        return switch (state.phase()) {
            case FILLED -> "filled";
            case CLOSED -> "closed";
            case OFFERED -> "offering";
            case OPEN -> "exhausted";
        };
    }

    synchronized Map<String,Object> view(Person actor) {
        String defaultSide = SkaterDesk.defaultSide(db.skaters, actor);
        String missingPlayer = defaultSide.equals("away") ? "Quinn Field" : "Avery Park";
        var gameView = new LinkedHashMap<String,Object>();
        gameView.put("id", GAME_ID);
        gameView.put("home", "Herons");
        gameView.put("away", "Otters");
        gameView.put("league", LEAGUE);
        gameView.put("rink", "East rink · Sun Prairie Ice Arena");
        gameView.put("start", db.start);
        gameView.put("cutoff", game().cutoff());
        gameView.put("missingGoalie", SICK.name());
        State goalieRequest = db.requests.get(Kind.GOALIE);
        String assignedGoalie = goalieRequest == null ? SICK.name() : null;
        if (goalieRequest != null && goalieRequest.assignment() != null)
            assignedGoalie = byAccount(goalieRequest.assignment().accountId()).name();
        gameView.put("assignedGoalie", assignedGoalie);
        gameView.put("missingPlayer", missingPlayer);
        var projected = new ArrayList<Map<String,Object>>();
        for (State state : db.requests.values()) {
            if (state.assignment() != null) {
                var pick = byAccount(state.assignment().accountId());
                projected.add(Map.of("gameId", GAME_ID, "team", teamName(state), "position", position(state.kind()),
                        "name", pick.name(), "status", "confirmed"));
            }
        }
        projected.addAll(SkaterDesk.substitutes(db.skaters));
        gameView.put("singleGameSubstitutes", projected);
        gameView.put("outcome", SkaterDesk.outcome(db.skaters));
        var flows = new LinkedHashMap<String,Object>();
        flows.put("goalie", workflow(actor, Kind.GOALIE));
        var playersByTeam = new LinkedHashMap<String,Object>();
        for (String side : SkaterDesk.SIDES) playersByTeam.put(side, SkaterDesk.workflow(db.skaters, side, actor, clock.instant()));
        flows.put("player", playersByTeam.get(defaultSide));
        return Map.of("me", actor.publicPersona(), "game", gameView, "workflows", flows,
                "inbox", db.mail.stream().filter(m -> m.recipient == actor.account()).map(this::mailView).toList(),
                "now", clock.instant(), "playersByTeam", playersByTeam, "attendance", SkaterDesk.attendance(db.skaters, actor));
    }

    private static boolean inGoalieOfferPool(State request, long accountId) {
        if (request == null) return true;
        Offer active = request.offer();
        return active != null && request.goalieRelease().contains(accountId) &&
                (active.accountId() == accountId || !request.attempted().contains(accountId));
    }

    private Map<String,Object> workflow(Person actor, Kind kind) {
        State state = db.requests.get(kind);
        boolean staff = actor.coordinator() || actor.gm();
        var result = new LinkedHashMap<String,Object>();
        result.put("kind", label(kind));
        result.put("status", status(kind, state));
        result.put("position", position(kind));
        result.put("requestingTeam", state == null ? null : teamName(state));
        result.put("actions", actions(actor, kind, state));
        result.put("targetRating", staff ? TARGET_RATING : null);
        Offer offer = state == null ? null : state.offer();
        boolean showPool = staff && clock.instant().isBefore(game().cutoff());
        result.put("candidates", !showPool ? List.of() : SubstituteWorkflow.rank(candidates(kind), TARGET_RATING, LEAGUE)
                .stream().filter(c -> inGoalieOfferPool(state, c.accountId()))
                .map(c -> {
                    var person = byAccount(c.accountId());
                    return Map.of("id", person.id(), "name", person.name(), "rating", c.rating(), "league", c.league(),
                            "homeApproved", false,
                            "awayApproved", false,
                            "attempted", state != null && state.attempted().contains(c.accountId()));
                }).toList());
        result.put("approvedBy", List.of());
        result.put("history", staff ? db.events.stream().filter(e -> e.kind == kind)
                .map(Event::text).toList() : List.of());
        boolean canSeeOffer = offer != null && (staff || offer.accountId() == actor.account());
        result.put("offeredTo", canSeeOffer ? byAccount(offer.accountId()).name() : null);
        result.put("expiresAt", canSeeOffer ? offer.expiresAt() : null);
        if (staff && offer != null) db.mail.stream().filter(m -> m.id.equals(offer.id())).findFirst()
                .ifPresent(m -> result.put("preview", Map.of("subject",m.subject, "body",m.body)));
        Assignment assignment = state == null ? null : state.assignment();
        result.put("filledBy", assignment != null && (staff || actor.account() == assignment.accountId())
                ? byAccount(assignment.accountId()).name() : null);
        return result;
    }

    private Map<String,Object> mailView(Mail mail) {
        boolean offer = mail.type.equals("offer") || mail.type.equals("interest");
        String status;
        if (mail.kind == Kind.PLAYER) {
            status = SkaterDesk.messageStatus(db.skaters, mail, clock.instant());
        } else {
            State flow = db.requests.get(mail.kind);
            status = !offer ? "notice" : flow.offer() != null && flow.offer().id().equals(mail.id) ? "active"
                : flow.assignment() != null && flow.assignment().offerId().equals(mail.id) ? "accepted" : "closed";
        }
        var message = new LinkedHashMap<String,Object>();
        message.put("id", mail.id);
        message.put("type", mail.type);
        message.put("team", mail.team);
        message.put("kind", label(mail.kind));
        message.put("subject", mail.subject);
        message.put("body", mail.body);
        message.put("offerId", offer ? mail.id : null);
        message.put("status", status);
        message.put("download", "/api/mail/" + mail.id + ".eml");
        return message;
    }

    synchronized Optional<Mail> mail(Person actor, UUID id) {
        return db.mail.stream().filter(m -> m.id.equals(id) && m.recipient == actor.account()).findFirst();
    }

    @Override public synchronized void close() throws IOException {
        lock.release();
        lockChannel.close();
    }
}
