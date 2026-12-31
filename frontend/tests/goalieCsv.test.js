import assert from 'node:assert/strict';
import test from 'node:test';
import { readGoalieCsv } from '../src/utils/goalieCsv.js';

const goalie = (firstName, lastName, email, phoneNumber) => ({ firstName, lastName, email, phoneNumber, skillRating: 5 });

test('the goalie report comes straight from DaySmart, quotes and extra columns and all', () => {
    const file = '\uFEFF' + [
        '"Team ID","Roster Name","Customer ID","First Name","Last Name","Email","Phone","New to the league?","OBHL Buddy Pick","Adult Hockey Skills Rating","Please Check to Agree Here","Preferred Position","Date"',
        '"1","Goalie list","101","Pat","Example","pat@example.com","0555550101","Yes"," "," ","Yes"," ","2026-12-01 09:00:00"',
        '"1","Goalie list","102","Lee ","Example, Jr.","lee@example.com","(555) 555-0102"," ","A ""Buddy"", maybe"," ","Yes"," ","2026-12-02 09:00:00"',
        ''
    ].join('\r\n');
    assert.deepEqual(readGoalieCsv(file), {
        goalies: [
            goalie('Pat', 'Example', 'pat@example.com', '0555550101'),
            goalie('Lee', 'Example, Jr.', 'lee@example.com', '(555) 555-0102')
        ],
        incomplete: []
    });
});

test('a plain sheet still works, in any column order', () => {
    const { goalies } = readGoalieCsv('email,first name,LAST NAME,phone\npat@example.com,Pat,Example,555-0101\n\n');
    assert.deepEqual(goalies, [goalie('Pat', 'Example', 'pat@example.com', '555-0101')]);
});

test('a goalie with no email is handed back rather than dropped', () => {
    const { goalies, incomplete } = readGoalieCsv('First Name,Last Name,Email,Phone\nPat,Example, ,555-0101\nLee,Example,lee@example.com,\n');
    assert.deepEqual(goalies.map(g => g.firstName), ['Lee']);
    assert.deepEqual(incomplete.map(g => g.firstName), ['Pat']);
});

test('a file without the needed columns says which ones', () => {
    assert.throws(() => readGoalieCsv('Name,Email\nPat Example,pat@example.com\n'), /no First Name or Last Name or Phone column/);
    assert.throws(() => readGoalieCsv(''), /no First Name/);
});
