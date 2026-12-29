package com.obhl.league.service;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.Period;
import java.time.ZoneId;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A player's age from what a registration file says: a birth date, or an age written out.
 * Only the age leaves here. The birth date is never kept, and the GM pages show only the age.
 *
 * <p>DaySmart is American, so 03/04/1990 is March 4. A first number over 12 can only be a day,
 * so 25/12/1990 is read the other way round.
 */
final class Ages {

    private static final ZoneId LEAGUE_TIME = ZoneId.of("America/Chicago");
    private static final Pattern YEAR_FIRST = Pattern.compile("(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})");
    private static final Pattern YEAR_LAST = Pattern.compile("(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{2}|\\d{4})");
    private static final Pattern WHOLE_NUMBER = Pattern.compile("\\d{1,3}");
    /** Anything outside this is a typing mistake, not somebody on skates. */
    private static final int YOUNGEST = 10;
    private static final int OLDEST = 99;

    private Ages() {}

    static LocalDate today() {
        return LocalDate.now(LEAGUE_TIME);
    }

    /** The age, or null when neither says anything that makes sense. A birth date beats a written age. */
    static Integer of(String birthDate, String age, LocalDate today) {
        LocalDate born = birthDate(birthDate, today);
        if (born != null) {
            return sensible(Period.between(born, today).getYears());
        }
        String written = age == null ? "" : age.trim();
        return WHOLE_NUMBER.matcher(written).matches() ? sensible(Integer.parseInt(written)) : null;
    }

    /** Null for a blank, or for anything that isn't a date. A time after the date is ignored. */
    static LocalDate birthDate(String raw, LocalDate today) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String date = raw.trim().split("[\\sT]", 2)[0];
        try {
            Matcher m = YEAR_FIRST.matcher(date);
            if (m.matches()) {
                return LocalDate.of(number(m, 1), number(m, 2), number(m, 3));
            }
            m = YEAR_LAST.matcher(date);
            if (m.matches()) {
                int first = number(m, 1);
                int second = number(m, 2);
                int year = number(m, 3);
                if (m.group(3).length() == 2) {
                    // 05 is 2005 and 85 is 1985: nobody here was born in the future.
                    year += year <= today.getYear() % 100 ? 2000 : 1900;
                }
                return first > 12 ? LocalDate.of(year, second, first) : LocalDate.of(year, first, second);
            }
        } catch (DateTimeException e) {
            return null;
        }
        return null;
    }

    private static int number(Matcher m, int group) {
        return Integer.parseInt(m.group(group));
    }

    private static Integer sensible(int age) {
        return age >= YOUNGEST && age <= OLDEST ? age : null;
    }
}
