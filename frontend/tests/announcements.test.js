import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, fixLinks, leagueToday, postStatus } from '../src/utils/announcements.js';

test('the day is the rink’s day, also in the evening when UTC is already on tomorrow', () => {
    assert.equal(leagueToday(new Date('2027-01-01T01:30:00Z')), '2026-12-31');   // 7:30 PM in winter
    assert.equal(leagueToday(new Date('2027-01-01T06:00:00Z')), '2027-01-01');   // midnight
    assert.equal(leagueToday(new Date('2027-07-02T04:59:00Z')), '2027-07-01');   // 11:59 PM in summer
});

test('two weeks later crosses months, years and the clock change', () => {
    assert.equal(addDays('2026-12-31', 14), '2027-01-14');
    assert.equal(addDays('2027-03-07', 14), '2027-03-21');
    assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('a post is live from its first day through its last', () => {
    const post = { isActive: true, startDate: '2027-01-05', endDate: '2027-01-10' };
    assert.equal(postStatus(post, '2027-01-04'), 'scheduled');
    assert.equal(postStatus(post, '2027-01-05'), 'live');
    assert.equal(postStatus(post, '2027-01-10'), 'live');
    assert.equal(postStatus(post, '2027-01-11'), 'ended');
    assert.equal(postStatus({ isActive: true, startDate: null, endDate: null }, '2027-01-11'), 'live');
});

test('a post that was taken down says so, whatever its dates', () => {
    for (const endDate of [null, '2026-12-01', '2027-02-01']) assert.equal(postStatus({ isActive: false, endDate }, '2027-01-11'), 'hidden');
});

test('links typed without a full address get one', () => {
    assert.equal(fixLinks('<p><a href="example.com/skate" rel="noopener">Sign up</a></p>'), '<p><a href="https://example.com/skate" rel="noopener">Sign up</a></p>');
    assert.equal(fixLinks('<a rel="noopener" href=" www.example.com:8080 ">x</a>'), '<a rel="noopener" href="https://www.example.com:8080">x</a>');
    assert.equal(fixLinks('<a href="httpbin.example.com">x</a>'), '<a href="https://httpbin.example.com">x</a>');
    assert.equal(fixLinks('<a href="captain@example.com">x</a>'), '<a href="mailto:captain@example.com">x</a>');
});

test('whole links, links on our own site, and other text stay as they are', () => {
    for (const html of ['<a href="https://example.com/a?b=c&amp;d">x</a>', '<a href="HTTP://example.com">x</a>', '<a href="mailto:a@example.com">x</a>', '<a href="tel:6085550100">x</a>',
        '<a href="/schedule">x</a>', '<a href="#rules">x</a>', '<p>Type href="example.com" here</p>', '']) assert.equal(fixLinks(html), html);
    assert.equal(fixLinks(null), '');
    assert.equal(fixLinks(fixLinks('<a href="example.com">x</a>')), '<a href="https://example.com">x</a>');
});
