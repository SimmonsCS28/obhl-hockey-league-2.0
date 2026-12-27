package com.obhl.game.service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * What a player's penalties cost them, from League Rules 15(a) and 15(c) to 15(j). Works on one
 * player's season at a time, because repeat offences depend on what came before.
 */
final class SuspensionRules {

    enum Reason {
        THREE_PENALTIES, FOUR_IN_TWO_GAMES, GAME_MISCONDUCT, TWO_MAJORS, SECOND_SUSPENSION, MATCH_PENALTY, FIGHTING
    }

    record Penalty(String type, Integer minutes) {
        private boolean is(String... names) {
            String type = this.type == null ? "" : this.type.toLowerCase(Locale.ROOT);
            for (String name : names) if (type.contains(name)) return true;
            return false;
        }

        /** Five minutes in stop time, six in running time (League Rules 15b). */
        private boolean major() {
            return minutes != null && (minutes == 5 || minutes == 6);
        }
    }

    /**
     * One game in which the player was penalized. previousGameId is the game their team played
     * before it. ruledGames is what the league decided afterwards, or null if it has not.
     */
    record Penalized(Long gameId, Long previousGameId, List<Penalty> penalties, Integer ruledGames) {}

    /** No games with a reason means until the league decides. carried is what the game before added. */
    record Outcome(int penalties, int carried, boolean ejected, Reason reason, Integer games, int time) {
        boolean suspended() {
            return reason != null;
        }
    }

    private SuspensionRules() {}

    /** Takes one player's penalized games in date order. */
    static Map<Long, Outcome> season(List<Penalized> games) {
        Map<Long, Outcome> outcomes = new LinkedHashMap<>();
        int repeats = 0; // 15(e): three in a game, or four in two
        int serious = 0; // 15(i): every other suspension
        for (Penalized game : games) {
            List<Penalty> penalties = game.penalties();
            int count = penalties.size();
            // Penalties that already cost a suspension do not count toward another one.
            Outcome before = outcomes.get(game.previousGameId());
            int carried = before == null || before.suspended() ? 0 : before.penalties();
            // The league took this one back, so it is not held against them later.
            boolean lifted = Integer.valueOf(0).equals(game.ruledGames());

            Reason reason = null;
            Integer length = 0;
            int time = 0;

            // A game misconduct has its own, longer suspension, so 15(c) leaves it out of the three.
            boolean three = penalties.stream().filter(p -> !p.is("game misconduct")).count() >= 3;
            if (three || (carried > 0 && count + carried >= 4)) {
                time = repeats + 1;
                if (!lifted) repeats++;
                reason = three ? Reason.THREE_PENALTIES : Reason.FOUR_IN_TWO_GAMES;
                length = time == 1 ? 1 : time == 2 ? 3 : 5;
            }

            Reason other = null;
            Integer otherLength = null;
            if (penalties.stream().anyMatch(p -> p.is("fight", "fisticuff"))) {
                other = Reason.FIGHTING;
            } else if (penalties.stream().anyMatch(p -> p.is("match pen") || "match".equalsIgnoreCase(p.type()))) {
                other = Reason.MATCH_PENALTY;
            } else if (penalties.stream().filter(Penalty::major).count() >= 2) {
                other = Reason.TWO_MAJORS;
                otherLength = 3;
            } else if (penalties.stream().anyMatch(p -> p.is("game misconduct"))) {
                other = Reason.GAME_MISCONDUCT;
                otherLength = 2;
            }
            if (other != null) {
                if (serious > 0 && otherLength != null) {
                    other = Reason.SECOND_SUSPENSION;
                    otherLength = null;
                }
                if (!lifted) serious++;
                // Two rules met in one game run together, so only the longer one applies.
                if (otherLength == null || otherLength > length) {
                    reason = other;
                    length = otherLength;
                    time = 0;
                }
            }

            boolean ejected = reason != null || penalties.stream().anyMatch(p -> p.is("from behind"));
            outcomes.put(game.gameId(), new Outcome(count, carried, ejected, reason, reason == null ? null : length, time));
        }
        return outcomes;
    }
}
