package com.obhl.game.service;

import com.obhl.game.model.Game;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** Both standings changes participate in the transaction that finalizes or reopens the game. */
@Service
@RequiredArgsConstructor
public class TeamStatsUpdater {
    private final JdbcTemplate jdbc;

    public void updateTeamStats(Game game) {
        apply(game, 1);
    }

    public void revertTeamStats(Game game) {
        apply(game, -1);
    }

    private void apply(Game game, int direction) {
        if (!"REGULAR_SEASON".equals(game.getGameType())) {
            return;
        }
        // Consistent row order also permits two different games to finish concurrently.
        if (game.getHomeTeamId() < game.getAwayTeamId()) {
            update(game, true, direction);
            update(game, false, direction);
        } else {
            update(game, false, direction);
            update(game, true, direction);
        }
    }

    private void update(Game game, boolean home, int direction) {
        int scored = home ? game.getHomeScore() : game.getAwayScore();
        int conceded = home ? game.getAwayScore() : game.getHomeScore();
        boolean overtime = Boolean.TRUE.equals(game.getEndedInOT());
        int count = jdbc.update("""
                UPDATE teams SET goals_for = coalesce(goals_for,0) + ?, goals_against = coalesce(goals_against,0) + ?,
                    points = coalesce(points,0) + ?, wins = coalesce(wins,0) + ?, losses = coalesce(losses,0) + ?, ties = coalesce(ties,0) + ?,
                    overtime_wins = coalesce(overtime_wins,0) + ?, overtime_losses = coalesce(overtime_losses,0) + ?
                WHERE id = ? AND season_id = ?
                """, direction * scored, direction * conceded,
                direction * (home ? game.getHomeTeamPoints() : game.getAwayTeamPoints()),
                scored > conceded && !overtime ? direction : 0, scored < conceded && !overtime ? direction : 0,
                scored == conceded ? direction : 0, scored > conceded && overtime ? direction : 0,
                scored < conceded && overtime ? direction : 0,
                home ? game.getHomeTeamId() : game.getAwayTeamId(), game.getSeasonId());
        if (count != 1) {
            throw new IllegalStateException("Standings team is missing from the game competition");
        }
    }
}
