package com.obhl.league.service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.BinaryOperator;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.obhl.league.client.StatsClient;
import com.obhl.league.model.Season;
import com.obhl.league.repository.SeasonRepository;
import com.obhl.league.service.LeagueReferees.Referees;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class ExcelParserService {

    private final StatsClient statsClient;
    private final SeasonRepository seasonRepository;
    private final KnownPeople knownPeople;

    /**
     * Header aliases, keyed by the canonical field name. Header cells are normalized
     * (lowercased, non-alphanumerics stripped) before lookup, so "First Name",
     * "first_name" and "FIRSTNAME" all resolve to the same alias.
     *
     * Two different columns can express veteran status: an explicit "Veteran Status"
     * column (the template) or an inverted "New to the league?" column (the real
     * registration export). Both are recognized; see resolveVeteran.
     */
    private static final Map<String, Set<String>> FIELD_ALIASES = buildAliases();

    /**
     * The original fixed column order, used only when the header row resolves nothing.
     * Preserves imports of files with missing or unrecognizable headers.
     */
    private static final Map<String, Integer> LEGACY_COLUMNS = buildLegacyColumns();

    private static Map<String, Set<String>> buildAliases() {
        Map<String, Set<String>> m = new LinkedHashMap<>();
        m.put("firstName", setOf("firstname", "first", "givenname", "fname"));
        m.put("lastName", setOf("lastname", "last", "surname", "familyname", "lname"));
        m.put("email", setOf("email", "emailaddress", "mail"));
        m.put("position", setOf("position", "pos", "preferredposition", "preferredpos",
                "positionpreference"));
        m.put("skillRating", setOf("skillrating", "skill", "rating", "tier"));
        // DaySmart's "Level N" is what people say about themselves, on its own scale. Veterans who
        // picked Level 3 have been rated anywhere from 1 to 9 here, so it never becomes the rating;
        // it is only shown to whoever is choosing one.
        m.put("selfRating", setOf("adulthockeyskillsrating", "hockeyskillsrating", "skillsrating",
                "skilllevel", "level"));
        m.put("roster", setOf("rostername", "roster"));
        m.put("veteranStatus", setOf("veteranstatus", "veteran", "isveteran", "status"));
        m.put("newToLeague", setOf("newtotheleague", "newtoleague", "newplayer", "newmember",
                "isnew"));
        m.put("buddyPick", setOf("buddypick", "obhlbuddypick", "buddy", "buddies",
                "buddyrequest", "buddypicks"));
        m.put("isRef", setOf("ref", "isref", "referee", "reffing", "wanttoref"));
        m.put("isGm", setOf("gm", "isgm", "generalmanager", "captain", "iscaptain"));
        // Only ever turned into an age (see Ages). "Date" alone is when they signed up, not a birthday.
        m.put("birthDate", setOf("birthdate", "dateofbirth", "dob", "birthday", "born", "bday"));
        m.put("age", setOf("age", "playerage", "ageyears", "currentage"));
        return m;
    }

    private static Map<String, Integer> buildLegacyColumns() {
        Map<String, Integer> m = new LinkedHashMap<>();
        m.put("firstName", 0);
        m.put("lastName", 1);
        m.put("email", 2);
        m.put("position", 3);
        m.put("skillRating", 4);
        m.put("veteranStatus", 5);
        m.put("buddyPick", 6);
        m.put("isRef", 7);
        m.put("isGm", 8);
        return m;
    }

    private static Set<String> setOf(String... values) {
        return new HashSet<>(Arrays.asList(values));
    }

    /**
     * Reads a registration file into the people on it. Takes the CSV DaySmart gives out, and an
     * .xlsx such as the template. Which one it is comes from the contents, not the file name.
     *
     * <p>DaySmart does not say who referees, so that comes from {@code referees}. Ratings come from
     * the league being drafted and from no other.
     */
    public List<Map<String, Object>> parseRegistrationFile(MultipartFile file, long leagueId, Referees referees)
            throws IOException {
        List<List<String>> rows = readRows(file.getBytes());
        if (rows.isEmpty()) {
            return new ArrayList<>();
        }

        // The first row is always consumed as the header, matching prior behavior.
        Map<String, Integer> columns = resolveColumns(rows.getFirst());
        List<Map<String, Object>> players = playersIn(rows, columns);

        // With no headings to go by the columns were a guess. If that turned up nobody with an email,
        // this is some other file, and reading names out of it would only look like it had worked.
        if (columns == LEGACY_COLUMNS && players.stream().noneMatch(p -> ((String) p.get("email")).contains("@"))) {
            return new ArrayList<>();
        }

        enrichFromDatabase(players, leagueId);
        markReferees(players, referees);
        return players;
    }

    /**
     * Only the people who answered Yes to "New to the league?", as they are in the file. A blank is
     * not a Yes, and neither is a question DaySmart never put to them.
     */
    public List<Map<String, Object>> parseNewToLeague(MultipartFile file) throws IOException {
        List<List<String>> rows = readRows(file.getBytes());
        Map<String, Integer> columns = rows.isEmpty() ? Map.of() : resolveColumns(rows.getFirst());
        if (!columns.containsKey("newToLeague")) {
            throw new IOException("This file has no \u201cNew to the league?\u201d column.");
        }
        return playersIn(rows, columns).stream().filter(p -> Boolean.TRUE.equals(p.get("newToLeague"))).toList();
    }

    private List<Map<String, Object>> playersIn(List<List<String>> rows, Map<String, Integer> columns) {
        List<Map<String, Object>> players = new ArrayList<>();

        // Tracks emails already seen in this file so duplicates can be flagged.
        // email is the identity key on the board and the React key in the UI, so a
        // duplicate or blank silently collapses two people into one card.
        Set<String> seenEmails = new HashSet<>();
        LocalDate today = Ages.today();

        for (List<String> currentRow : rows.subList(1, rows.size())) {
            Map<String, Object> player = new HashMap<>();

            String firstName = stringAt(currentRow, columns, "firstName");
            String lastName = stringAt(currentRow, columns, "lastName");

            // Only add if we have at least a name
            if (firstName == null || firstName.isEmpty()) {
                continue;
            }

            String email = stringAt(currentRow, columns, "email");
            email = email == null ? "" : email.toLowerCase().trim();

            player.put("firstName", firstName);
            player.put("lastName", lastName == null ? "" : lastName);
            player.put("email", email);
            player.put("position", coercePosition(stringAt(currentRow, columns, "position")));
            player.put("skillRating", coerceSkill(stringAt(currentRow, columns, "skillRating")));

            boolean isVeteran = resolveVeteran(currentRow, columns);
            player.put("isVeteran", isVeteran);
            player.put("status", isVeteran ? "Veteran" : "Rookie");
            player.put("selfRating", orEmpty(stringAt(currentRow, columns, "selfRating")));
            player.put("newToLeague", coerceBoolean(stringAt(currentRow, columns, "newToLeague")));
            // DaySmart writes this when the question was never put to them. They are taken as
            // returning, the same as a blank, but somebody should look.
            player.put("newUnanswered",
                    "SIT_DEFAULT".equalsIgnoreCase(stringAt(currentRow, columns, "newToLeague")));
            player.put("onGoalieList",
                    orEmpty(stringAt(currentRow, columns, "roster")).toLowerCase().contains("goalie"));

            String buddyPick = stringAt(currentRow, columns, "buddyPick");
            player.put("buddyPick", buddyPick == null ? "" : buddyPick);
            player.put("isRef", coerceBoolean(stringAt(currentRow, columns, "isRef")));
            player.put("isGm", coerceBoolean(stringAt(currentRow, columns, "isGm")));
            player.put("age", Ages.of(stringAt(currentRow, columns, "birthDate"),
                    stringAt(currentRow, columns, "age"), today));

            // Diagnostics rather than rejections: the row is still imported so nobody
            // silently disappears from the pool, but the problem is carried forward.
            if (email.isEmpty()) {
                player.put("importWarning", "No email address — this player cannot be "
                        + "matched to an existing profile and may collide with other "
                        + "email-less rows.");
            } else if (!seenEmails.add(email)) {
                player.put("importWarning", "Duplicate email in this file (" + email
                        + ") — only one of these rows will survive onto the board.");
            }

            players.add(player);
        }
        return players;
    }

    /**
     * Maps canonical field names to column indices by reading the header row. Returns the
     * legacy fixed mapping when the header resolves neither name column, which is the
     * signal that this file has no usable header (or an entirely unknown vocabulary).
     */
    private Map<String, Integer> resolveColumns(List<String> headerRow) {
        Map<String, Integer> resolved = new LinkedHashMap<>();

        for (int i = 0; i < headerRow.size(); i++) {
            String normalized = normalizeHeader(headerRow.get(i));
            if (normalized.isEmpty()) {
                continue;
            }
            // A form can spell the format out, as in "Birth Date (MM/DD/YYYY)".
            if ((normalized.startsWith("birthdate") || normalized.startsWith("dateofbirth"))
                    && !resolved.containsKey("birthDate")) {
                resolved.put("birthDate", i);
                continue;
            }
            for (Map.Entry<String, Set<String>> entry : FIELD_ALIASES.entrySet()) {
                // First column to claim a field wins, so a stray later column with a
                // similar name cannot displace the real one.
                if (entry.getValue().contains(normalized) && !resolved.containsKey(entry.getKey())) {
                    resolved.put(entry.getKey(), i);
                    break;
                }
            }
        }

        if (!resolved.containsKey("firstName") || !resolved.containsKey("lastName")) {
            return LEGACY_COLUMNS;
        }
        return resolved;
    }

    private String normalizeHeader(String raw) {
        if (raw == null) {
            return "";
        }
        return raw.toLowerCase().replaceAll("[^a-z0-9]", "");
    }

    private String stringAt(List<String> row, Map<String, Integer> columns, String field) {
        Integer index = columns.get(field);
        return index == null || index >= row.size() ? null : row.get(index).trim();
    }

    private static String orEmpty(String value) {
        return value == null ? "" : value;
    }

    private List<List<String>> readRows(byte[] bytes) throws IOException {
        if (bytes.length > 3 && bytes[0] == (byte) 0xD0 && bytes[1] == (byte) 0xCF) {
            throw new IOException("This is an old Excel .xls file. Save it as .xlsx or .csv and try again.");
        }
        // Every .xlsx is a zip file, and those start with PK.
        if (bytes.length < 2 || bytes[0] != 'P' || bytes[1] != 'K') {
            return CsvRows.read(bytes);
        }
        List<List<String>> rows = new ArrayList<>();
        try (Workbook workbook = new XSSFWorkbook(new ByteArrayInputStream(bytes))) {
            for (org.apache.poi.ss.usermodel.Row row : workbook.getSheetAt(0)) {
                List<String> values = new ArrayList<>();
                for (int i = 0; i < row.getLastCellNum(); i++) {
                    values.add(getCellValue(row.getCell(i)));
                }
                rows.add(values);
            }
        } catch (IOException | RuntimeException e) {
            throw new IOException("This file could not be read. Download it from DaySmart again and try that one.", e);
        }
        return rows;
    }

    /**
     * Veteran status arrives one of two ways: an explicit status column, or an inverted
     * "New to the league?" column. An explicit column wins when both are present.
     */
    private boolean resolveVeteran(List<String> row, Map<String, Integer> columns) {
        String status = stringAt(row, columns, "veteranStatus");
        if (status != null && !status.isEmpty()) {
            return status.equalsIgnoreCase("veteran");
        }
        if (columns.containsKey("newToLeague")) {
            return !coerceBoolean(stringAt(row, columns, "newToLeague"));
        }
        return false;
    }

    /**
     * Normalizes to the full words the frontend compares against by exact string equality
     * (p.position === 'Forward'). Unrecognized values pass through unchanged so the
     * operator can see and correct them rather than having them silently become forwards.
     */
    private String coercePosition(String raw) {
        if (raw == null || raw.trim().isEmpty()) {
            return "";
        }
        String p = raw.trim().toLowerCase();
        if (p.startsWith("f") || p.startsWith("c") || p.startsWith("w") || p.contains("forward")
                || p.contains("center") || p.contains("centre") || p.contains("wing")) {
            return "Forward";
        }
        if (p.startsWith("d") || p.contains("defense") || p.contains("defence")) {
            return "Defense";
        }
        if (p.startsWith("g") || p.contains("goal")) {
            return "Goalie";
        }
        return raw.trim();
    }

    private static final Pattern FIRST_INTEGER = Pattern.compile("\\d+");

    /**
     * Pulls the first integer out of the cell, so "Level 3", "3", and "Tier 3 (C)" all
     * yield 3. Returns 0 when there is no number, which is what the unrated-veteran
     * prompt in the UI keys off.
     */
    private Integer coerceSkill(String raw) {
        if (raw == null) {
            return 0;
        }
        Matcher m = FIRST_INTEGER.matcher(raw);
        if (!m.find()) {
            return 0;
        }
        try {
            return Integer.parseInt(m.group());
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private Boolean coerceBoolean(String raw) {
        if (raw == null) {
            return false;
        }
        String v = raw.trim().toLowerCase();
        return v.equals("yes") || v.equals("true") || v.equals("y") || v.equals("1")
                || v.equals("x") || v.equals("✓");
    }

    /**
     * Of two rows for the same person, the one whose rating should follow them onto the
     * board: a row with a rating that counts here, then the season that started later.
     *
     * Season ids are not in date order: past seasons brought over from DaySmart have higher
     * ids than the seasons that came after them, and no ratings. Ids only break ties, which
     * covers rows with no season and seasons that started on the same day.
     */
    private static BinaryOperator<Map<String, Object>> latestRated(List<Season> seasons,
            Predicate<Map<String, Object>> ratedHere) {
        Map<Long, LocalDate> startDates = new HashMap<>();
        for (Season season : seasons) {
            startDates.put(season.getId(), season.getStartDate());
        }
        return BinaryOperator.maxBy(Comparator
                .comparing((Map<String, Object> row) -> ratedHere.test(row))
                .thenComparing(row -> startDates.getOrDefault(asLong(row.get("seasonId")), LocalDate.MIN))
                .thenComparing(row -> asLong(row.get("seasonId")))
                .thenComparing(row -> asLong(row.get("id"))));
    }

    /**
     * Whether a row holds a rating from this league. Every league rates 1 to 10 on its own scale, so
     * a number from another one would put somebody on the board at the wrong level. A row with no
     * season could be from any league, so it does not count either. Nor does a tournament, which is
     * filed under a league but takes its ratings from its own entry list.
     *
     * 0 is what an unrated player was once stored as, so it does not count as a rating.
     */
    private static Predicate<Map<String, Object>> ratedIn(long leagueId, List<Season> seasons) {
        Set<Long> leagueSeasons = seasons.stream()
                .filter(s -> Season.TYPE_LEAGUE.equals(s.getType()) && Objects.equals(s.getLeagueDefinitionId(), leagueId))
                .map(Season::getId).collect(Collectors.toSet());
        return row -> asLong(row.get("skillRating")) > 0 && leagueSeasons.contains(asLong(row.get("seasonId")));
    }

    /** Missing or non-numeric sorts oldest, so a real row always beats one without a season. */
    private static long asLong(Object value) {
        return value instanceof Number ? ((Number) value).longValue() : Long.MIN_VALUE;
    }

    /**
     * Overrides skill ratings from the database where this league has rated the player before,
     * and flags name-matches-with-a-different-email for operator confirmation. People are
     * recognized whatever league they played in. Only the rating has to be from this one.
     */
    private void enrichFromDatabase(List<Map<String, Object>> players, long leagueId) {
        List<Map<String, Object>> dbPlayers;
        try {
            dbPlayers = statsClient.getAllPlayers();
        } catch (RuntimeException e) {
            // Carrying on would show every returning player as unrated, and somebody would
            // re-rate a hundred people by hand before noticing.
            throw new DraftRefusedException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Existing ratings could not be looked up just now. Try the file again in a minute.");
        }
        Map<String, Map<String, Object>> emailToPlayer = new HashMap<>();
        Map<String, Map<String, Object>> nameToPlayer = new HashMap<>();
        List<Season> seasons = seasonRepository.findAll();
        Predicate<Map<String, Object>> ratedHere = ratedIn(leagueId, seasons);
        BinaryOperator<Map<String, Object>> latestRated = latestRated(seasons, ratedHere);

        // A person has one players row PER SEASON, so several rows share an email and
        // their ratings differ. Keep the most recent one this league has rated.
        //
        // This used to be a plain put(), i.e. whichever row the unordered findAll()
        // happened to return last. Measured against real data that picked the older
        // season's rating about half the time -- a player whose rating had been revised
        // down came onto the board at their previous value.
        for (Map<String, Object> dbPlayer : dbPlayers) {
            if (dbPlayer.get("email") != null) {
                emailToPlayer.merge(dbPlayer.get("email").toString().toLowerCase().trim(),
                        dbPlayer, latestRated);
            }
            if (dbPlayer.get("firstName") != null && dbPlayer.get("lastName") != null) {
                String nameKey = dbPlayer.get("firstName").toString().toLowerCase().trim() + " "
                        + dbPlayer.get("lastName").toString().toLowerCase().trim();
                nameToPlayer.merge(nameKey, dbPlayer, latestRated);
            }
        }

        for (Map<String, Object> player : players) {
            player.put("ratingFoundInDb", false);
            player.put("potentialMatchFound", false);

            String email = player.get("email") != null
                    ? player.get("email").toString().toLowerCase().trim()
                    : "";
            if (!email.isEmpty() && !emailToPlayer.containsKey(email)) {
                // An address they used before. The board gets the one the site uses for them now.
                String current = knownPeople.currentEmail(email, (String) player.get("firstName"), (String) player.get("lastName"));
                if (!email.equalsIgnoreCase(current)) {
                    email = current.toLowerCase().trim();
                    player.put("email", email);
                }
            }
            String nameKey = "";
            if (player.get("firstName") != null && player.get("lastName") != null) {
                nameKey = player.get("firstName").toString().toLowerCase().trim() + " "
                        + player.get("lastName").toString().toLowerCase().trim();
            }

            if (!email.isEmpty() && emailToPlayer.containsKey(email)) {
                Map<String, Object> matchedDbPlayer = emailToPlayer.get(email);
                if (ratedHere.test(matchedDbPlayer)) {
                    player.put("skillRating", ((Number) matchedDbPlayer.get("skillRating")).intValue());
                    player.put("ratingFoundInDb", true);
                }
                if (matchedDbPlayer.get("id") != null) {
                    player.put("dbId", ((Number) matchedDbPlayer.get("id")).longValue());
                }
            } else if (!nameKey.isEmpty() && nameToPlayer.containsKey(nameKey)) {
                Map<String, Object> matchedDbPlayer = nameToPlayer.get(nameKey);
                player.put("potentialMatchFound", true);
                if (matchedDbPlayer.get("id") != null) {
                    player.put("potentialMatchId", ((Number) matchedDbPlayer.get("id")).longValue());
                }
                if (matchedDbPlayer.get("email") != null) {
                    player.put("potentialMatchEmail", matchedDbPlayer.get("email").toString());
                }
                if (ratedHere.test(matchedDbPlayer)) {
                    player.put("potentialMatchSkill", ((Number) matchedDbPlayer.get("skillRating")).intValue());
                }
            }
        }
    }

    /**
     * Marks everyone whose email belongs to a referee. A sign-up that only shares a referee's
     * name is left to "is this the same person?", which brings the role over on a yes.
     */
    private static void markReferees(List<Map<String, Object>> players, Referees referees) {
        for (Map<String, Object> player : players) {
            if (referees.has((String) player.get("email"))) {
                player.put("isRef", true);
                continue;
            }
            if (Boolean.TRUE.equals(player.get("potentialMatchFound"))) {
                player.put("potentialMatchIsRef", referees.has((String) player.get("potentialMatchEmail")));
            } else if (!player.containsKey("dbId")) {
                // A referee who has never played has no player record to match on.
                String email = referees.emailOf((player.get("firstName") + " " + player.get("lastName"))
                        .toLowerCase().trim());
                if (email != null) {
                    player.put("potentialMatchFound", true);
                    player.put("potentialMatchEmail", email);
                    player.put("potentialMatchIsRef", true);
                }
            }
        }
    }

    private String getCellValue(Cell cell) {
        if (cell == null)
            return "";
        switch (cell.getCellType()) {
            case STRING:
                return cell.getStringCellValue();
            case NUMERIC:
                // A date cell holds a day count, which would read as a number.
                if (DateUtil.isCellDateFormatted(cell)) {
                    return cell.getLocalDateTimeCellValue().toLocalDate().toString();
                }
                return String.valueOf((int) cell.getNumericCellValue());
            case BOOLEAN:
                return String.valueOf(cell.getBooleanCellValue());
            case FORMULA:
                // Read the cached result rather than evaluating; registration exports
                // occasionally carry formula cells for concatenated names.
                try {
                    return cell.getStringCellValue();
                } catch (IllegalStateException e) {
                    return String.valueOf((int) cell.getNumericCellValue());
                }
            default:
                return "";
        }
    }
}
