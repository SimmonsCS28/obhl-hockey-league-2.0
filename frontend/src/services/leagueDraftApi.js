import { request } from './api';

/**
 * League Draft Tool API client (admin ?tab=draft).
 *
 * NOT to be confused with draftApi.js, which belongs to the separate Tournament Draft and
 * talks to /tournaments/{slug}/draft. The two tools share a name and nothing else: this one
 * persists a whole-board JSON blob to draft_saves, the tournament one drives normalized
 * per-pick tables.
 *
 * Every call routes through the shared request() helper so it picks up the same auth header,
 * 401 session handling and server-message extraction as the rest of the app. DraftDashboard
 * previously hand-rolled fetch() for all of these, with manual Bearer headers and two
 * different base-URL conventions in the same file.
 *
 * The registration upload is the one deliberate exception and stays in DraftService.js: it is
 * multipart/form-data and request() forces Content-Type: application/json, which would strip
 * the multipart boundary.
 *
 * Note these live under /api/league (the gateway's league-service proxy), not /api/v1 —
 * request() passes that prefix through untouched.
 */
const DRAFT_BASE = '/api/league/draft';

export const leagueDraftApi = {
    /** The leagues the signed-in person is commissioner of. Everything below needs one of them. */
    async leagues() {
        return request(`${DRAFT_BASE}/leagues`);
    },

    /** The league's unfinished draft, if any, and which of its seasons can still be drafted. */
    async status(leagueId) {
        return request(`${DRAFT_BASE}/status?leagueId=${leagueId}`);
    },

    async createSeason(season) {
        return request(`${DRAFT_BASE}/seasons`, { method: 'POST', body: JSON.stringify(season) });
    },

    /** The GMs from the league's last season that had any. */
    async lastGms(leagueId) {
        return request(`${DRAFT_BASE}/last-gms?leagueId=${leagueId}`);
    },

    /** The league's teams in the seasons before this one, latest first: `[{ name, teams: [[{ name, email }]] }]`. */
    async pastTeams(leagueId, seasonId) {
        return request(`${DRAFT_BASE}/past-teams?leagueId=${leagueId}&seasonId=${seasonId}`);
    },

    /** People the site already knows, by name. */
    async findPeople(leagueId, name) {
        return request(`${DRAFT_BASE}/people?leagueId=${leagueId}&q=${encodeURIComponent(name)}`);
    },

    async getById(draftId) {
        return request(`${DRAFT_BASE}/${draftId}`);
    },

    /**
     * Starts a draft and returns it, including the id to update from here on. Refused when the
     * league already has one going, or when the season has been drafted.
     */
    async create(draftState) {
        return request(`${DRAFT_BASE}/save`, {
            method: 'POST',
            body: JSON.stringify(draftState)
        });
    },

    /** Throws away a draft that was never finalized. */
    async discard(draftId) {
        return request(`${DRAFT_BASE}/save/${draftId}`, { method: 'DELETE' });
    },

    /** Overwrites a draft in progress. This is the call auto-save makes. */
    async update(draftId, draftState) {
        return request(`${DRAFT_BASE}/save/${draftId}`, {
            method: 'PUT',
            body: JSON.stringify(draftState)
        });
    },

    /**
     * Commits the draft: creates the season's teams and players.
     * One-way — the backend validates that every team has a GM first.
     */
    async finalize(draftId) {
        return request(`${DRAFT_BASE}/${draftId}/finalize`, { method: 'POST' });
    },

    /** Whether a read-only share link is currently live. Never returns the token itself. */
    async shareStatus(draftId) {
        return request(`${DRAFT_BASE}/${draftId}/share`);
    },

    /**
     * Mints a share link and returns { token }. This is the ONLY time the raw token exists in a
     * readable form — only its hash is stored — so whatever calls this has to show it to the
     * operator immediately. Calling it again rotates the token and kills any link already shared.
     */
    async createShare(draftId) {
        return request(`${DRAFT_BASE}/${draftId}/share`, { method: 'POST' });
    },

    /** Turns sharing off. Every link already handed out stops working. */
    async revokeShare(draftId) {
        return request(`${DRAFT_BASE}/${draftId}/share`, { method: 'DELETE' });
    }
};

export default leagueDraftApi;
