import { request } from './api';
import { DraftService } from './DraftService';

/**
 * The draft skate, where the GMs rate the players who are new to the league.
 *
 * The first half is the commissioner's and needs a sign-in. The second half is what a GM's own page
 * uses: no sign-in, only the token in their link.
 */
const SKATE = '/api/league/draft-skate';
const PAGE = '/auth/draft-skate';

const send = (url, method, body) => request(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

export const draftSkateApi = {
    /** `{ skate }`, which is null when the league has none going. */
    current: (leagueId) => request(`${SKATE}?leagueId=${leagueId}`),

    /** Only the new players in the file are read. `{ skate, added, missing }` */
    addFile: (leagueId, file) => DraftService.upload(`${SKATE}/registration?leagueId=${leagueId}`, file),

    /** `{ rookieId: { jerseyColor, jerseyNumber, absent } }`, with only what changed. Everything from here on returns the skate. */
    editRookies: (id, edits) => send(`${SKATE}/${id}/rookies`, 'PUT', edits),
    removeRookie: (id, rookieId) => send(`${SKATE}/${id}/rookies/${rookieId}`, 'DELETE'),
    replaceLink: (id) => send(`${SKATE}/${id}/link`, 'POST'),
    reopenGm: (id, gmId) => send(`${SKATE}/${id}/gms/${gmId}/reopen`, 'POST'),
    removeGm: (id, gmId) => send(`${SKATE}/${id}/gms/${gmId}`, 'DELETE'),
    discard: (id) => send(`${SKATE}/${id}`, 'DELETE'),

    // ---------------------------------------- a GM's own page

    /** `{ league }` */
    lookUp: (join) => request(`${PAGE}/join?t=${encodeURIComponent(join)}`),
    /** `{ token }`, which opens the new page. */
    join: (join, name) => send(`${PAGE}/join`, 'POST', { token: join, name }),
    page: (token) => request(`${PAGE}/sheet?t=${encodeURIComponent(token)}`),
    /** `{ rookieId: rating }`. A null takes a rating back. */
    rate: (token, ratings) => send(`${PAGE}/sheet`, 'PUT', { token, ratings }),
    /** Somebody at the skate who isn't on the sheet: `{ firstName, lastName, position, jerseyColor, jerseyNumber }`. Every GM gets them. */
    addSkater: (token, skater) => send(`${PAGE}/sheet/skaters`, 'POST', { token, skater }),
    finalize: (token) => send(`${PAGE}/sheet/finalize`, 'POST', { token })
};

export default draftSkateApi;
