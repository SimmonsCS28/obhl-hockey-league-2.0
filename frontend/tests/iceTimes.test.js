import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import {
    acceptWeek, groupIntoWeeks, joinWeeks, nightsOf, readDate, readIceTimes, readTime, splitWeek, toGameSlots, weeksOff
} from '../src/components/admin/schedule/iceTimes.js';

const RINK_COLUMNS = ['EventID', 'Type', 'Description', 'Resource', 'Start Date', 'Start Time', 'End Time', 'Length (min)'];
const excelDay = (iso) => Date.parse(`${iso}T00:00:00Z`) / 86400000 + 25569;
const rinkRow = (iso, time, rink = 'Tubbs Rink', type = 'Game') => (
    [22584, type, 'Draft List 1 vs Draft List 1 ', rink, excelDay(iso), time, '08:15pm', 75]
);
const xlsx = (...sheets) => {
    const wb = XLSX.utils.book_new();
    sheets.forEach((rows, i) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), `Sheet${i + 1}`));
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
};
const text = (s) => new TextEncoder().encode(s).buffer;

const TIMES = ['18:30', '18:45', '20:00', '20:15', '21:30', '21:45', '23:00', '23:15', '12:00', '12:15'];
/** `{ '2027-01-08': 5 }` as ice times. */
const nights = (plan) => Object.entries(plan).flatMap(([date, count]) => (
    TIMES.slice(0, count).map(time => ({ date, time, rink: 'Tubbs', week: null }))
));
const shape = (weeks) => weeks.map(w => nightsOf(w).map(n => `${n.date.slice(5)}:${n.count}`).join('+') + (w.question ? ` ${w.question}` : ''));

test('the rink’s Excel file is read as it comes', () => {
    const { slots, problems, notes } = readIceTimes(xlsx([
        RINK_COLUMNS,
        rinkRow('2027-01-08', '07:15pm', 'Cardinal Rink'),
        rinkRow('2027-01-08', '07:00pm'),
    ]));
    assert.deepEqual(problems, []);
    assert.deepEqual(notes, []);
    assert.deepEqual(slots, [
        { date: '2027-01-08', time: '19:00', rink: 'Tubbs', week: null },
        { date: '2027-01-08', time: '19:15', rink: 'Cardinal', week: null },
    ]);
});

test('the rink’s longer CSV report is read too, and the building isn’t taken for the rink', () => {
    const { slots, problems } = readIceTimes(text(
        '\uFEFF"Event ID","Type","Location","Resource","Sub-Resource","Start Date","Start Time","End Time"\r\n'
        + '"15703","Game","Sun Prairie Ice Arena","Cardinal Rink","","06/04/2026","07:00pm","08:15pm"\r\n'
    ));
    assert.deepEqual(problems, []);
    assert.deepEqual(slots, [{ date: '2026-06-04', time: '19:00', rink: 'Cardinal', week: null }]);
});

test('a filled-in template is read, with real Excel times and its own week numbers', () => {
    const { slots, problems } = readIceTimes(xlsx([
        ['Week', 'Date', 'Time', 'Rink'],
        [1, excelDay('2027-01-08'), 19 / 24, 'Tubbs'],
        [2, '1/15/2027', '8:15 PM', 'Cardinal'],
        ['', '', '', ''],
    ]));
    assert.deepEqual(problems, []);
    assert.deepEqual(slots.map(s => [s.week, s.date, s.time, s.rink]), [
        [1, '2027-01-08', '19:00', 'Tubbs'], [2, '2027-01-15', '20:15', 'Cardinal'],
    ]);
});

test('the template people download is one the importer reads', () => {
    const wb = XLSX.read(readFileSync(new URL('../public/templates/obhl-ice-times-template.xlsx', import.meta.url)));
    const read = () => readIceTimes(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
    // The examples are on the second sheet, so a template nobody filled in has no games.
    assert.deepEqual(read().problems, ['There are no games in that file.']);

    XLSX.utils.sheet_add_aoa(wb.Sheets[wb.SheetNames[0]], [[excelDay('2027-01-08'), 19 / 24, 'Tubbs']], { origin: 'A2' });
    assert.deepEqual(read().slots, [{ date: '2027-01-08', time: '19:00', rink: 'Tubbs', week: null }]);
});

test('a title above the columns, or notes on the first sheet, don’t get in the way', () => {
    const table = [['Winter 2027 ice'], [], ['Date', 'Time', 'Rink'], ['1/8/2027', '7:00 PM', 'Tubbs']];
    assert.equal(readIceTimes(xlsx([['How to fill this in']], table)).slots.length, 1);
});

test('every way people write dates and times', () => {
    for (const d of ['2027-01-08', '1/8/2027', '01/08/27', 'Friday, January 8, 2027', 'Jan 8 2027', 46395]) {
        assert.equal(readDate(d), '2027-01-08', String(d));
    }
    for (const d of ['', 'soon', '13/40/2027', '2/30/2027', 5]) assert.equal(readDate(d), null, String(d));
    for (const t of ['07:00pm', '7:00 PM', '7 p.m.', '19:00', '19:00:00', 19 / 24]) assert.equal(readTime(t), '19:00', String(t));
    assert.equal(readTime('12:15 AM'), '00:15');
    assert.equal(readTime('12:15pm'), '12:15');
    for (const t of ['', 'late', '25:00', '13:00pm', '7', 7]) assert.equal(readTime(t), null, String(t));
});

test('a row that can’t be read stops the import and says which row', () => {
    const { slots, problems } = readIceTimes(xlsx([
        ['Date', 'Time', 'Rink'],
        ['1/8/2027', '7:00 PM', 'Tubbs'],
        ['1/8/2027', 'late', 'Tubbs'],
        ['', '7:00 PM', 'Tubbs'],
        ['1/8/2027', '8:00 PM', 'Eagles Nest'],
        ['1/8/2027', '7:00 PM', 'Tubbs'],
    ]));
    assert.deepEqual(slots, []);
    assert.equal(problems.length, 4);
    assert.match(problems[0], /^Row 3: “late” isn’t a time/);
    assert.equal(problems[1], 'Row 4 has no date.');
    assert.match(problems[2], /^Row 5: “Eagles Nest” isn’t a rink/);
    assert.equal(problems[3], 'Rows 2 and 6 are the same ice time.');
});

test('a long list of problems is cut short', () => {
    const bad = Array.from({ length: 20 }, () => ['1/8/2027', 'late', 'Tubbs']);
    const { problems } = readIceTimes(xlsx([['Date', 'Time', 'Rink'], ...bad]));
    assert.equal(problems.length, 7);
    assert.equal(problems[6], 'And 14 more problems.');
});

test('week numbers have to be on every row or none', () => {
    const { problems } = readIceTimes(xlsx([
        ['Week', 'Date', 'Time', 'Rink'], [1, '1/8/2027', '7:00 PM', 'Tubbs'], ['', '1/15/2027', '7:00 PM', 'Tubbs'],
    ]));
    assert.match(problems[0], /Some rows have a week number/);
});

test('files that aren’t a schedule get a plain answer', () => {
    assert.match(readIceTimes(text('%PDF-1.7')).problems[0], /PDF/);
    assert.match(readIceTimes(text('name,email\nA,b')).problems[0], /No date and time columns/);
    assert.match(readIceTimes(text('date,time\n1/8/2027,7:00 PM')).problems[0], /No rink column/);
    assert.match(readIceTimes(text('date,time,rink\n')).problems[0], /no games/);
});

test('rows that aren’t games are left out, and morning times are pointed out', () => {
    const { slots, notes } = readIceTimes(xlsx([
        RINK_COLUMNS, rinkRow('2027-01-08', '07:00pm'), rinkRow('2027-01-08', '07:00am'), rinkRow('2027-01-08', '05:00pm', 'Tubbs Rink', 'Practice'),
    ]));
    assert.equal(slots.length, 2);
    assert.deepEqual(notes, ['Left out 1 row that isn’t a game: Practice.', '1 game starts before noon. Check for a missing PM.']);
});

test('one full night a week needs no questions', () => {
    const { weeks } = groupIntoWeeks(nights({ '2026-06-04': 5, '2026-06-11': 5, '2026-06-18': 5 }), 10);
    assert.deepEqual(shape(weeks), ['06-04:5', '06-11:5', '06-18:5']);
});

test('Winter 2027: one round over two Fridays is one week, and is asked about', () => {
    const { weeks, full } = groupIntoWeeks(nights({
        '2027-01-08': 5, '2027-01-15': 5, '2027-02-05': 5, '2027-02-12': 2, '2027-02-19': 3, '2027-02-26': 5,
    }), 10);
    assert.equal(full, 5);
    assert.deepEqual(shape(weeks), ['01-08:5', '01-15:5', '02-05:5', '02-12:2+02-19:3 split', '02-26:5']);
    assert.deepEqual(weeks.map((_, i) => weeksOff(weeks, i)), [0, 0, 2, 0, 0]);
});

test('Fall 2026: a Thursday and Friday that make one round are one week, no question', () => {
    const { weeks } = groupIntoWeeks(nights({
        '2026-09-10': 2, '2026-09-11': 3, '2026-09-18': 5, '2026-10-01': 1, '2026-10-02': 4, '2026-10-15': 2, '2026-10-16': 3, '2026-10-30': 5,
    }), 10);
    assert.deepEqual(shape(weeks), ['09-10:2+09-11:3', '09-18:5', '10-01:1+10-02:4', '10-15:2+10-16:3', '10-30:5']);
});

test('a short night isn’t joined to half of a week that is already complete', () => {
    const { weeks } = groupIntoWeeks(nights({ '2027-01-08': 3, '2027-01-14': 2, '2027-01-15': 3, '2027-01-22': 5 }), 10);
    assert.deepEqual(shape(weeks), ['01-08:3 short', '01-14:2+01-15:3', '01-22:5']);
});

test('nights that don’t add up are asked about, not guessed', () => {
    const plan = { '2027-01-08': 5, '2027-01-15': 5, '2027-01-22': 3, '2027-01-29': 5, '2027-02-05': 6, '2027-02-12': 5, '2027-02-19': 5, '2027-02-26': 5 };
    const { weeks } = groupIntoWeeks(nights(plan), 10);
    assert.deepEqual(shape(weeks).filter(s => s.includes(' ')), ['01-22:3 short', '02-05:6 over']);
});

test('short nights a month apart stay apart', () => {
    const { weeks } = groupIntoWeeks(nights({ '2027-01-08': 5, '2027-01-15': 2, '2027-02-19': 3, '2027-02-26': 5 }), 10);
    assert.deepEqual(shape(weeks), ['01-08:5', '01-15:2 short', '02-19:3 short', '02-26:5']);
});

test('the wrong season gets one note, not a question for every week', () => {
    const { weeks, notes } = groupIntoWeeks(nights({ '2027-01-08': 5, '2027-01-15': 5, '2027-01-22': 5, '2027-01-29': 5 }), 8);
    assert.equal(weeks.filter(w => w.question).length, 0);
    assert.match(notes[0], /Most nights have 5 games, but 8 teams make 4 a week/);
});

test('week numbers in the file win over anything worked out', () => {
    const slots = nights({ '2027-01-08': 2, '2027-01-15': 5 }).map(s => ({ ...s, week: s.date === '2027-01-08' ? 1 : 3 }));
    const { weeks, notes } = groupIntoWeeks(slots, 10);
    assert.deepEqual(shape(weeks), ['01-08:2', '01-15:5']);
    assert.match(notes[0], /now run from 1 to 2/);
});

test('answering, joining and splitting renumber the weeks after them', () => {
    const { weeks } = groupIntoWeeks(nights({ '2027-01-08': 5, '2027-01-15': 2, '2027-01-22': 3, '2027-01-29': 5 }), 10);
    const weekOf = (list, date) => toGameSlots(list).find(s => s.date === date).week;

    const yes = acceptWeek(weeks, 1);
    assert.deepEqual(shape(yes), ['01-08:5', '01-15:2+01-22:3', '01-29:5']);
    assert.equal(weekOf(yes, '2027-01-29'), 3);

    const no = splitWeek(weeks, 1);
    assert.deepEqual(shape(no), ['01-08:5', '01-15:2', '01-22:3', '01-29:5']);
    assert.equal(weekOf(no, '2027-01-29'), 4);

    assert.deepEqual(shape(joinWeeks(no, 1)), shape(yes));
    assert.deepEqual(toGameSlots(yes)[0], { week: 1, date: '2027-01-08', time: '18:30', rink: 'Tubbs' });
});
