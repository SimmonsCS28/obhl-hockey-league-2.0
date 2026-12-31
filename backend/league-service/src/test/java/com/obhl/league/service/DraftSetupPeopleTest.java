package com.obhl.league.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;

import com.obhl.league.service.DraftSetupService.Person;

/**
 * Finding people who are not in the sign-up file, for the GM page. Runs the real queries, on just
 * the columns they read. A rating has to come from the league being drafted, because every league
 * rates on its own scale.
 */
class DraftSetupPeopleTest {

    private static final long C = 1;
    private static final long D = 3;

    private SingleConnectionDataSource database;
    private JdbcTemplate jdbc;
    private DraftSetupService service;

    @BeforeEach
    void setUp() {
        database = new SingleConnectionDataSource("jdbc:h2:mem:;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH", true);
        jdbc = new JdbcTemplate(database);
        jdbc.execute("CREATE TABLE seasons(id bigint, league_definition_id bigint, type varchar(20), start_date date)");
        jdbc.execute("CREATE TABLE teams(id bigint, season_id bigint, gm_id bigint)");
        jdbc.execute("""
                CREATE TABLE players(id bigint, season_id bigint, first_name varchar(50), last_name varchar(50),
                    email varchar(255), position varchar(10), skill_rating integer)
                """);
        season(15, C, "LEAGUE", "2026-09-10");
        LeagueReferees referees = mock(LeagueReferees.class);
        when(referees.of(anyLong())).thenReturn(LeagueReferees.Referees.NONE);
        service = new DraftSetupService(jdbc, null, referees);
    }

    @AfterEach
    void tearDown() {
        database.destroy();
    }

    private void season(long id, Long leagueId, String type, String startDate) {
        jdbc.update("INSERT INTO seasons VALUES(?,?,?,CAST(? AS date))", id, leagueId, type, startDate);
    }

    private void lee(long id, Long seasonId, String position, Integer rating) {
        jdbc.update("INSERT INTO players VALUES(?,?,'Lee','Marsh','Lee@example.com',?,?)", id, seasonId, position, rating);
    }

    private Person found(long leagueId) {
        List<Person> people = service.findPeople(leagueId, "lee ma");
        assertThat(people).hasSize(1);
        assertThat(people.getFirst().email()).isEqualTo("lee@example.com");
        return people.getFirst();
    }

    @Test
    void eachLeagueSeesItsOwnRatingWhicheverSeasonIsNewer() {
        season(20, D, "LEAGUE", "2026-11-01");
        lee(410, 15L, "F", 4);
        lee(820, 20L, "D", 9);
        assertThat(found(C).skillRating()).isEqualTo(4);
        assertThat(found(D).skillRating()).isEqualTo(9);
        // The rest is still from the latest season they played anywhere.
        assertThat(found(C).position()).isEqualTo("D");

        jdbc.update("UPDATE seasons SET start_date=DATE '2026-01-04' WHERE id=20");
        assertThat(found(C).skillRating()).isEqualTo(4);
        assertThat(found(D).skillRating()).isEqualTo(9);
    }

    @Test
    void somebodyRatedOnlyInAnotherLeagueIsFoundWithoutARating() {
        lee(410, 15L, "F", 4);
        assertThat(found(D).skillRating()).isNull();
        assertThat(found(C).skillRating()).isEqualTo(4);
    }

    @Test
    void theLatestRatingInTheLeagueWins() {
        season(42, C, "LEAGUE", "2025-09-05");   // added to the site later, so the id is higher
        season(43, C, "LEAGUE", "2026-10-01");
        lee(410, 15L, "F", 6);
        lee(1900, 42L, "F", 3);
        lee(1950, 43L, "F", 0);                  // a 0 is not a rating
        assertThat(found(C).skillRating()).isEqualTo(6);
    }

    @Test
    void aRatingFromATournamentOrFromNoLeagueIsNotUsed() {
        season(30, C, "TOURNAMENT", "2026-10-01");
        lee(900, 30L, "F", 8);
        lee(901, null, "F", 2);
        assertThat(found(C).skillRating()).isNull();
    }

    @Test
    void lastSeasonsGmsComeWithTheirRatingInThisLeague() {
        season(20, D, "LEAGUE", "2026-11-01");
        lee(410, 15L, "F", 4);
        lee(820, 20L, "D", 9);
        jdbc.update("INSERT INTO teams VALUES(1,15,410),(2,20,820)");
        assertThat(service.lastGms(C)).singleElement().extracting(Person::skillRating).isEqualTo(4);
        assertThat(service.lastGms(D)).singleElement().extracting(Person::skillRating).isEqualTo(9);
    }
}
