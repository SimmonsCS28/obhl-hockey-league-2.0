package com.obhl.game.model;

import java.time.LocalDateTime;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "penalty_tracking")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class PenaltyTracking {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "player_id", nullable = false)
    private Long playerId;

    @Column(name = "game_id", nullable = false)
    private Long gameId;

    @Column(name = "penalty_count", nullable = false)
    private Integer penaltyCount = 0;

    @Column(name = "is_ejected")
    private Boolean isEjected = false;

    @Column(name = "is_suspended_next_game")
    private Boolean isSuspendedNextGame = false;

    /** Which rule they are suspended under, or null when they are not. */
    @Column(name = "suspension_reason", length = 24)
    private String suspensionReason;

    /** How many games the rules cost them. Null with a reason means until the league decides. */
    @Column(name = "suspended_games")
    private Integer suspendedGames;

    /** What the league decided instead, or null if it has not. Zero lifts the suspension. */
    @Column(name = "ruled_games")
    private Integer ruledGames;

    @Column(name = "ruled_by")
    private Long ruledBy;

    @Column(name = "ruled_at")
    private LocalDateTime ruledAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at")
    private LocalDateTime updatedAt;

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
        updatedAt = LocalDateTime.now();
    }

    @PreUpdate
    protected void onUpdate() {
        updatedAt = LocalDateTime.now();
    }
}
