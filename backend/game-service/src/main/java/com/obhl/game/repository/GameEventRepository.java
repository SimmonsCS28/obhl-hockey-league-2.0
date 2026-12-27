package com.obhl.game.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.obhl.game.model.GameEvent;

@Repository
public interface GameEventRepository extends JpaRepository<GameEvent, Long> {

    List<GameEvent> findByGameId(Long gameId);

    List<GameEvent> findByGameIdOrderByPeriodAscTimeMinutesAscTimeSecondsAsc(Long gameId);

    List<GameEvent> findByGameIdAndEventType(Long gameId, String eventType);

    List<GameEvent> findByPlayerId(Long playerId);

    @Query("SELECT e FROM GameEvent e, Game g WHERE g.id = e.gameId AND g.seasonId = :seasonId "
            + "AND e.playerId = :playerId AND LOWER(e.eventType) = 'penalty' ORDER BY e.id")
    List<GameEvent> findPenalties(@Param("playerId") Long playerId, @Param("seasonId") Long seasonId);

    List<GameEvent> findByTeamId(Long teamId);
}
