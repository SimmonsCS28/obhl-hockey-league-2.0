package com.obhl.gateway.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import com.obhl.gateway.model.SeasonGoalie;
import com.obhl.gateway.repository.SeasonGoalieRepository;

class GoalieRosterServiceTest {

    private final JdbcTemplate db = new JdbcTemplate(new DriverManagerDataSource(
            "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=PostgreSQL;DB_CLOSE_DELAY=-1", "sa", ""));
    private final SeasonGoalieRepository rows = mock(SeasonGoalieRepository.class);
    private final GoalieRosterService service = new GoalieRosterService(rows, db);

    @Test
    void theListIsOneSeasonByLastNameWithWhoSignedUp() {
        db.execute("CREATE TABLE users(id bigint, username text, first_name text, last_name text, email text)");
        db.execute("CREATE TABLE people(id bigint, user_id bigint)");
        db.execute("CREATE TABLE players(person_id bigint, season_id bigint, skill_rating int, is_active boolean)");
        db.execute("CREATE TABLE season_goalies(season_id bigint, user_id bigint, is_fulltime boolean)");
        db.execute("INSERT INTO users VALUES (1,'zed','Zed','Young','zed@example.com'),(2,'abe','Abe','Archer','abe@example.com'),(3,'noname',null,null,null)");
        db.execute("INSERT INTO people VALUES (10,1),(20,2),(30,3)");
        // Abe signed up. Zed is only kept at last season's rating. Season 4 is another league.
        db.execute("INSERT INTO players VALUES (10,3,6,false),(20,3,8,true),(20,4,2,true)");
        db.execute("INSERT INTO season_goalies VALUES (3,1,false),(3,2,true),(4,2,false),(3,3,true)");

        List<GoalieRosterService.Goalie> list = service.of(3L);

        assertEquals(List.of("Abe Archer", "Zed Young", "noname"), list.stream().map(GoalieRosterService.Goalie::name).toList());
        assertEquals(new GoalieRosterService.Goalie(2, "Abe Archer", "abe@example.com", 8, true, true), list.get(0));
        assertEquals(new GoalieRosterService.Goalie(1, "Zed Young", "zed@example.com", 6, false, false), list.get(1));
        assertEquals(new GoalieRosterService.Goalie(3, "noname", null, null, false, true), list.get(2));
    }

    @Test
    void onlyAGoalieOnTheSeasonCanBeChanged() {
        SeasonGoalie row = new SeasonGoalie();
        row.setIsFulltime(true);
        when(rows.findBySeasonIdAndUserId(3L, 1L)).thenReturn(Optional.of(row));
        assertTrue(service.change(3L, 1L, false));
        assertFalse(row.getIsFulltime());
        verify(rows).save(row);

        when(rows.findBySeasonIdAndUserId(3L, 2L)).thenReturn(Optional.empty());
        assertFalse(service.change(3L, 2L, false));
        verify(rows, never()).save(org.mockito.ArgumentMatchers.argThat(saved -> saved != row));
    }
}
