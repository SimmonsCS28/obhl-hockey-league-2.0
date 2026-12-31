/**
 * Reads the rink's ice times out of a spreadsheet, and works out which league week each one is.
 *
 * The rink sends its own event export (.xlsx or .csv). It has a Start Date, a Start Time and a
 * Resource, but no week number, so the week has to come from the dates. Everything happens in the
 * browser: the commissioner sees what was understood before anything is sent, and no file has to get
 * through the gateway, which can't carry uploads.
 *
 * No React in here, so the rules can be tested on their own.
 */
import * as XLSX from 'xlsx';

/** Column names we know, best match first. "Location" is the building, so it is the last resort. */
const COLUMNS = {
    week: ['week', 'week number', 'week no', 'wk'],
    date: ['start date', 'date', 'game date', 'event date'],
    time: ['start time', 'time', 'game time', 'start'],
    rink: ['resource', 'rink', 'rink name', 'sheet', 'surface', 'ice', 'location'],
    type: ['type', 'event type'],
};
const HEADER_SEARCH_ROWS = 15;
const MAX_LISTED_PROBLEMS = 6;
const DAY = 24 * 60 * 60 * 1000;
/** January 1, 1970 as Excel counts days. */
const EXCEL_1970 = 25569;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const pad = (n) => String(n).padStart(2, '0');
const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';
const headerName = (v) => String(v ?? '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function makeDate(y, m, d) {
    const check = new Date(Date.UTC(y, m - 1, d));
    const real = check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
    return real && y >= 2000 ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** An Excel date (a day count) or text, as YYYY-MM-DD. Null when it can't be read. */
export function readDate(value, date1904 = false) {
    if (typeof value === 'number') {
        const d = new Date((Math.floor(value) + (date1904 ? 1462 : 0) - EXCEL_1970) * DAY);
        return makeDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    const s = String(value ?? '').trim();
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
    if (m) return makeDate(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?!\d)/);
    if (m) return makeDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
    m = s.match(/([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i);
    if (m) return makeDate(+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]);
    return null;
}

/** An Excel time (part of a day) or text such as "07:00pm", "7:00 PM" or "19:00", as HH:mm. */
export function readTime(value) {
    if (typeof value === 'number') {
        const minutes = Math.round((value % 1) * 24 * 60);
        // A whole number is a bare "7" typed into the cell, not a time.
        return value % 1 === 0 || minutes >= 1440 ? null : `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
    }
    const s = String(value ?? '').trim();
    let m = s.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])\.?\s*m\.?$/i);
    if (m) {
        const [h, min] = [+m[1], +(m[2] || 0)];
        if (h < 1 || h > 12 || min > 59) return null;
        return `${pad((h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0))}:${pad(min)}`;
    }
    m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    return m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : null;
}

function readRink(value) {
    const s = String(value ?? '').toLowerCase();
    if (s.includes('cardinal')) return 'Cardinal';
    if (s.includes('tubbs')) return 'Tubbs';
    return null;
}

function openWorkbook(buffer) {
    const bytes = new Uint8Array(buffer);
    const startsWith = (...sig) => sig.every((b, i) => bytes[i] === b);
    // "PK" is .xlsx and D0 CF is the older .xls. Anything else is read as text, with every cell
    // left as typed, so "06/04/2026" isn't turned into something else on the way in.
    if (startsWith(0x50, 0x4b) || startsWith(0xd0, 0xcf)) return XLSX.read(bytes, { type: 'array' });
    if (startsWith(0x25, 0x50, 0x44, 0x46)) return null; // %PDF
    return XLSX.read(new TextDecoder('utf-8').decode(bytes), { type: 'string', raw: true });
}

/** The first sheet with a row that names a date and a time column. */
function findTable(workbook) {
    for (const name of workbook.SheetNames) {
        const sheet = workbook.Sheets[name];
        if (!sheet?.['!ref']) continue;
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: true, defval: '' });
        const firstRow = XLSX.utils.decode_range(sheet['!ref']).s.r + 1;
        for (let r = 0; r < Math.min(rows.length, HEADER_SEARCH_ROWS); r++) {
            const names = rows[r].map(headerName);
            const at = {};
            for (const [field, known] of Object.entries(COLUMNS)) {
                const match = known.find(k => names.includes(k));
                if (match) at[field] = names.indexOf(match);
            }
            if (at.date !== undefined && at.time !== undefined) {
                return { at, rows: rows.slice(r + 1), firstRow: firstRow + r + 1 };
            }
        }
    }
    return null;
}

const failed = (...problems) => ({ slots: [], problems, notes: [] });

/**
 * Every ice time in the file: `{ date, time, rink, week }`, where week is null unless the file has
 * a week column. `problems` stop the import. `notes` are only worth a look.
 */
export function readIceTimes(buffer) {
    let workbook;
    try {
        workbook = openWorkbook(buffer);
    } catch {
        return failed('That file couldn’t be opened. Use the Excel file from the rink, or the template.');
    }
    if (!workbook) return failed('That’s a PDF. Ask the rink for the Excel file, or fill in the template.');

    const table = findTable(workbook);
    if (!table) {
        return failed('No date and time columns were found. Use the Excel file from the rink, or fill in the template.');
    }
    const { at, rows, firstRow } = table;
    if (at.rink === undefined) {
        return failed('No rink column was found. It should be called “Rink” or “Resource”.');
    }

    const date1904 = Boolean(workbook.Workbook?.WBProps?.date1904);
    const slots = [];
    const problems = [];
    const skipped = new Map();
    const seen = new Map();

    rows.forEach((row, i) => {
        const line = firstRow + i;
        const [rawDate, rawTime, rawRink] = [row[at.date], row[at.time], row[at.rink]];
        if (isBlank(rawDate) && isBlank(rawTime) && isBlank(rawRink)) return;

        const type = at.type === undefined ? '' : String(row[at.type] ?? '').trim();
        if (type && !/game/i.test(type)) {
            skipped.set(type, (skipped.get(type) || 0) + 1);
            return;
        }

        const read = (raw, value, what, help) => {
            if (value) return value;
            problems.push(isBlank(raw) ? `Row ${line} has no ${what}.` : `Row ${line}: “${raw}” isn’t a ${what} we can read. ${help}`);
            return null;
        };
        const date = read(rawDate, readDate(rawDate, date1904), 'date', 'Use 1/8/2027.');
        const time = read(rawTime, readTime(rawTime), 'time', 'Use 7:00 PM.');
        const rink = read(rawRink, readRink(rawRink), 'rink', 'Use Cardinal or Tubbs.');
        if (!date || !time || !rink) return;

        const key = `${date} ${time} ${rink}`;
        if (seen.has(key)) {
            problems.push(`Rows ${seen.get(key)} and ${line} are the same ice time.`);
            return;
        }
        seen.set(key, line);

        const week = at.week === undefined ? null : Number(String(row[at.week] ?? '').match(/\d+/)?.[0]) || null;
        slots.push({ date, time, rink, week });
    });

    if (!problems.length && !slots.length) problems.push('There are no games in that file.');
    const numbered = slots.filter(s => s.week).length;
    if (numbered && numbered < slots.length) {
        problems.push('Some rows have a week number and some don’t. Fill in all of them, or leave the whole column empty.');
    }
    if (problems.length > MAX_LISTED_PROBLEMS) {
        const more = problems.length - MAX_LISTED_PROBLEMS;
        problems.splice(MAX_LISTED_PROBLEMS, more, `And ${plural(more, 'more problem')}.`);
    }

    const notes = [];
    if (skipped.size) {
        const total = [...skipped.values()].reduce((a, b) => a + b, 0);
        notes.push(`Left out ${plural(total, 'row')} that ${total === 1 ? 'isn’t a game' : 'aren’t games'}: ${[...skipped.keys()].join(', ')}.`);
    }
    const morning = slots.filter(s => s.time < '12:00').length;
    if (morning) notes.push(`${plural(morning, 'game')} ${morning === 1 ? 'starts' : 'start'} before noon. Check for a missing PM.`);

    slots.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    return { slots: problems.length ? [] : slots, problems, notes };
}

// ── Weeks ────────────────────────────────────────────────────────────────────
//
// A week is `{ slots, question }`. Its number is just its place in the list, so joining or
// splitting weeks renumbers everything after it. `question` is what the commissioner still has to
// answer about it, or null:
//   'split'  its games are on nights in different calendar weeks, and add up to exactly one round
//   'short'  fewer games than it takes for every team to play
//   'over'   more games than that

const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY;
/** 1970-01-01 was a Thursday, so day -3 is a Monday. */
const calendarWeek = (date) => Math.floor((dayNumber(date) + 3) / 7);
/** Short nights further apart than this are left alone, even when they add up. */
const MAX_SPLIT_DAYS = 15;

/** The week's nights in order: `[{ date, count }]`. */
export function nightsOf(week) {
    const counts = new Map();
    week.slots.forEach(s => counts.set(s.date, (counts.get(s.date) || 0) + 1));
    return [...counts].map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
}

function groupBy(items, keyOf) {
    const groups = new Map();
    items.forEach(item => {
        const key = keyOf(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    });
    return [...groups.values()];
}

function mostCommon(numbers) {
    const counts = new Map();
    numbers.forEach(n => counts.set(n, (counts.get(n) || 0) + 1));
    return [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] || 0;
}

/** Weeks from the dates alone, when `full` games is one round. */
function inferWeeks(slots, full) {
    const nights = groupBy(slots, s => s.date);
    const weekOf = (night) => calendarWeek(night[0].date);

    // Nights of one calendar week that make exactly one round, such as a Thursday and a Friday.
    const together = new Set();
    groupBy(nights, weekOf).forEach(group => {
        if (group.length > 1 && group.flat().length === full) together.add(weekOf(group[0]));
    });

    const weeks = [];
    for (let i = 0; i < nights.length;) {
        const night = nights[i];
        if (together.has(weekOf(night))) {
            const group = nights.filter(n => weekOf(n) === weekOf(night));
            weeks.push({ slots: group.flat(), question: null });
            i += group.length;
            continue;
        }
        if (night.length >= full) {
            weeks.push({ slots: night, question: night.length > full ? 'over' : null });
            i += 1;
            continue;
        }
        // A short night. Add the nights right after it for as long as they are short too, and
        // stop if that comes to one round.
        let end = i + 1;
        let total = night.length;
        while (end < nights.length && total < full && nights[end].length < full && !together.has(weekOf(nights[end]))
            && dayNumber(nights[end][0].date) - dayNumber(nights[end - 1][0].date) <= MAX_SPLIT_DAYS) {
            total += nights[end].length;
            end += 1;
        }
        if (total === full && end > i + 1) {
            weeks.push({ slots: nights.slice(i, end).flat(), question: 'split' });
            i = end;
        } else {
            weeks.push({ slots: night, question: 'short' });
            i += 1;
        }
    }
    return weeks;
}

/**
 * Sort ice times into league weeks. In a full week every team plays once, so with 10 teams that is
 * 5 games. Returns the weeks, how many games a full one has, and any notes.
 */
export function groupIntoWeeks(slots, teamCount) {
    const usual = mostCommon(groupBy(slots, s => s.date).map(night => night.length));
    const byTeams = Math.floor((teamCount || 0) / 2);
    const notes = [];

    // The file already says which week each game is in, so there is nothing to work out.
    if (slots.length && slots.every(s => s.week)) {
        const groups = groupBy([...slots].sort((a, b) => a.week - b.week), s => s.week);
        if (groups.some((g, i) => g[0].week !== i + 1)) {
            notes.push(`The week numbers in the file had gaps, so they now run from 1 to ${groups.length}.`);
        }
        return { weeks: groups.map(g => ({ slots: g, question: null })), full: byTeams || usual, notes };
    }

    const open = (weeks) => weeks.filter(w => w.question).length;
    const fromUsual = inferWeeks(slots, usual);
    if (!byTeams || byTeams === usual) return { weeks: fromUsual, full: usual, notes };

    // The teams say what a full week is, unless the rink's nights plainly say something else. That
    // is one thing to tell the commissioner, not a question about every single week.
    const fromTeams = inferWeeks(slots, byTeams);
    if (open(fromTeams) <= open(fromUsual) || open(fromTeams) <= fromTeams.length / 4) {
        return { weeks: fromTeams, full: byTeams, notes };
    }
    notes.push(`Most nights have ${plural(usual, 'game')}, but ${teamCount} teams make ${byTeams} a week. Check that you picked the right season.`);
    return { weeks: fromUsual, full: usual, notes };
}

const settled = (slots) => ({ slots, question: null });

/** The commissioner says week `i` is right as it is. */
export const acceptWeek = (weeks, i) => weeks.map((w, n) => (n === i ? { ...w, question: null } : w));

/** Make week `i` and the one after it a single week. */
export const joinWeeks = (weeks, i) => (
    [...weeks.slice(0, i), settled([...weeks[i].slots, ...weeks[i + 1].slots]), ...weeks.slice(i + 2)]
);

/** Make every night of week `i` its own week. */
export const splitWeek = (weeks, i) => (
    [...weeks.slice(0, i), ...groupBy(weeks[i].slots, s => s.date).map(settled), ...weeks.slice(i + 1)]
);

/** Weekends with no games between week `i` and the one before it. */
export function weeksOff(weeks, i) {
    if (i === 0) return 0;
    const last = nightsOf(weeks[i - 1]).at(-1).date;
    const first = nightsOf(weeks[i])[0].date;
    return Math.max(0, calendarWeek(first) - calendarWeek(last) - 1);
}

/** What the schedule generator wants: one entry per ice time, with its week number. */
export const toGameSlots = (weeks) => (
    weeks.flatMap((w, i) => w.slots.map(({ date, time, rink }) => ({ week: i + 1, date, time, rink })))
);
