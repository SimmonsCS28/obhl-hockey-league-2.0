import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ANY_TEAM, NOBODY, answerMatch, buddyRequests, draftTitle, drawTeams, fileChange, fileSummary, findBuddy, findLate, findProblems, findSignUp,
    firstBlocked, gmRows, importPeople, makeGm, newSetup, openBuddies, personFromSite, removeGm, seatGm, splitPick, standing, startGms,
    summarizeBuddies, toBoard, toSetupPayload, withFile, withTeamCount
} from '../src/components/admin/draft/draftSetup.js';
import { TEAM_COLORS } from '../src/components/admin/draft/draftLayout.js';

const row = (firstName, lastName, more = {}) => ({
    firstName, lastName, email: `${firstName}.${lastName}@example.test`.toLowerCase(), position: 'Forward',
    skillRating: 5, ratingFoundInDb: true, status: 'Veteran', selfRating: 'Level 3', buddyPick: '', ...more
});
const setupWith = (rows, more = {}) => ({
    ...newSetup({ league: { id: 2 }, season: { id: 40, name: 'Demo' }, teamCount: 2 }), people: importPeople(rows), ...more
});

test('only the rows that need a person are raised', () => {
    const people = importPeople([
        row('Ana', 'Ruiz'),
        row('Bo', 'Lee', { skillRating: 0, ratingFoundInDb: false, status: 'Rookie' }),
        row('Cy', 'Oh', { email: '' }),
        row('Di', 'Fox', { email: 'shared@example.test' }), row('Ed', 'Fox', { email: 'shared@example.test' }),
        row('Flo', 'Kim', { skillRating: 0, potentialMatchFound: true, potentialMatchId: 9, potentialMatchEmail: 'old@example.test', potentialMatchSkill: 7 }),
        row('Gil', 'May', { newUnanswered: true, skillRating: 0, ratingFoundInDb: false }),
        row('Hal', 'Roy', { newUnanswered: true }),
        row('ana', 'Ruíz', { email: 'other.ana@example.test' })
    ]);
    const found = findProblems(people);
    assert.deepEqual(found.noEmail.map(p => p.firstName), ['Cy']);
    assert.deepEqual(found.sameEmail.map(g => g.map(p => p.firstName)), [['Di', 'Ed']]);
    assert.deepEqual(found.matches.map(p => p.firstName), ['Flo']);
    assert.deepEqual(found.unanswered.map(p => p.firstName), ['Gil'], 'a rating on file answers it for Hal');
    assert.deepEqual(found.unrated.map(p => p.firstName), ['Bo', 'Gil'], 'Flo waits on the match question');
    assert.equal(found.sameName.length, 1);
    assert.equal(new Set(people.map(p => p.key)).size, people.length, 'every person can be told apart');
    assert.equal(answerMatch(found.matches[0], true).rating, 7);
    assert.equal(answerMatch(found.matches[0], false).rating, null);
    assert.deepEqual(found.toRate, found.unrated);
    const by = Object.fromEntries(people.map(p => [p.firstName, p]));
    const later = findProblems([{ ...by.Bo, rating: 4 }, { ...by.Ana, rating: null }, answerMatch(by.Flo, true), answerMatch({ ...by.Flo, askNew: true }, true)]);
    assert.deepEqual([later.toRate.map(p => p.firstName), later.unrated.map(p => p.firstName)], [['Bo', 'Ana'], ['Ana']],
        'someone rated here keeps their row, and a cleared rating comes back');
    assert.equal(later.unanswered.length, 0, 'the same person as before is not asked whether they are new');
});

test('a newer download keeps the answers already given', () => {
    const first = importPeople([row('Bo', 'Lee', { skillRating: 0 }), row('Ana', 'Ruiz')]);
    const answered = [{ ...first[0], rating: 6, position: 'Defense' }, first[1], { ...personFromSite({ firstName: 'Pat', lastName: 'Gee', email: 'pat@example.test', position: 'D', skillRating: 8 }) }];
    const again = importPeople([row('Ana', 'Ruiz'), row('Bo', 'Lee', { skillRating: 0 }), row('New', 'Guy', { skillRating: 0 })], answered);
    assert.deepEqual(again.map(p => [p.firstName, p.rating, p.position]),
        [['Ana', 5, 'Forward'], ['Bo', 6, 'Defense'], ['New', null, 'Forward'], ['Pat', 8, 'Defense']]);
});

test('referees come from their role, and a change made by hand sticks', () => {
    const [ana, bo] = importPeople([
        row('Ana', 'Ruiz', { isRef: true }),
        row('Bo', 'Lee', { potentialMatchFound: true, potentialMatchEmail: 'old.bo@example.test', potentialMatchIsRef: true })
    ]);
    assert.deepEqual([ana.isRef, bo.isRef], [true, false]);
    assert.equal(answerMatch(bo, true).isRef, true);
    assert.equal(answerMatch(answerMatch(bo, true), false).isRef, false);
    assert.equal(personFromSite({ firstName: 'Pat', lastName: 'Gee', email: 'pat@example.test', isRef: true }).isRef, true);

    const sitsOut = { ...ana, isRef: false };
    const cy = importPeople([row('Cy', 'Oh')])[0];
    const newer = importPeople([row('Ana', 'Ruiz', { isRef: true }), row('Cy', 'Oh', { isRef: true })], [sitsOut, cy]);
    assert.deepEqual(newer.map(p => p.isRef), [false, true]);
});

test('last season\'s GM is found under a new email, but never by a guess', () => {
    const people = importPeople([row('Ana', 'Ruiz', { email: 'new.ana@example.test' }), row('Michael', 'Hanson')]);
    const who = (firstName, lastName, email) => findSignUp({ firstName, lastName, email }, people)?.firstName;
    assert.equal(who('Ana', 'Ruiz', 'old.ana@example.test'), 'Ana');
    assert.equal(who('Mick', 'Changed', 'michael.hanson@example.test'), 'Michael');
    assert.equal(who('Mike', 'Hanson', 'mike@example.test'), undefined);
});

test('buddy answers are split the way people write them', () => {
    assert.deepEqual(splitPick('Ana Ruiz and Bo Lee'), ['Ana Ruiz', 'Bo Lee']);
    assert.deepEqual(splitPick('Ana Ruiz & Bo Lee; Cy Oh (or Di Fox)'), ['Ana Ruiz', 'Bo Lee', 'Cy Oh', 'Di Fox']);
    assert.deepEqual(splitPick('Ana Ruiz. Bo Lee :)'), ['Ana Ruiz', 'Bo Lee']);
    assert.deepEqual(splitPick('1) Ana Ruiz 2) Bo Lee - Cy Oh | "Di Fox"\nEd Ray*'), ['Ana Ruiz', 'Bo Lee', 'Cy Oh', 'Di Fox', 'Ed Ray']);
    assert.deepEqual(splitPick("J.T. Ruiz, Sarah O'Brien, Mike St. John, Jo Lee-Fox, Zoë Núñez"),
        ['JT Ruiz', "Sarah O'Brien", 'Mike St John', 'Jo Lee-Fox', 'Zoë Núñez'], 'marks inside a name stay');
    assert.deepEqual(splitPick('Andy Sandor'), ['Andy Sandor']);
    for (const nothing of ['', ' ', 'N/A', 'none', 'n/a.', '-', undefined]) assert.deepEqual(splitPick(nothing), []);
});

test('a typed name is matched, guessed, or left alone', () => {
    const people = importPeople([row('Michael', 'Hanson'), row('Sarah', "O'Brien"), row('Tom', 'Berg'), row('Tim', 'Berg'), row('Jo', 'Vance')]);
    const kind = (name, self) => { const r = findBuddy(name, people, self); return [r.kind, ...r.options.map(p => p.firstName)]; };
    assert.deepEqual(kind('michael hanson'), ['match', 'Michael']);
    assert.deepEqual(kind('Sarah OBrien'), ['match', 'Sarah']);
    assert.deepEqual(kind('Mike Hanson'), ['guess', 'Michael']);
    assert.deepEqual(kind('Mike Hansen'), ['guess', 'Michael']);
    assert.deepEqual(kind('Mike H'), ['guess', 'Michael']);
    assert.deepEqual(kind('Sarah'), ['guess', 'Sarah']);
    assert.deepEqual(kind('Berg'), ['several', 'Tom', 'Tim']);
    assert.deepEqual(kind('Karen Hanson'), ['none'], 'a shared last name is not enough');
    assert.deepEqual(kind('Jo Vance', people[4]), ['self']);
});

test('buddy names are read against who signed up', () => {
    const others = [
        row('Toby', 'Harlow'), row('Miles', 'Pennington'), row('Hugo', 'Ashby II'), row('Oscar', 'Fennimore'), row('Amy', 'May'), row('Jo', 'Van Der Berg')
    ];
    const read = (buddyPick) => buddyRequests(setupWith([row('Al', 'Dunn', { buddyPick }), ...others])).map(r => [r.name, r.kind]);
    assert.deepEqual(read('Toby Harlow. Miles Pennington'), [['Toby Harlow', 'match'], ['Miles Pennington', 'match']]);
    assert.deepEqual(read('Toby Harlow Miles Pennington Amy May'), [['Toby Harlow', 'match'], ['Miles Pennington', 'match'], ['Amy May', 'match']]);
    assert.deepEqual(read('Hugo Ashby, Oscar Erik Fennimore'), [['Hugo Ashby', 'guess'], ['Oscar Erik Fennimore', 'guess']]);
    assert.deepEqual(read('Jo Van Der Berg'), [['Jo Van Der Berg', 'match']]);
    assert.deepEqual(read('Hank Burr (if he enrolls in this league, he may play D)'), [['Hank Burr', 'none']], 'a remark is not a name');
    assert.deepEqual(read('If possible'), [['If possible', 'none']], 'an answer nobody can read is still shown');
    assert.deepEqual(read('would like to play with Toby Harlow'), [['Toby Harlow', 'match']]);
    assert.deepEqual(read('Toby Harlow and toby harlow'), [['Toby Harlow', 'match']]);
});

test('a guess counts only once somebody confirms it', () => {
    const setup = setupWith([
        row('Michael', 'Hanson', { buddyPick: 'Jo Vance' }), row('Jo', 'Vance', { buddyPick: 'Mike Hanson, Gone Person' }), row('Al', 'Dunn', { buddyPick: 'Jo Vance' })
    ]);
    const before = summarizeBuddies(buddyRequests(setup));
    assert.deepEqual([before.twoWay, before.oneWay, before.toConfirm.length, before.notFound.length], [0, 2, 1, 1]);
    const answer = (to) => ({ ...setup, buddyAnswers: { [before.toConfirm[0].id]: to } });
    const yes = summarizeBuddies(buddyRequests(answer('michael.hanson@example.test')));
    assert.deepEqual([yes.twoWay, yes.oneWay, yes.toConfirm.length], [1, 1, 0]);
    const no = summarizeBuddies(buddyRequests(answer(NOBODY)));
    assert.deepEqual([no.twoWay, no.oneWay, no.toConfirm.length, no.notFound.length], [0, 2, 0, 2]);
    const jo = toBoard(answer('michael.hanson@example.test')).playerPool.find(p => p.firstName === 'Jo');
    assert.equal(jo.buddyPick, 'Michael Hanson, Gone Person', 'the board gets the real name, and keeps the one nobody matched');
});

test('a name two players share is never linked by the board', () => {
    const setup = setupWith([row('Ana', 'Ruiz'), row('Ana', 'Ruiz', { email: 'ana2@example.test' }), row('Bo', 'Lee', { buddyPick: 'Ana Ruiz' }),
        row('Tom', 'Berg'), row('Tim', 'Berg'), row('Cy', 'Oh', { buddyPick: 'Berg' })]);
    const asked = (name) => toBoard(setup).playerPool.find(p => p.firstName === name).buddyPick;
    assert.equal(asked('Bo'), 'Ana Ruiz (name shared by two players)');
    assert.equal(asked('Cy'), 'Berg', 'two people it could be are not one shared name');
});

test('the board gets every person once, with GMs on their teams', () => {
    let setup = setupWith([row('Ana', 'Ruiz'), row('Bo', 'Lee'), row('Cy', 'Oh', { skillRating: 0, status: 'Rookie' })]);
    setup = { ...setup, gms: { 'ana.ruiz@example.test': 2, 'bo.lee@example.test': ANY_TEAM } };
    assert.deepEqual(drawTeams(setup).gms, { 'ana.ruiz@example.test': 2, 'bo.lee@example.test': 1 });
    const board = toBoard(setup);
    assert.equal(board.isLive, true);
    assert.deepEqual(board.teams.map(t => t.players.map(p => [p.firstName, p.isGm])), [[['Bo', true]], [['Ana', true]]]);
    assert.deepEqual(board.playerPool.map(p => [p.firstName, p.skillRating, p.status, p.isGm]), [['Cy', 0, 'Rookie', false]]);
    assert.equal(new Set(board.teams.map(t => t.color)).size, 2);
    assert.equal(toSetupPayload(setup).isLive, false);
});

test('thirteen teams start in thirteen jersey colors, Yellow among them', () => {
    const { teams } = newSetup({ league: { id: 2 }, season: { id: 40, name: 'Demo' }, teamCount: 13 });
    assert.equal(new Set(teams.map(t => t.color)).size, 13);
    assert.ok(teams.some(t => t.color === 'Yellow'));
    assert.ok(teams.every(t => /^#[0-9a-f]{6}$/.test(TEAM_COLORS[t.color])));
});

test('late sign-ups are only the people not in the draft yet', () => {
    const inDraft = [{ firstName: 'Ana', lastName: 'Ruiz', email: 'Ana.Ruiz@example.test' }, { firstName: 'Bo', lastName: 'Lee', email: 'old.bo@example.test' }];
    const late = findLate([
        row('Ana', 'Ruiz'), row('Bo', 'Lee'), row('Cy', 'Oh', { skillRating: 0, buddyPick: 'Ana Ruiz & Bo Lee' }),
        row('Goal', 'Ie', { onGoalieList: true }), row('No', 'Mail', { email: '' })
    ], inDraft);
    assert.deepEqual(late.map(l => [l.player.firstName, l.sameName, l.player.skillRating, l.player.buddyPick]),
        [['Bo', true, 5, ''], ['Cy', false, 0, 'Ana Ruiz, Bo Lee']]);
});

test('steps say what is in the way', () => {
    const setup = setupWith([]);
    assert.equal(firstBlocked(setup).id, 'registration');
    const ready = { ...setup, people: importPeople([row('Ana', 'Ruiz'), row('Bo', 'Lee'), row('Cy', 'Oh', { skillRating: 0 })]) };
    const withGms = (n) => ({ ...ready, gms: Object.fromEntries(ready.people.slice(0, n).map(p => [p.key, ANY_TEAM])) });
    assert.equal(firstBlocked(ready).id, 'gms');
    const line = (at, id) => { const { ok, say, note } = standing(at, id); return [ok, say, note]; };
    assert.deepEqual(line(withGms(1), 'gms'), [false, 'Pick 1 more GM', '1 of 2 chosen']);
    assert.deepEqual(line(withGms(0), 'gms'), [false, 'Pick 2 more GMs', '0 of 2 chosen']);
    assert.equal(firstBlocked(withGms(2)), null, 'missing ratings can wait for the board');
    assert.deepEqual(line(withGms(3), 'gms'), [false, '1 GM too many', '3 of 2 chosen']);
    assert.deepEqual(line(withGms(2), 'gms'), [true, '2 GMs for 2 teams', '2 of 2 chosen']);
    assert.deepEqual(line(ready, 'review'), [true, 'Ready. 1 rating can wait', '1 without a rating']);
    assert.deepEqual(line(null, 'season'), [false, 'Pick a season', 'Not picked yet']);
    assert.deepEqual(line(setupWith([row('Go', 'Lee', { position: 'Goalie' })]), 'registration').slice(0, 2), [false, 'That’s the goalie list']);
    const twin = { potentialMatchFound: true, potentialMatchEmail: 'x@example.test', skillRating: 0 };
    assert.deepEqual(line(setupWith([row('Ana', 'Ruiz', twin)]), 'review'), [false, 'Settle 1 question: is it the same person?', '1 question open']);
    assert.deepEqual(line(setupWith([row('Ana', 'Ruiz', { email: '' })]), 'review').slice(0, 2), [false, 'Fix 1 email first']);
    assert.deepEqual(line(setupWith([row('Ana', 'Ruiz', { email: '' }), row('Bo', 'Lee', twin)]), 'review').slice(0, 2), [false, 'Settle 2 questions first']);
    const two = { [ready.people[0].key]: 1, [ready.people[1].key]: 1 };
    assert.deepEqual(line({ ...ready, gms: two }, 'gms').slice(0, 2), [false, 'Two GMs have the same team']);
    assert.equal(withTeamCount({ ...ready, gms: { [ready.people[0].key]: 2 } }, 1).teams.length, 2, 'never fewer than two teams');
    assert.deepEqual(Object.values(withTeamCount({ ...withTeamCount(ready, 5), gms: { a: 5, b: 2 } }, 3).gms), [ANY_TEAM, 2]);
});

test('every count of open buddy names matches its own list', () => {
    const setup = setupWith([
        row('Michael', 'Hanson'), row('Tom', 'Berg'), row('Tim', 'Berg'),
        row('Al', 'Dunn', { buddyPick: 'Mike Hanson, Berg, Gone Person' }), row('Bo', 'Lee', { buddyPick: 'Mike Hansen' })
    ]);
    const requests = buddyRequests(setup);
    assert.deepEqual(openBuddies(requests), { guesses: 2, several: 1, text: '2 to confirm, 1 to choose' });
    assert.equal(standing(setup, 'buddies').note, '2 to confirm, 1 to choose');
    const settled = { ...setup, buddyAnswers: Object.fromEntries(requests.map(r => [r.id, NOBODY])) };
    assert.deepEqual([standing(settled, 'buddies').say, standing(settled, 'buddies').ok], ['Every name is settled', true]);
    assert.equal(standing(setupWith([row('Al', 'Dunn')]), 'buddies').note, 'Nobody asked');
});

test('a GM can be removed and put back, and teams never double up', () => {
    const site = (firstName, lastName) => ({ firstName, lastName, email: `${firstName}.${lastName}@example.test`.toLowerCase(), position: 'F', skillRating: 6 });
    const start = startGms(setupWith([row('Bo', 'Lee'), row('Ana', 'Ruiz'), row('Cy', 'Oh')]), [site('Ana', 'Ruiz'), site('Bo', 'Lee'), site('Gone', 'Guy')]);
    const names = (s) => gmRows(s).map(r => [r.person.firstName, r.isGm]);
    assert.deepEqual(names(start), [['Bo', true], ['Ana', true]], 'by last name, and only the ones who signed up');
    const bo = start.people[0];

    const seated = seatGm(seatGm(start, 'bo.lee@example.test', 1), 'ana.ruiz@example.test', 2);
    assert.deepEqual(Object.values(seatGm(seated, 'bo.lee@example.test', 2).gms), [2, 1], 'a taken team swaps');
    assert.deepEqual(Object.values(seatGm(seated, 'bo.lee@example.test', ANY_TEAM).gms), [ANY_TEAM, 2]);

    const without = removeGm(seated, bo);
    assert.deepEqual(names(without), [['Bo', false], ['Ana', true]], 'the row stays where it was');
    assert.equal(without.people.length, 3, 'and they are still a player');
    assert.deepEqual(names(makeGm(without, bo)), [['Bo', true], ['Ana', true]]);

    const extra = personFromSite(site('Gone', 'Guy'));
    const added = makeGm(without, extra);
    assert.deepEqual([names(added).at(-1), added.people.length], [['Gone', true], 4]);
    const back = removeGm(added, extra);
    assert.deepEqual([names(back).at(-1), back.people.length], [['Gone', false], 3], 'somebody who never signed up does not end up in the pool');
    assert.deepEqual([names(makeGm(back, extra)).at(-1), makeGm(back, extra).people.length], [['Gone', true], 4]);
    assert.deepEqual(names(withFile(back, [row('Bo', 'Lee'), row('Ana', 'Ruiz'), row('Gone', 'Guy')], 'b.csv')).at(-1), ['Gone', false]);
});

test('a GM who is not in a newer file is not a GM any more', () => {
    const before = startGms(setupWith([row('Ana', 'Ruiz'), row('Bo', 'Lee')]), [{ email: 'ana.ruiz@example.test', firstName: 'Ana', lastName: 'Ruiz' }, { email: 'bo.lee@example.test', firstName: 'Bo', lastName: 'Lee' }]);
    const after = withFile(before, [row('Ana', 'Ruiz'), row('Cy', 'Oh'), row('Di', 'Fox')], 'newer.csv');
    assert.deepEqual([Object.keys(after.gms), standing(after, 'gms').say], [['ana.ruiz@example.test'], 'Pick 1 more GM']);
    assert.deepEqual(fileChange(before.people, after.people), { added: 2, gone: 1 });
});

test('the file is summed up in plain numbers', () => {
    const { people } = setupWith([
        row('Ana', 'Ruiz', { isRef: true }), row('Bo', 'Lee', { status: 'Rookie', skillRating: 0, position: 'Defense' }),
        row('Cy', 'Oh', { newUnanswered: true, ratingFoundInDb: false, skillRating: 0 }), row('Di', 'Fox', { potentialMatchFound: true, potentialMatchEmail: 'x@example.test', skillRating: 0 })
    ]);
    assert.deepEqual(fileSummary(people), [
        '2 are returning, 1 is new and 1 didn’t say.', '3 forwards and 1 defense.',
        '1 already has a rating. 2 don’t yet and 1 may have played here under another email.', '1 is a referee in this league.'
    ]);
    assert.equal(draftTitle({ league: { name: 'C League' }, season: { name: 'Winter 2027' } }), 'C League, Winter 2027');
    assert.equal(draftTitle({ league: { name: 'C League' }, season: { name: 'Winter C League 2027' } }), 'Winter C League 2027');
});
