package com.obhl.game.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import com.obhl.game.model.PenaltyTracking;

@Repository
public interface PenaltyTrackingRepository extends JpaRepository<PenaltyTracking, Long> {

    Optional<PenaltyTracking> findByPlayerIdAndGameId(Long playerId, Long gameId);

    List<PenaltyTracking> findByPlayerId(Long playerId);
}
