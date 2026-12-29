import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ageOf, byJersey, changeSkateRating, finalizeSkate, noteSkate, recheckSkate, reviewSkate, sharedJerseys, skateRows, skipSkate, withPending
} from '../src/components/admin/draft/draftSkate.js';
import { answerMatch, findProblems, importPeople, newSetup, standing, toBoard, withFile } from '../src/components/admin/draft/draftSetup.js';

const signUp = (firstName, lastName, more = {}) => ({
    firstName, lastName, email: `${firstName}.${lastName}@example.test`.toLowerCase(), position: 'Forward',
    skillRating: 0, ratingFoundInDb: false, status: 'Rookie', selfRating: 'Level 3', buddyPick: '', ...more
});
const setupWith = (rows) => ({
    ...newSetup({ league: { id: 2 }, season: { id: 40, name: 'Demo' }, teamCount: 2 }), people: importPeople(rows)
});
const rookie = (id, firstName, lastName, average, more = {}) => ({
    id, firstName, lastName, email: `${firstName}.${lastName}@example.test`.toLowerCase(), position: 'Forward',
    jerseyColor: 'White', jerseyNumber: String(id), absent: false, ratings: average ? 3 : 0, average, ...more
});
const skateOf = (...rookies) => ({ id: 7, rookies, gms: [] });
const ratingOf = (setup, firstName) => setup.people.find(p => p.firstName === firstName).rating;

test('jerseys sort by colour, then as numbers, with nobody lost', () => {
    const list = [
        { lastName: 'D', firstName: '', jerseyColor: '', jerseyNumber: '' }, { lastName: 'A', firstName: '', jerseyColor: 'Black', jerseyNumber: '2' },
        { lastName: 'B', firstName: '', jerseyColor: 'White', jerseyNumber: '12' }, { lastName: 'C', firstName: '', jerseyColor: 'White', jerseyNumber: '9' }
    ];
    assert.deepEqual(list.sort(byJersey).map(r => r.lastName), ['C', 'B', 'A', 'D']);
});

test('only two people on the ice in the same jersey are a problem', () => {
    const same = { jerseyColor: 'Red', jerseyNumber: '4' };
    const list = [rookie(1, 'Ana', 'Ruiz', null, same), rookie(2, 'Bo', 'Lee', null, same), rookie(3, 'Cy', 'Oh', null, { ...same, absent: true }),
        rookie(4, 'Di', 'Fox', null, { jerseyColor: 'Red', jerseyNumber: '' }), rookie(5, 'Ed', 'Kim', null, { jerseyColor: 'Red', jerseyNumber: '' })];
    const shared = sharedJerseys(list);
    assert.deepEqual(Object.keys(shared), ['1', '2']);
    assert.deepEqual(shared[1].map(r => r.id), [2]);
    assert.equal(sharedJerseys(withPending(list, { 2: { jerseyNumber: '5' } }))[1], undefined, 'an edit that is still on its way counts');
});

test('the wizard asks once there are ratings, and waits for the answer', () => {
    const skate = skateOf(rookie(1, 'Bo', 'Lee', 6));
    const before = setupWith([signUp('Bo', 'Lee')]);
    assert.equal(noteSkate(before, null), before);
    assert.equal(noteSkate(before, skateOf(rookie(1, 'Bo', 'Lee', null))), before, 'nothing to import yet');
    const asked = noteSkate(before, skate);
    assert.equal(standing(asked, 'registration').ok, false);
    assert.equal(noteSkate(asked, skate), asked, 'looking again does not ask again');
    assert.equal(standing(reviewSkate(asked, skate), 'registration').ok, false, 'importing is not finalizing');
    assert.equal(standing(finalizeSkate(asked, skate), 'registration').ok, true);
    assert.equal(standing(skipSkate(asked), 'registration').ok, true);
    assert.equal(standing(noteSkate(asked, null), 'registration').ok, true, 'a skate that was discarded blocks nothing');
});

test('finalized ratings reach the player pool, and jerseys do not', () => {
    const skate = skateOf(rookie(1, 'Bo', 'Lee', 6), rookie(2, 'Cy', 'Oh', 4), rookie(3, 'Di', 'Fox', null, { absent: true }), rookie(4, 'Not', 'Signed', 9));
    let setup = noteSkate(setupWith([signUp('Ana', 'Ruiz', { skillRating: 8, ratingFoundInDb: true, status: 'Veteran' }), signUp('Bo', 'Lee'), signUp('Cy', 'Oh'), signUp('Di', 'Fox')]), skate);
    setup = reviewSkate(setup, skate);
    assert.deepEqual(skateRows(skate, setup).map(r => [r.rookie.firstName, r.person?.firstName, r.rating]),
        [['Di', 'Di', null], ['Bo', 'Bo', 6], ['Cy', 'Cy', 4], ['Not', undefined, 9]]);
    assert.equal(ratingOf(setup, 'Bo'), null, 'nothing is used before it is finalized');
    setup = finalizeSkate(changeSkateRating(setup, 2, 5), skate);
    assert.deepEqual(setup.people.map(p => [p.firstName, p.rating]), [['Ana', 8], ['Bo', 6], ['Cy', 5], ['Di', null]]);
    assert.deepEqual(findProblems(setup.people).unrated.map(p => p.firstName), ['Di']);
    const board = toBoard({ ...setup, gms: {} });
    assert.deepEqual(board.playerPool.map(p => [p.firstName, p.skillRating]).filter(([n]) => n !== 'Ana'), [['Bo', 6], ['Cy', 5], ['Di', 0]]);
    assert.doesNotMatch(JSON.stringify(board), /jersey|beforeSkate|skate"/i);
    assert.doesNotMatch(JSON.stringify(setup), /jersey/i, 'not even in what setup saves');
});

test('a changed rating is still there when the list is opened again, and skipping undoes it all', () => {
    const skate = skateOf(rookie(1, 'Bo', 'Lee', 6));
    let setup = finalizeSkate(changeSkateRating(noteSkate(setupWith([signUp('Bo', 'Lee', { skillRating: 3, ratingFoundInDb: true })]), skate), 1, 9), skate);
    assert.equal(ratingOf(setup, 'Bo'), 9);
    setup = reviewSkate({ ...setup, people: setup.people.map(p => ({ ...p, rating: 7 })) }, skate);
    assert.equal(skateRows(skate, setup)[0].rating, 7, 'a rating changed further on in setup is the one that shows');
    setup = skipSkate(setup);
    assert.equal(ratingOf(setup, 'Bo'), 3);
    assert.equal(setup.people[0].beforeSkate, undefined);
    setup = finalizeSkate(changeSkateRating(finalizeSkate(noteSkate({ ...setup, skate: null }, skate), skate), 1, null), skate);
    assert.equal(ratingOf(setup, 'Bo'), 3, 'clearing a skate rating brings back the one before it');
});

test('a family on one email, and somebody who changed theirs, are still told apart', () => {
    const skate = skateOf(
        rookie(1, 'Bo', 'Lee', 6, { email: 'lee@example.test' }), rookie(2, 'Al', 'Lee', 3, { email: 'lee@example.test' }),
        rookie(3, 'Zoë', "O'Hara", 7, { email: 'old@example.test' }), rookie(4, 'Sam', 'Roy', 2, { email: 'gone@example.test' })
    );
    const setup = setupWith([
        signUp('Al', 'Lee', { email: 'lee@example.test' }), signUp('Bo', 'Lee', { email: 'lee@example.test' }), signUp('Zoe', 'OHara'),
        signUp('Sam', 'Roy', { status: 'Veteran', skillRating: 8, ratingFoundInDb: true })
    ]);
    const got = Object.fromEntries(skateRows(skate, setup).map(r => [r.rookie.id, r.person && r.person.firstName]));
    assert.deepEqual(got, { 1: 'Bo', 2: 'Al', 3: 'Zoe', 4: null }, 'a veteran with the same name is somebody else');
});

test('a skate rating outlives the same-person question and a newer file', () => {
    const skate = skateOf(rookie(1, 'Flo', 'Kim', 6), rookie(2, 'Late', 'Comer', 4));
    const flo = signUp('Flo', 'Kim', { potentialMatchFound: true, potentialMatchId: 9, potentialMatchEmail: 'old@example.test', potentialMatchSkill: 8 });
    let setup = finalizeSkate(noteSkate(setupWith([flo]), skate), skate);
    setup = { ...setup, people: setup.people.map(p => answerMatch(p, true)) };
    assert.equal(ratingOf(setup, 'Flo'), 6);
    assert.equal(ratingOf(skipSkate(setup), 'Flo'), 8, 'without the skate it is the rating they had before');

    const same = recheckSkate(withFile(setup, [flo], 'again.csv'), skate);
    assert.equal(ratingOf(same, 'Flo'), 6);
    assert.equal(same.skate.answer, 'final', 'nobody new from the skate, so nothing to ask');
    const more = recheckSkate(withFile(setup, [flo, signUp('Late', 'Comer')], 'newer.csv'), skate);
    assert.equal(more.skate.answer, 'review', 'somebody from the skate has signed up since');
    assert.deepEqual(finalizeSkate(more, skate).people.map(p => p.rating), [6, 4]);
});

test('somebody a GM added at the skate is found by name, even signed up as returning, and the skate rating wins', () => {
    const added = { email: '', addedBy: 'Gail GM' };
    const skate = skateOf(rookie(1, 'Ray', 'Vet', 7, added), rookie(2, 'Sam', 'Twin', 5, added), rookie(3, 'Old', 'Rule', 8));
    const returning = { skillRating: 4, ratingFoundInDb: true, status: 'Veteran' };
    let setup = noteSkate(setupWith([
        signUp('Ray', 'Vet', returning),
        signUp('Sam', 'Twin', { ...returning, email: 'sam.one@example.test' }), signUp('Sam', 'Twin', { ...returning, email: 'sam.two@example.test' }),
        signUp('Old', 'Rule', { ...returning, email: 'other@example.test' })
    ]), skate);
    setup = reviewSkate(setup, skate);
    assert.deepEqual(skateRows(skate, setup).map(r => [r.rookie.firstName, !!r.person]), [['Old', false], ['Sam', false], ['Ray', true]],
        'two people with that name are left alone, and a name alone still is not enough for somebody from the file');
    setup = finalizeSkate(setup, skate);
    const ray = setup.people.find(p => p.firstName === 'Ray');
    assert.equal(ray.rating, 7, 'the skate rating replaces the old one');
    assert.equal(ray.beforeSkate.rating, 4, 'and the old one is kept, for when the ratings are taken out again');
    assert.equal(ratingOf(skipSkate(setup), 'Ray'), 4);
});

test('an age from the file is shown, and nothing when there is none', () => {
    assert.equal(ageOf({ age: 34 }), 'age 34');
    assert.equal(ageOf({ age: null }), '');
    assert.equal(ageOf({}), '');
    const [person] = importPeople([{ firstName: 'Ana', lastName: 'Ruiz', email: 'ana@example.com', position: 'Forward', skillRating: 0, status: 'Rookie', age: 34 }]);
    assert.equal(person.age, 34);
});
