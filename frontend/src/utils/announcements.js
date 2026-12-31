import { gameDateKey } from './gameTime.js';

/** Today at the rink, as YYYY-MM-DD. The server shows and hides posts by this same Central day. */
export const leagueToday = (now = new Date()) => gameDateKey(now);

/** A YYYY-MM-DD date some days later. */
export function addDays(date, days) {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** What visitors see of a post right now: 'live', 'scheduled', 'ended', or 'hidden' when it was taken down. */
export function postStatus(post, today = leagueToday()) {
    if (!post.isActive) return 'hidden';
    if (post.endDate && post.endDate < today) return 'ended';
    if (post.startDate && post.startDate > today) return 'scheduled';
    return 'live';
}

/**
 * Finishes links typed without a full address. A browser reads "example.com" as a page on our own site,
 * and the phone app leaves it out. Addresses that are already whole, and ones on our site ("/schedule"), stay as they are.
 */
export function fixLinks(html) {
    return (html || '').replace(/(<a\b[^>]*?\shref=")([^"]*)"/gi, (whole, start, typed) => {
        const address = typed.trim();
        if (!address || /^(?:(?:https?|mailto|tel|sms):|[/#])/i.test(address)) return `${start}${address}"`;
        return `${start}${/^[^\s/@]+@[^\s/@]+$/.test(address) ? 'mailto:' : 'https://'}${address}"`;
    });
}
