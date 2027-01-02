import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { HOW_TO_TOPICS, canUseHowTo, clock, howToPath, howToTopicsFor } from '../src/components/admin/howto/howToTopics.js';
import { canOpenAdminTool } from '../src/utils/leagueSelection.js';

const file = (id, type) => new URL(`../src/assets/how-to/${id}.${type}`, import.meta.url);

test('every how-to has its video and cover, and the written steps match the video', () => {
    for (const topic of HOW_TO_TOPICS) {
        for (const type of ['mp4', 'jpg']) assert.ok(existsSync(file(topic.id, type)), `${topic.id}.${type} is missing`);
        const { seconds, steps } = JSON.parse(readFileSync(file(topic.id, 'json'), 'utf8'));
        assert.deepEqual(topic.steps.map(s => s.name), steps.map(s => s.name), topic.id);
        const times = steps.map(s => s.at);
        assert.deepEqual(times, [...times].sort((a, b) => a - b), `${topic.id}: steps out of order`);
        assert.ok(times[0] > 0 && times.at(-1) < seconds, `${topic.id}: a step starts outside the video`);
    }
});

test('admins and commissioners get the how-tos, whichever season is picked; nobody else does', () => {
    const inLeague = { roles: ['USER', 'LEAGUE_ADMIN'], commissions: ['D'] };
    const elsewhere = { roles: ['USER'], commissions: ['D'] };
    const notForAdminsOnly = HOW_TO_TOPICS.filter(t => t.audience !== 'admin');
    for (const [user, topics] of [[inLeague, notForAdminsOnly], [elsewhere, notForAdminsOnly], [{ roles: ['ADMIN'] }, HOW_TO_TOPICS]]) {
        assert.equal(canOpenAdminTool(user, 'how-to'), true);
        assert.deepEqual(howToTopicsFor(user), topics);
    }
    for (const user of [{ roles: ['USER', 'GM', 'PLAYER'], commissions: [] }, null]) {
        assert.equal(canOpenAdminTool(user, 'how-to'), false);
        assert.deepEqual(howToTopicsFor(user), []);
    }
});

test('a how-to is for admins only when its tool is', () => {
    const commissioner = { roles: ['USER', 'LEAGUE_ADMIN'], commissions: ['D'] };
    for (const { id, audience, tool } of HOW_TO_TOPICS.filter(t => t.tool)) assert.equal(audience === 'admin', !canOpenAdminTool(commissioner, tool), id);
});

test('how-tos for people who can’t open Admin stay out of it', () => {
    for (const { id, audience, tool } of HOW_TO_TOPICS) {
        const open = ['everyone', 'gm', 'coordinator'].includes(audience);
        assert.equal(howToPath(id), open ? `/how-to/${id}` : `/admin?tab=how-to&topic=${id}`);
        assert.equal(!tool, open, id);
    }
});

test('the button on those shows only to people it leads somewhere for', () => {
    const shows = (user, id) => canUseHowTo(user, HOW_TO_TOPICS.find(t => t.id === id));
    const people = { visitor: null, player: { roles: ['USER', 'PLAYER'] }, goalies: { roles: ['USER', 'GOALIE_COORDINATOR'] }, refs: { roles: ['USER', 'REF_COORDINATOR'] },
        scorekeepers: { roles: ['USER', 'SCOREKEEPER_COORDINATOR'] }, commissioner: { roles: ['USER', 'LEAGUE_ADMIN'] }, admin: { roles: ['USER', 'ADMIN'] } };
    const who = (id) => Object.keys(people).filter(name => shows(people[name], id));
    assert.deepEqual(who('first-sign-in'), ['visitor']);
    assert.deepEqual(who('gm-dashboard'), Object.keys(people).slice(1));
    assert.deepEqual(who('goalie-coordinator'), ['goalies', 'commissioner', 'admin']);
    assert.deepEqual(who('ref-coordinator'), ['refs', 'scorekeepers', 'commissioner', 'admin']);
});

test('times read like a clock', () => {
    assert.equal(clock(88), '1:28');
    assert.equal(clock(5.9), '0:05');
});
