package com.obhl.game.repository;

import java.time.LocalDateTime;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import com.obhl.game.model.Game;

@Repository
public interface GameRepository extends JpaRepository<Game, Long> {

    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("SELECT g FROM Game g WHERE g.id = :id")
    java.util.Optional<Game> lockForScoring(@org.springframework.data.repository.query.Param("id") Long id);

    /** Holds this team's games from a date on, earliest first, until the caller's change is saved. */
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("SELECT g FROM Game g WHERE g.seasonId = :seasonId AND (g.homeTeamId = :teamId OR g.awayTeamId = :teamId) AND g.gameDate >= :from ORDER BY g.gameDate, g.id")
    List<Game> lockFrom(@org.springframework.data.repository.query.Param("seasonId") Long seasonId,
            @org.springframework.data.repository.query.Param("teamId") Long teamId,
            @org.springframework.data.repository.query.Param("from") LocalDateTime from);

    List<Game> findBySeasonId(Long seasonId);

    List<Game> findBySeasonIdOrderByGameDate(Long seasonId);

    List<Game> findByStatus(String status);

    List<Game> findByHomeTeamIdOrAwayTeamId(Long homeTeamId, Long awayTeamId);

    List<Game> findByGameDateBetween(LocalDateTime startDate, LocalDateTime endDate);

    List<Game> findByHomeTeamIdAndAwayTeamId(Long homeTeamId, Long awayTeamId);

    boolean existsBySeasonId(Long seasonId);

    @org.springframework.data.jpa.repository.Query("SELECT g FROM Game g WHERE g.seasonId = :seasonId AND (g.homeTeamId = :teamId OR g.awayTeamId = :teamId) ORDER BY g.gameDate")
    List<Game> findBySeasonIdAndTeam(@org.springframework.data.repository.query.Param("seasonId") Long seasonId,
            @org.springframework.data.repository.query.Param("teamId") Long teamId);

    // Shift assignment queries
    List<Game> findByGoalie1IdOrGoalie2Id(Long goalie1Id, Long goalie2Id);

    List<Game> findByReferee1IdOrReferee2Id(Long referee1Id, Long referee2Id);

    List<Game> findByScorekeeperId(Long scorekeeperId);
}
