package com.obhl.gateway.dto;

import java.util.List;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * The season goalie roster the weekly proposer runs on, after a sync.
 *
 * Registering makes a goalie full-time unless an admin says otherwise; a goalie who does not
 * register is carried forward as a substitute at the rating they already had, rather than dropped.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class GoalieRosterSyncDTO {

    private Long seasonId;

    /** The season the substitutes were carried from, or null if there was no earlier roster. */
    private Long carriedFromSeasonId;

    /** The goalies the weekly proposer schedules. */
    private List<String> fullTime;

    /** Only play when somebody picks them for a game. */
    private List<String> substitutes;

    /** Player records created so the carried substitutes' ratings resolve this season. */
    private int playerRecordsCreated;
}
