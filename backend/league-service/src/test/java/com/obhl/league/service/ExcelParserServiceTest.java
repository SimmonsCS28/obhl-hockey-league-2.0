package com.obhl.league.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;

import com.obhl.league.client.StatsClient;
import com.obhl.league.model.Season;
import com.obhl.league.repository.SeasonRepository;

/**
 * The registration import is a once-a-year, high-stakes operation: if the column mapping
 * is wrong the whole draft pool is silently garbage. These tests pin both the header-alias
 * path and the legacy positional fallback.
 */
@ExtendWith(MockitoExtension.class)
class ExcelParserServiceTest {

    @Mock
    private StatsClient statsClient;

    @Mock
    private SeasonRepository seasonRepository;

    @Mock
    private KnownPeople knownPeople;

    /** Two leagues that rate the same people on scales of their own. */
    private static final long C = 1L;
    private static final long D = 3L;

    private ExcelParserService service;

    @BeforeEach
    void setUp() {
        service = new ExcelParserService(statsClient, seasonRepository, knownPeople);
        // Most tests only care about parsing, so the DB contributes nothing. The
        // rating-resolution tests below stub getAllPlayers() themselves.
        lenient().when(statsClient.getAllPlayers()).thenReturn(Collections.emptyList());
        lenient().when(seasonRepository.findAll()).thenReturn(List.of(
                season(12L, C, "2026-01-08"), season(13L, C, "2026-05-07"), season(15L, C, "2026-09-10")));
        lenient().when(knownPeople.currentEmail(any(), any(), any())).thenAnswer(call -> call.getArgument(0));
    }

    /** DaySmart keeps the address somebody first signed up with, long after the site has a newer one. */
    @Test
    void aSignUpWithAnOlderAddressIsThePersonTheSiteKnows() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(List.of(dbPlayer(7L, 15L, "Pat", "Example", "pat.new@example.com", 8)));
        when(knownPeople.currentEmail("pat.old@example.com", "Pat", "Example")).thenReturn("Pat.New@example.com");

        Map<String, Object> pat = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Position" },
                { "Pat", "Example", "pat.old@example.com", "Forward" } })).get(0);

        assertThat(pat).containsEntry("email", "pat.new@example.com").containsEntry("skillRating", 8)
                .containsEntry("dbId", 7L).containsEntry("potentialMatchFound", false);
    }

    private List<Map<String, Object>> parse(MockMultipartFile file) throws java.io.IOException {
        return parse(file, C);
    }

    private List<Map<String, Object>> parse(MockMultipartFile file, long leagueId) throws java.io.IOException {
        return service.parseRegistrationFile(file, leagueId, LeagueReferees.Referees.NONE);
    }

    private Map<String, Object> dbPlayer(long id, Long seasonId, String first, String last,
            String email, Integer skill) {
        Map<String, Object> p = new HashMap<>();
        p.put("id", id);
        p.put("seasonId", seasonId);
        p.put("firstName", first);
        p.put("lastName", last);
        p.put("email", email);
        p.put("skillRating", skill);
        return p;
    }

    private Season season(long id, Long leagueId, String startDate) {
        Season s = new Season();
        s.setId(id);
        s.setLeagueDefinitionId(leagueId);
        s.setStartDate(LocalDate.parse(startDate));
        return s;
    }

    private MockMultipartFile workbookOf(String[][] rows) throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet("Sheet1");
            for (int r = 0; r < rows.length; r++) {
                Row row = sheet.createRow(r);
                for (int c = 0; c < rows[r].length; c++) {
                    row.createCell(c).setCellValue(rows[r][c]);
                }
            }
            wb.write(out);
            return new MockMultipartFile("file", "registration.xlsx",
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    out.toByteArray());
        }
    }

    @Test
    void parsesTheDownloadTemplateHeaders() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "preferred position", "Skill Rating",
                        "Veteran Status", "Buddy Pick", "Ref", "GM" },
                { "John", "Smith", "john.smith@example.com", "Forward", "7", "veteran", "", "n", "n" },
                { "Jane", "Doe", "jane.doe@example.com", "Defense", "5", "rookie", "John Smith", "n", "y" },
        }));

        assertThat(players).hasSize(2);

        Map<String, Object> john = players.get(0);
        assertThat(john.get("firstName")).isEqualTo("John");
        assertThat(john.get("email")).isEqualTo("john.smith@example.com");
        assertThat(john.get("position")).isEqualTo("Forward");
        assertThat(john.get("skillRating")).isEqualTo(7);
        assertThat(john.get("isVeteran")).isEqualTo(true);
        assertThat(john.get("status")).isEqualTo("Veteran");
        assertThat(john.get("isGm")).isEqualTo(false);

        Map<String, Object> jane = players.get(1);
        assertThat(jane.get("position")).isEqualTo("Defense");
        assertThat(jane.get("isVeteran")).isEqualTo(false);
        assertThat(jane.get("status")).isEqualTo("Rookie");
        assertThat(jane.get("buddyPick")).isEqualTo("John Smith");
        assertThat(jane.get("isGm")).isEqualTo(true);
    }

    /**
     * The shape of the real CustomRegistrationReport export: different column order,
     * unrelated leading columns, "Level N" ratings, an inverted veteran column, and no
     * Ref or GM columns at all.
     */
    @Test
    void parsesTheRealRegistrationExportHeaders() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "Team ID", "Roster Name", "Customer ID", "First Name", "Last Name", "Email",
                        "Phone", "New to the league?", "OBHL Buddy Pick",
                        "Adult Hockey Skills Rating", "Preferred Position", "Date" },
                { "12", "OBHL", "884", "Cole", "Simmons", "Cole@Example.com", "555-0100", "No",
                        "Dave Jones", "Level 3", "Forward", "2026-08-01" },
                { "12", "OBHL", "885", "Dave", "Jones", "dave@example.com", "555-0101", "Yes",
                        "", "Level 5", "Defence", "2026-08-01" },
        }));

        assertThat(players).hasSize(2);

        Map<String, Object> cole = players.get(0);
        assertThat(cole.get("firstName")).isEqualTo("Cole");
        // Email is lowercased at parse time; it is the identity key on the board.
        assertThat(cole.get("email")).isEqualTo("cole@example.com");
        // Their own opinion of themselves is carried along, never used as the rating.
        assertThat(cole.get("skillRating")).isEqualTo(0);
        assertThat(cole.get("selfRating")).isEqualTo("Level 3");
        assertThat(cole.get("position")).isEqualTo("Forward");
        assertThat(cole.get("buddyPick")).isEqualTo("Dave Jones");
        // "New to the league? = No" means they are a veteran.
        assertThat(cole.get("isVeteran")).isEqualTo(true);
        assertThat(cole.get("status")).isEqualTo("Veteran");
        // Absent columns default rather than throwing.
        assertThat(cole.get("isRef")).isEqualTo(false);
        assertThat(cole.get("isGm")).isEqualTo(false);

        Map<String, Object> dave = players.get(1);
        assertThat(dave.get("skillRating")).isEqualTo(0);
        assertThat(dave.get("position")).isEqualTo("Defense");
        assertThat(dave.get("isVeteran")).isEqualTo(false);
    }

    /** Laid out exactly like DaySmart's download: every field quoted, blanks sent as one space. */
    private MockMultipartFile daySmartCsv(String... rows) {
        String header = "\"Team ID\",\"Roster Name\",\"Customer ID\",\"First Name\",\"Last Name\",\"Email\","
                + "\"Phone\",\"New to the league?\",\"OBHL Buddy Pick\",\"Adult Hockey Skills Rating\","
                + "\"Please Check to Agree Here\",\"Preferred Position\",\"Date\"";
        return new MockMultipartFile("file", "CustomRegistrationReport.csv", "text/csv",
                (header + "\r\n" + String.join("\r\n", rows) + "\r\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test
    void readsTheDaySmartCsvAsDownloaded() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(1, 15L, "Ana", "Ruiz", "ana@example.com", 8)));
        List<Map<String, Object>> players = parse(daySmartCsv(
                "\"7\",\"Draft List 1\",\"1\",\"Ana\",\"Ruiz\",\"Ana@Example.com\",\"6085550100\",\" \","
                        + "\"Bo \"\"Buzz\"\" Lee, Cy Oh\",\"Level 3\",\"1\",\"Defense\",\"12/01/2026 06:07pm\"",
                "\"7\",\"Draft List 1\",\"2\",\"Bo\",\"Lee\",\"bo@example.com\",\"6085550101\",\"Yes\","
                        + "\"José\nand friends\",\"Level 4\",\"1\",\"Forward\",\"12/01/2026 06:07pm\"",
                "\"7\",\"Goalie list\",\"3\",\"Cy\",\"Oh\",\"cy@example.com\",\"6085550102\",\"SIT_DEFAULT\","
                        + "\" \",\" \",\"1\",\" \",\"12/01/2026 06:07pm\""));

        assertThat(players).hasSize(3);
        assertThat(players.get(0)).containsEntry("isVeteran", true).containsEntry("skillRating", 8)
                .containsEntry("ratingFoundInDb", true).containsEntry("selfRating", "Level 3")
                .containsEntry("buddyPick", "Bo \"Buzz\" Lee, Cy Oh").containsEntry("position", "Defense")
                .containsEntry("newUnanswered", false);
        assertThat(players.get(1)).containsEntry("isVeteran", false).containsEntry("skillRating", 0)
                .containsEntry("buddyPick", "José\nand friends");
        assertThat(players.get(2)).containsEntry("isVeteran", true).containsEntry("newUnanswered", true)
                .containsEntry("onGoalieList", true).containsEntry("buddyPick", "");
    }

    @Test
    void readsACsvSavedByExcelOnWindows() throws Exception {
        byte[] bytes = "First Name,Last Name,Email\r\nZoë,Quinn,zoe@example.com\r\n"
                .getBytes(java.nio.charset.Charset.forName("windows-1252"));
        List<Map<String, Object>> players = parse(
                new MockMultipartFile("file", "list.csv", "text/csv", bytes));
        assertThat(players).singleElement().satisfies(p -> assertThat(p.get("firstName")).isEqualTo("Zoë"));
    }

    @Test
    void aStoredZeroIsNotARating() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(1, 12L, "Ana", "Ruiz", "ana@example.com", 6),
                dbPlayer(2, 15L, "Ana", "Ruiz", "ana@example.com", 0),
                dbPlayer(3, 15L, "Bo", "Lee", "bo@example.com", 0)));
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email" },
                { "Ana", "Ruiz", "ana@example.com" }, { "Bo", "Lee", "bo@example.com" } }));
        assertThat(players.get(0)).containsEntry("skillRating", 6).containsEntry("ratingFoundInDb", true);
        assertThat(players.get(1)).containsEntry("skillRating", 0).containsEntry("ratingFoundInDb", false);
    }

    @Test
    void stopsWhenRatingsCannotBeLookedUp() throws Exception {
        when(statsClient.getAllPlayers()).thenThrow(new IllegalStateException("down"));
        MockMultipartFile file = workbookOf(new String[][] { { "First Name", "Last Name" }, { "Ana", "Ruiz" } });
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> parse(file))
                .isInstanceOf(DraftRefusedException.class).hasMessageContaining("ratings could not be looked up");
    }

    @Test
    void toleratesReorderedColumns() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "GM", "Email", "Skill Rating", "Last Name", "First Name", "Preferred Position" },
                { "yes", "a@b.com", "9", "Zed", "Amy", "Defense" },
        }));

        assertThat(players).hasSize(1);
        Map<String, Object> amy = players.get(0);
        assertThat(amy.get("firstName")).isEqualTo("Amy");
        assertThat(amy.get("lastName")).isEqualTo("Zed");
        assertThat(amy.get("skillRating")).isEqualTo(9);
        assertThat(amy.get("position")).isEqualTo("Defense");
        assertThat(amy.get("isGm")).isEqualTo(true);
    }

    /**
     * A file whose header resolves nothing must still import via the original fixed
     * column order, so previously-working files keep working.
     */
    @Test
    void fallsBackToPositionalMappingWhenHeadersAreUnrecognizable() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "col1", "col2", "col3", "col4", "col5", "col6", "col7", "col8", "col9" },
                { "Pat", "Kane", "pat@example.com", "Forward", "8", "veteran", "Bud Dy", "y", "n" },
        }));

        assertThat(players).hasSize(1);
        Map<String, Object> pat = players.get(0);
        assertThat(pat.get("firstName")).isEqualTo("Pat");
        assertThat(pat.get("lastName")).isEqualTo("Kane");
        assertThat(pat.get("email")).isEqualTo("pat@example.com");
        assertThat(pat.get("skillRating")).isEqualTo(8);
        assertThat(pat.get("isVeteran")).isEqualTo(true);
        assertThat(pat.get("buddyPick")).isEqualTo("Bud Dy");
        assertThat(pat.get("isRef")).isEqualTo(true);
    }

    @Test
    void findsNobodyInAFileThatIsNotARegistration() throws Exception {
        assertThat(parse(new MockMultipartFile("file", "scores.csv", "text/csv",
                "Team,Wins,Losses\r\nIce Owls,4,2\r\nLake Loons,3,3\r\n".getBytes()))).isEmpty();
    }

    @Test
    void flagsBlankAndDuplicateEmailsWithoutDroppingRows() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email" },
                { "No", "Email", "" },
                { "First", "Copy", "dupe@example.com" },
                { "Second", "Copy", "DUPE@example.com" },
        }));

        // Nobody is silently dropped -- the operator has to be able to see the problem.
        assertThat(players).hasSize(3);
        assertThat(players.get(0).get("importWarning").toString()).contains("No email");
        assertThat(players.get(1)).doesNotContainKey("importWarning");
        // Duplicate detection is case-insensitive, matching the lowercasing at parse time.
        assertThat(players.get(2).get("importWarning").toString()).contains("Duplicate email");
    }

    @Test
    void skipsRowsWithoutAFirstName() throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email" },
                { "Real", "Person", "real@example.com" },
                { "", "", "" },
        }));

        assertThat(players).hasSize(1);
        assertThat(players.get(0).get("firstName")).isEqualTo("Real");
    }
    /**
     * A person has one row per season. The older row is returned LAST here on purpose:
     * that is the ordering that used to win, and it meant a player whose rating had been
     * revised down was imported at their previous, higher value.
     */
    @Test
    void takesTheRatingFromTheMostRecentSeason() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(300L, 13L, "Aaron", "Krehbiel", "krehwen@example.com", 3),
                dbPlayer(165L, 12L, "Aaron", "Krehbiel", "krehwen@example.com", 5)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Aaron", "Krehbiel", "krehwen@example.com", "1" },
        }));

        assertThat(players.get(0).get("skillRating")).isEqualTo(3);
        assertThat(players.get(0).get("ratingFoundInDb")).isEqualTo(true);
        assertThat(players.get(0).get("dbId")).isEqualTo(300L);
    }

    /** Past seasons added later carry higher ids than the seasons that came after them. */
    @Test
    void goesByWhenTheSeasonStartedRatherThanItsId() throws Exception {
        when(seasonRepository.findAll()).thenReturn(List.of(
                season(15L, C, "2026-09-10"), season(42L, C, "2025-09-05")));
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(1900L, 42L, "Rory", "Vale", "rory@example.com", 3),
                dbPlayer(410L, 15L, "Rory", "Vale", "rory@example.com", 6)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Rory", "Vale", "rory@example.com", "1" },
        }));

        assertThat(players.get(0).get("skillRating")).isEqualTo(6);
        assertThat(players.get(0).get("dbId")).isEqualTo(410L);
    }

    /**
     * Someone's latest row can have no rating (another league that doesn't rate players, or a
     * past season brought over without them). That must not hide the rating they do have.
     */
    @Test
    void looksPastSeasonsWithNoRating() throws Exception {
        when(seasonRepository.findAll()).thenReturn(List.of(season(13L, C, "2026-05-07"),
                season(15L, C, "2026-09-10"), season(20L, D, "2026-09-13"), season(42L, C, "2025-09-05")));
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(1900L, 42L, "Rory", "Vale", "rory@example.com", null),
                dbPlayer(800L, 20L, "Rory", "Vale", "rory@example.com", null),
                dbPlayer(410L, 15L, "Rory", "Vale", "rory@example.com", 6),
                dbPlayer(300L, 13L, "Rory", "Vale", "rory@example.com", 5)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Rory", "Vale", "rory@example.com", "1" },
                { "Rory", "Vale", "new.address@example.com", "1" },
        }));

        assertThat(players.get(0).get("ratingFoundInDb")).isEqualTo(true);
        assertThat(players.get(0).get("skillRating")).isEqualTo(6);
        // The name match offers the same rating.
        assertThat(players.get(1).get("potentialMatchSkill")).isEqualTo(6);
    }

    /** With no rating in any season, the operator still has to be asked for one. */
    @Test
    void reportsNoRatingWhenNoSeasonHasOne() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(1900L, 42L, "Rory", "Vale", "rory@example.com", null),
                dbPlayer(800L, 20L, "Rory", "Vale", "rory@example.com", null)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Rory", "Vale", "rory@example.com", "4" },
        }));

        assertThat(players.get(0).get("ratingFoundInDb")).isEqualTo(false);
        assertThat(players.get(0).get("skillRating")).isEqualTo(4);
    }

    /** Same season on both rows: the higher id is the later one. */
    @Test
    void fallsBackToTheHigherIdWhenSeasonCannotDecide() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(500L, 15L, "Pat", "Kane", "pat@example.com", 9),
                dbPlayer(120L, 15L, "Pat", "Kane", "pat@example.com", 4)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Pat", "Kane", "pat@example.com", "1" },
        }));

        assertThat(players.get(0).get("skillRating")).isEqualTo(9);
    }

    /** A row with no season never counts, whichever order they arrive in. */
    @Test
    void prefersARowWithASeasonOverOneWithout() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(900L, null, "Sam", "Bell", "sam@example.com", 2),
                dbPlayer(100L, 13L, "Sam", "Bell", "sam@example.com", 7)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Sam", "Bell", "sam@example.com", "1" },
        }));

        assertThat(players.get(0).get("skillRating")).isEqualTo(7);
    }

    /** The name-match path offers a rating too, and must pick the recent one as well. */
    @Test
    void offersTheMostRecentRatingOnANameMatch() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(299L, 13L, "Chris", "Lewis", "old.address@example.com", 7),
                dbPlayer(138L, 12L, "Chris", "Lewis", "older.address@example.com", 6)));

        List<Map<String, Object>> players = parse(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Skill Rating" },
                { "Chris", "Lewis", "brand.new@example.com", "1" },
        }));

        assertThat(players.get(0).get("potentialMatchFound")).isEqualTo(true);
        assertThat(players.get(0).get("potentialMatchSkill")).isEqualTo(7);
        assertThat(players.get(0).get("potentialMatchId")).isEqualTo(299L);
    }

    // ---- Every league rates on its own scale, so a rating never leaves the league it was given in ----

    private static final String[][] LEE_SIGNS_UP = {
            { "First Name", "Last Name", "Email" },
            { "Lee", "Marsh", "lee@example.com" },          // the address the site knows
            { "Lee", "Marsh", "lee.again@example.com" } };  // a new one, so only the name matches

    /** Checks what both of Lee's sign-ups are offered in one league. Null is no rating. */
    private void leeIsOffered(long leagueId, Integer rating) throws Exception {
        List<Map<String, Object>> players = parse(workbookOf(LEE_SIGNS_UP), leagueId);

        // Recognized either way. Only the rating depends on the league.
        assertThat(players.get(0)).containsKey("dbId").containsEntry("potentialMatchFound", false)
                .containsEntry("ratingFoundInDb", rating != null).containsEntry("skillRating", rating == null ? 0 : rating);
        assertThat(players.get(1)).containsEntry("potentialMatchFound", true)
                .containsEntry("potentialMatchEmail", "lee@example.com").containsKey("potentialMatchId")
                .containsEntry("skillRating", 0);
        assertThat(players.get(1).get("potentialMatchSkill")).isEqualTo(rating);
    }

    @Test
    void eachLeagueGetsItsOwnRatingWhicheverSeasonIsNewer() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(410L, 15L, "Lee", "Marsh", "lee@example.com", 4),
                dbPlayer(820L, 20L, "Lee", "Marsh", "lee@example.com", 9)));

        for (String startOfD : List.of("2026-01-04", "2026-11-01")) {   // before and after the C season
            when(seasonRepository.findAll()).thenReturn(List.of(season(15L, C, "2026-09-10"), season(20L, D, startOfD)));
            leeIsOffered(C, 4);
            leeIsOffered(D, 9);
        }
    }

    @Test
    void aPlayerRatedOnlyInAnotherLeagueIsKnownButUnrated() throws Exception {
        when(seasonRepository.findAll()).thenReturn(List.of(season(15L, C, "2026-09-10"), season(20L, D, "2026-09-13")));
        when(statsClient.getAllPlayers()).thenReturn(List.of(dbPlayer(410L, 15L, "Lee", "Marsh", "lee@example.com", 4)));

        leeIsOffered(D, null);
        leeIsOffered(C, 4);
    }

    /** Nobody can say whose scale such a number is on. */
    @Test
    void aRatingWithNoLeagueIsNotUsed() throws Exception {
        when(seasonRepository.findAll()).thenReturn(List.of(season(15L, C, "2026-09-10"), season(30L, null, "2026-10-01")));
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(900L, null, "Lee", "Marsh", "lee@example.com", 2),
                dbPlayer(901L, 30L, "Lee", "Marsh", "lee@example.com", 3),
                dbPlayer(902L, 77L, "Lee", "Marsh", "lee@example.com", 5)));   // a season that is gone

        leeIsOffered(C, null);
    }

    /** A tournament is filed under a league (migration 075), but its ratings come from its own entry list. */
    @Test
    void aTournamentRatingIsNotTheLeaguesRating() throws Exception {
        Season tournament = season(30L, C, "2026-10-01");
        tournament.setType(Season.TYPE_TOURNAMENT);
        when(seasonRepository.findAll()).thenReturn(List.of(season(15L, C, "2026-09-10"), tournament));
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(410L, 15L, "Lee", "Marsh", "lee@example.com", 4),
                dbPlayer(905L, 30L, "Lee", "Marsh", "lee@example.com", 8)));

        leeIsOffered(C, 4);
    }

    /** Of two people with one name, the one this league has rated is the likelier match. */
    @Test
    void aNameMatchOffersSomebodysOwnEmailAndRatingTogether() throws Exception {
        when(seasonRepository.findAll()).thenReturn(List.of(season(15L, C, "2026-09-10"), season(20L, D, "2026-01-04")));
        when(statsClient.getAllPlayers()).thenReturn(List.of(
                dbPlayer(410L, 15L, "Lee", "Marsh", "lee.c@example.com", 4),
                dbPlayer(820L, 20L, "Lee", "Marsh", "lee.d@example.com", 9)));

        Map<String, Object> lee = parse(workbookOf(LEE_SIGNS_UP), D).get(1);
        assertThat(lee).containsEntry("potentialMatchEmail", "lee.d@example.com").containsEntry("potentialMatchId", 820L)
                .containsEntry("potentialMatchSkill", 9);
    }

    // ---- Referees come from the league role, not from the file ----

    @Test
    void refereesAreFoundByEmailAndNeverByNameAlone() throws Exception {
        when(statsClient.getAllPlayers()).thenReturn(Arrays.asList(
                dbPlayer(1, 9L, "Tim", "Hall", "tim.one@example.test", 5),
                dbPlayer(2, 9L, "Tim", "Hall", "tim.two@example.test", 6),
                dbPlayer(3, 9L, "Ana", "Ruiz", "old.ana@example.test", 7),
                dbPlayer(4, 9L, "Bo", "Lee", "old.bo@example.test", 4)));

        List<Map<String, Object>> players = service.parseRegistrationFile(workbookOf(new String[][] {
                { "First Name", "Last Name", "Email", "Position" },
                { "Tim", "Hall", "TIM.ONE@example.test", "F" },   // the referee
                { "Tim", "Hall", "tim.two@example.test", "F" },   // another player with that name
                { "Ana", "Ruiz", "new.ana@example.test", "F" },   // a referee under a new email
                { "Bo", "Lee", "new.bo@example.test", "F" },      // not a referee, new email
                { "Kit", "Moss", "kit@example.test", "D" },       // a referee who has never played
        }), C, new LeagueReferees.Referees(Map.of(
                "tim.one@example.test", "tim hall", "old.ana@example.test", "ana ruiz", "ref.kit@example.test", "kit moss")));

        assertThat(players).extracting(p -> p.get("isRef")).containsExactly(true, false, false, false, false);
        assertThat(players).extracting(p -> p.get("potentialMatchFound")).containsExactly(false, false, true, true, true);
        assertThat(players).extracting(p -> p.get("potentialMatchIsRef")).containsExactly(null, null, true, false, true);
        assertThat(players.get(4).get("potentialMatchEmail")).isEqualTo("ref.kit@example.test");
    }

    @Test
    void theDraftSkateOnlyGetsWhoSaidYesToBeingNew() throws Exception {
        List<Map<String, Object>> rookies = service.parseNewToLeague(csv("""
                First Name,Last Name,Email,New to the league?,Preferred Position
                Ana,Ruiz,ANA@example.com,Yes,Defense
                Bo,Lee,bo@example.com,No,Forward
                Cy,Oh,cy@example.com,SIT_DEFAULT,Forward
                Di,Fox,di@example.com,,Forward
                Ed,Kim,ed@example.com, yes ,Forward
                """));

        assertThat(rookies).extracting(p -> p.get("firstName")).containsExactly("Ana", "Ed");
        assertThat(rookies.getFirst()).containsEntry("lastName", "Ruiz").containsEntry("email", "ana@example.com")
                .containsEntry("position", "Defense");
    }

    @Test
    void aFileThatNeverAsksWhoIsNewIsRefusedForTheDraftSkate() {
        assertThatThrownBy(() -> service.parseNewToLeague(csv("First Name,Last Name,Email\nAna,Ruiz,ana@example.com\n")))
                .isInstanceOf(java.io.IOException.class).hasMessageContaining("New to the league?");
    }

    @Test
    void aBirthDateBecomesAnAgeAndTheSignUpDateDoesNot() throws Exception {
        LocalDate today = Ages.today();
        String born = today.minusYears(34).toString();
        List<Map<String, Object>> rows = parse(csv("First Name,Last Name,Email,Date,Birth Date (MM/DD/YYYY)\n"
                + "Ana,Ruiz,ana@example.com,12/04/2026 01:33pm," + born + "\n"
                + "Bo,Lee,bo@example.com,12/04/2026 01:40pm,\n"));

        assertThat(rows.get(0)).containsEntry("age", 34);
        assertThat(rows.get(1)).containsEntry("age", null);
    }

    @Test
    void aFileWithNoBirthDateHasNoAges() throws Exception {
        List<Map<String, Object>> rows = parse(csv("First Name,Last Name,Email,Date\nAna,Ruiz,ana@example.com,12/04/2026 01:33pm\n"));
        assertThat(rows.getFirst()).containsEntry("age", null);
    }

    @Test
    void anExcelDateCellIsReadAsADate() throws Exception {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = wb.createSheet();
            Row header = sheet.createRow(0);
            String[] names = { "First Name", "Last Name", "Email", "DOB" };
            for (int i = 0; i < names.length; i++) {
                header.createCell(i).setCellValue(names[i]);
            }
            Row row = sheet.createRow(1);
            row.createCell(0).setCellValue("Ana");
            row.createCell(1).setCellValue("Ruiz");
            row.createCell(2).setCellValue("ana@example.com");
            var dated = wb.createCellStyle();
            dated.setDataFormat(wb.getCreationHelper().createDataFormat().getFormat("m/d/yyyy"));
            var cell = row.createCell(3);
            cell.setCellValue(Ages.today().minusYears(41));
            cell.setCellStyle(dated);
            wb.write(out);

            List<Map<String, Object>> rows = parse(new MockMultipartFile("file", "r.xlsx", null, out.toByteArray()));
            assertThat(rows.getFirst()).containsEntry("age", 41);
        }
    }

    @Test
    void birthDatesAreReadTheAmericanWay() {
        LocalDate today = LocalDate.of(2026, 12, 29);
        assertThat(Ages.birthDate("03/04/1990", today)).isEqualTo(LocalDate.of(1990, 3, 4));
        assertThat(Ages.birthDate("3/4/90", today)).isEqualTo(LocalDate.of(1990, 3, 4));
        assertThat(Ages.birthDate("3/4/05", today)).isEqualTo(LocalDate.of(2005, 3, 4));
        assertThat(Ages.birthDate("25/12/1990", today)).isEqualTo(LocalDate.of(1990, 12, 25));
        assertThat(Ages.birthDate("1990-03-04 12:00:00", today)).isEqualTo(LocalDate.of(1990, 3, 4));
        assertThat(Ages.birthDate("02/30/1990", today)).isNull();
        assertThat(Ages.birthDate("unknown", today)).isNull();

        // The day before the birthday they are still the younger age.
        assertThat(Ages.of("12/30/1990", null, today)).isEqualTo(35);
        assertThat(Ages.of("12/29/1990", null, today)).isEqualTo(36);
        assertThat(Ages.of("", " 28 ", today)).isEqualTo(28);
        assertThat(Ages.of("12/29/2025", null, today)).isNull();   // a typo, not a one-year-old
        assertThat(Ages.of("", "n/a", today)).isNull();
    }

    private static MockMultipartFile csv(String text) {
        return new MockMultipartFile("file", "registration.csv", "text/csv", text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
}
