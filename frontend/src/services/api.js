const API_BASE_URL = '/api/v1';
let requestSeasonId = null;
export const setRequestSeason = id => { requestSeasonId = id; };

// Helper to get auth token
const getAuthToken = () => localStorage.getItem('token');

// Helper to add auth header
const getAuthHeaders = () => {
    const token = getAuthToken();
    return token ? { 'Authorization': `Bearer ${token}` } : {};
};

// Centralized request helper.
// Exported so sibling service modules (e.g. tournamentApi.js) get the same auth header, 401
// session handling and server-error-message extraction, instead of hand-rolling fetch() the way
// the public pages currently do.
export const request = async (url, options = {}) => {
    // List prefixes that shouldn't be prepended with API_BASE_URL
    // '/api/league' is the gateway's league-service proxy (draft save/load/finalize and
    // the registration import). Like the games/stats proxies it is already a full path,
    // so it must not have the /api/v1 prefix prepended.
    const PROXY_PREFIXES = ['/games-api', '/stats-api', '/api/league'];
    const isProxyPath = PROXY_PREFIXES.some(prefix => url.startsWith(prefix));

    const fullUrl = url.startsWith('http') 
        ? url 
        : (url.startsWith(API_BASE_URL) || isProxyPath ? url : `${API_BASE_URL}${url}`);

    const headers = {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
        ...options.headers
    };

    try {
        const response = await fetch(fullUrl, {
            ...options,
            headers
        });

        if (!response.ok) {
            // 401 = not authenticated: a missing/expired/invalid token. End the session.
            // 403 = authenticated but forbidden (insufficient role): surface the error WITHOUT
            // logging out — being told "you can't do that" is not a reason to boot the user.
            if (response.status === 401 && !url.includes('/auth/login')) {
                console.warn(`Session expired (401) for ${url}`);
                window.dispatchEvent(new Event('auth-error'));
                throw new Error('Your session has expired. Please log in again.');
            }

            const errorBody = await response.text();
            // Surface the server's message (JSON {error|message} or plain text) cleanly.
            let message = errorBody, body = null;
            try {
                body = JSON.parse(errorBody);
                message = body.error || body.message || errorBody;
            } catch { /* not JSON — use raw text */ }
            // Some refusals say more than a message, such as which answer still stands.
            throw Object.assign(new Error(message || `Request failed with status ${response.status}`), { status: response.status, body });
        }

        const text = await response.text();
        return text ? JSON.parse(text) : {};
    } catch (error) {
        if (error.name === 'SyntaxError') {
            return {}; // Handle cases where response might not be JSON
        }
        throw error;
    }
};


// Multipart photo upload shared by the self-service and admin paths. Deliberately bypasses
// request(): that helper forces Content-Type: application/json, and for FormData the header
// must be left unset so the browser can add the multipart boundary. XHR for progress.
const uploadPlayerPhotoTo = (url, blob, onProgress) => {
    const formData = new FormData();
    formData.append('file', blob, 'photo.jpg');
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', url);
        const token = getAuthToken();
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.upload.onprogress = (e) => {
            if (onProgress && e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try { resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {}); } catch { resolve({}); }
                return;
            }
            if (xhr.status === 401) {
                window.dispatchEvent(new Event('auth-error'));
                reject(new Error('Your session has expired. Please log in again.'));
                return;
            }
            let message = xhr.responseText;
            try {
                const parsed = JSON.parse(xhr.responseText);
                message = parsed.error || parsed.message || message;
            } catch { /* not JSON — use raw text */ }
            reject(new Error(message || `Upload failed with status ${xhr.status}`));
        };
        xhr.onerror = () => reject(new Error('Upload failed — check your connection and try again.'));
        xhr.send(formData);
    });
};

// API client for backend services
const api = {
    // ============================================
    // AUTHENTICATION API
    // ============================================
    async signup(data) {
        return request('/users/signup', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async getSecurityQuestion(username) {
        return request(`/auth/security-question?username=${encodeURIComponent(username)}`);
    },

    async resetPassword(data) {
        return request('/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async forgotPassword(email) {
        return request('/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email })
        });
    },

    async resetPasswordWithToken(data) {
        return request('/auth/reset-password-with-token', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async login(usernameOrEmail, password) {
        // Special case for login as we don't want auth headers yet usually, 
        // but the request helper adds them safely if available.
        return request('/auth/login', {
            method: 'POST',
            body: JSON.stringify({ usernameOrEmail, password })
        });
    },

    async changePassword(oldPassword, newPassword, token, securityQuestion, securityAnswer) {
        const body = { oldPassword, newPassword };
        if (securityQuestion) body.securityQuestion = securityQuestion;
        if (securityAnswer) body.securityAnswer = securityAnswer;
        return request('/auth/change-password', {
            method: 'POST',
            headers: token ? { 'Authorization': `Bearer ${token}` } : {},
            body: JSON.stringify(body)
        });
    },

    async getProfile() {
        return request('/auth/profile');
    },

    async updateProfile(data) {
        return request('/auth/profile', {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    async logout() {
        try {
            await request('/auth/logout', { method: 'POST' });
        } catch (error) {
            console.error('Logout error:', error);
        }
    },

    // ============================================
    // GENERIC HTTP METHODS
    // ============================================
    async get(url) {
        return request(url);
    },

    async post(url, data = null) {
        return request(url, {
            method: 'POST',
            body: data ? JSON.stringify(data) : null
        });
    },

    async put(url, data) {
        return request(url, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    async delete(url) {
        return request(url, { method: 'DELETE' });
    },

    // ============================================
    // PLAYERS API (Proxied to Stats Service)
    // ============================================
    async getPlayers(params = {}) {
        const queryString = new URLSearchParams(params).toString();
        const url = `/players${queryString ? '?' + queryString : ''}`;
        return request(url);
    },

    // ============================================
    // TEAMS API
    // ============================================
    // Takes the same optional params object as getPlayers -- callers already pass
    // { seasonId }, and teams are per-season rows, so an unfiltered call returns every
    // team the league has ever had.
    async getTeams(params = {}) {
        const filtered = Object.fromEntries(
            Object.entries(params).filter(([, v]) => v != null && v !== '')
        );
        const queryString = new URLSearchParams(filtered).toString();
        return request(`/teams${queryString ? '?' + queryString : ''}`);
    },

    // Teams with this season's precomputed stats (points/wins/GF/GA), for standings ranking.
    async getStandings(seasonId) {
        return request(`/teams?seasonId=${seasonId}`);
    },

    async getTeam(id) {
        return request(`/teams/${id}`);
    },

    async updateTeam(id, data) {
        return request(`/teams/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    // ============================================
    // USERS API
    // ============================================
    async getUserPublicName(userId) {
        if (!userId) return null;
        try {
            const data = await request(`/users/${userId}/name`);
            const name = `${data.firstName || ''} ${data.lastName || ''}`.trim();
            return name || null;
        } catch {
            return null;
        }
    },

    // ============================================
    // GAMES API (Game Service on port 8002)
    // ============================================
    async getGames(seasonId = null) {
        const GAME_SERVICE_URL = '/games-api';
        let url = `${GAME_SERVICE_URL}/games?_t=${Date.now()}`;
        if (seasonId) {
            url += `&seasonId=${seasonId}`;
        }
        return request(url, {
            headers: {
                'Cache-Control': 'no-cache',
                'Pragma': 'no-cache'
            }
        });
    },

    async getGame(gameId) {
        const GAME_SERVICE_URL = '/games-api';
        return request(`${GAME_SERVICE_URL}/games/${gameId}`);
    },

    async updateGame(gameId, data) {
        const GAME_SERVICE_URL = '/games-api';
        return request(`${GAME_SERVICE_URL}/games/${gameId}`, {
            method: 'PATCH',
            body: JSON.stringify(data)
        });
    },

    async updateGameScore(gameId, homeScore, awayScore, period) {
        return request(`/games/${gameId}/score`, {
            method: 'PATCH',
            body: JSON.stringify({ homeScore, awayScore, period })
        });
    },

    async startGame(gameId) {
        return request(`/games/${gameId}/start`, {
            method: 'POST'
        });
    },

    async saveGameEvent(gameId, event) {
        return request(`/games/${gameId}/events`, {
            method: 'POST',
            body: JSON.stringify(event)
        });
    },

    async getGameEvents(gameId) {
        return request(`/games/${gameId}/events`);
    },

    async deleteGameEvent(gameId, eventId) {
        return request(`/games/${gameId}/events/${eventId}`, {
            method: 'DELETE'
        });
    },

    async updateGameEvent(gameId, eventId, event) {
        return request(`/games/${gameId}/events/${eventId}`, {
            method: 'PATCH',
            body: JSON.stringify(event)
        });
    },

    async finalizeGame(gameId, homeScore, awayScore, endedInOT = false, forfeitTeamId = null) {
        return request(`/games/${gameId}/finalize`, {
            method: 'POST',
            body: JSON.stringify({ homeScore, awayScore, endedInOT, forfeitTeamId })
        });
    },

    async unfinalizeGame(gameId) {
        return request(`/games/${gameId}/unfinalize`, {
            method: 'POST'
        });
    },

    // ============================================
    // PENALTY VALIDATION API
    //Connect to Game Service penalty validation endpoint
    // ============================================
    async validatePenalty(playerId, gameId, teamId, description, penaltyMinutes) {
        try {
            return await request(`/games/${gameId}/penalties/validate`, {
                method: 'POST',
                body: JSON.stringify({ playerId, teamId, description, penaltyMinutes })
            });
        } catch {
            console.warn('Penalty validation endpoint failed, falling back to default');
            return {
                shouldEject: false,
                shouldSuspendNextGame: false,
                penaltyCount: 1,
                warningMessage: null,
                warningType: 'NORMAL'
            };
        }
    },

    // ============================================
    // PLAYERS API
    // TODO: Add when backend is ready
    // ============================================
    async getPlayersByGame() {
        // TODO: Implement real API call to get players for a specific game
        // const response = await fetch(`${API_BASE_URL}/games/${gameId}/players`);
        // if (!response.ok) throw new Error('Failed to fetch players');
        // return response.json();

        console.warn('getPlayersByGame not yet implemented');
        return Promise.resolve([]);
    },

    async getPlayersByTeam() {
        // TODO: Implement real API call to get players for a specific team
        // const response = await fetch(`${API_BASE_URL}/teams/${teamId}/players`);
        // if (!response.ok) throw new Error('Failed to fetch players');
        // return response.json();

        console.warn('getPlayersByTeam not yet implemented');
        return Promise.resolve([]);
    },

    // ============================================
    // TEAM CRUD OPERATIONS
    // ============================================
    async createTeam(data) {
        const response = await fetch(`${API_BASE_URL}/teams`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...getAuthHeaders()
            },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(errorText || 'Failed to create team');
        }
        return response.json();
    },

    async deleteTeam(id) {
        const response = await fetch(`${API_BASE_URL}/teams/${id}`, {
            method: 'DELETE',
            headers: getAuthHeaders()
        });
        if (!response.ok) throw new Error('Failed to delete team');
        return response.ok;
    },

    // ============================================
    // PLAYER CRUD OPERATIONS
    // ============================================
    async createPlayer(data) {
        return request('/players', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async updatePlayer(id, data) {
        return request(`/players/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(data)
        });
    },

    async deletePlayer(id) {
        return request(`/players/${id}`, { method: 'DELETE' });
    },

    // ============================================
    // SEASON CRUD OPERATIONS
    // ============================================
    /**
     * @param type LEAGUE (server default), TOURNAMENT, or ALL. Omit it for league seasons —
     *   tournament seasons are hidden by default so they cannot retarget the league site.
     */
    async getSeasons(type) {
        return request(type ? `/seasons?type=${encodeURIComponent(type)}` : '/seasons');
    },

    async createSeason(data) {
        return request('/seasons', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async updateSeason(id, data) {
        return request(`/seasons/${id}`, {
            method: 'PATCH',
            body: JSON.stringify(data)
        });
    },

    async deleteSeason(id) {
        return request(`/seasons/${id}`, { method: 'DELETE' });
    },

    // User Management
    async getUsers(params = {}) {
        const queryString = new URLSearchParams(requestSeasonId ? { seasonId:requestSeasonId, ...params } : params).toString();
        return request(`/users${queryString ? `?${queryString}` : ''}`);
    },

    async getUserById(id) {
        return request(requestSeasonId ? `/users/${id}?seasonId=${requestSeasonId}` : `/users/${id}`);
    },

    async createUser(userData) {
        return request('/users', {
            method: 'POST',
            body: JSON.stringify(userData)
        });
    },

    async updateUser(id, userData) {
        return request(`/users/${id}`, {
            method: 'PUT',
            body: JSON.stringify(userData)
        });
    },

    async deleteUser(id) {
        return request(`/users/${id}`, { method: 'DELETE' });
    },

    async reactivateUser(id) {
        return request(`/users/${id}/reactivate`, { method: 'POST' });
    },

    // User Role Management
    async getUserRoles(userId) {
        return request(`/users/${userId}/roles`);
    },

    async updateUserRoles(userId, roles) {
        return request(`/users/${userId}/roles`, {
            method: 'PUT',
            body: JSON.stringify({ roles })
        });
    },

    // Role Management
    async getRoles() {
        return request('/roles');
    },

    async createRole(roleData) {
        return request('/roles', {
            method: 'POST',
            body: JSON.stringify(roleData)
        });
    },

    async updateRole(id, roleData) {
        return request(`/roles/${id}`, {
            method: 'PUT',
            body: JSON.stringify(roleData)
        });
    },

    async deleteRole(id) {
        return request(`/roles/${id}`, { method: 'DELETE' });
    },

    // ============================================
    // GOALIE SHIFTS API
    // ============================================
    async getAllGoalieUnavailability() {
        return request('/shifts/goalie/all-unavailability');
    },

    async getMyShifts() {
        return request('/shifts/my-shifts');
    },

    async goalieSignup(data) {
        return request('/staff/goalie/signup', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async removeGoalieUnavailability(date) {
        return request(`/shifts/goalie/unavailable/${date}`, { method: 'DELETE' });
    },

    // Admin-only: override any goalie's availability for a specific date
    async adminMarkGoalieUnavailable(userId, date) {
        return request(`/shifts/goalie/admin/override/${userId}/${date}`, { method: 'POST' });
    },

    async adminRemoveGoalieUnavailability(userId, date) {
        return request(`/shifts/goalie/admin/override/${userId}/${date}`, { method: 'DELETE' });
    },

    // ============================================
    // COORDINATOR API
    // ============================================
    async getCoordinatorAssignments(seasonId, role, week) {
        const params = new URLSearchParams({ seasonId, role, ...(week != null && { week }) }).toString();
        return request(`/coordinator/assignments?${params}`);
    },

    async getCoordinatorAvailability(role) {
        return request(`/coordinator/availability?seasonId=${requestSeasonId}&role=${role}`);
    },

    // This coordinator's own notification settings: one card per role they hold, plus which roles
    // nobody holds (an admin with no coordinator role gets an empty roles list, which is a real state).
    async getNotificationSettings() {
        return request(`/coordinator/notification-settings?seasonId=${requestSeasonId}`);
    },

    // Saves one role at a time; returns the whole settings payload so the panel restates truth.
    async saveNotificationSettings(prefs) {
        return request(`/coordinator/notification-settings?seasonId=${requestSeasonId}`, {
            method: 'POST',
            body: JSON.stringify(prefs),
        });
    },

    // Every shift the current user holds, at any stage and for every role — including goalies, who
    // have no open-slot rows and so were previously invisible to their own dashboard once confirmed.
    async getMyAssignments() {
        return request('/shifts/my-assignments');
    },

    // Give up a shift you confirmed. Unpublishes the slot and emails the coordinator, not you.
    async dropMyShift(id) {
        return request(`/shifts/${id}`, { method: 'DELETE' });
    },

    // Which team each staff member plays for this season, for the playing-conflict flag. Every user
    // comes back, unresolved ones with resolved:false — absent and unresolved must stay distinct.
    async getStaffTeams(seasonId, role) {
        return request(`/coordinator/staff-teams?seasonId=${seasonId}&role=${role}`);
    },

    // v3 goalie pool: each goalie's positive availability for a week
    // Every night this season a goalie is out: [{ userId, date }], like getCoordinatorAvailability gives for the others.
    async getGoalieNightsOut(seasonId) {
        return request(`/coordinator/goalie-nights-out?seasonId=${seasonId}`);
    },

    async getCoordinatorGoalieAvailability(seasonId, week) {
        return request(`/coordinator/goalie-availability?seasonId=${seasonId}&week=${week}`);
    },

    async proposeShift(data) {
        return request('/coordinator/propose', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async withdrawShift(id, role) {
        return request(`/coordinator/assignments/${id}?role=${role}`, { method: 'DELETE' });
    },

    // Weekly goalie auto-proposer: fill open goalie slots as AUTO_PROPOSED (no email sent yet).
    async autoProposeGoalies(seasonId, week) {
        return request(`/coordinator/goalie/auto-propose?seasonId=${seasonId}&week=${week}`, { method: 'POST' });
    },

    // Season goalie roster split full-time vs substitute (picker's "Add a Substitute").
    async getSeasonGoalieRoster(seasonId) {
        return request(`/coordinator/goalie/season-roster?seasonId=${seasonId}`);
    },

    // Send Email A (confirm-your-time) for the week's auto-proposed goalie slots.
    async sendGoalieConfirmations(seasonId, week) {
        return request(`/coordinator/goalie/send-confirmations?seasonId=${seasonId}&week=${week}`, { method: 'POST' });
    },

    // Swap the two goalie slots in a matchup — moves each goalie (and their confirmation) to the
    // other team's slot without re-confirming or sending an email.
    async swapGoalieSlots(gameId) {
        return request(`/coordinator/goalie/swap?gameId=${gameId}`, { method: 'POST' });
    },

    // Dev-only testing aid: force a slot to CONFIRMED/DECLINED, simulating the goalie's email response.
    async simulateShiftResponse(id, action, role) {
        return request(`/coordinator/assignments/${id}/simulate?action=${action}&role=${role}`, { method: 'POST' });
    },

    // Designate which playoff-week slot hosts a bracket game; a null round makes it a consolation
    // game. Taking a position another slot already holds swaps the two (enforced server-side).
    async designateBracketSlot(gameId, round, position) {
        return request(`/games/${gameId}/bracket-slot`, {
            method: 'PATCH',
            body: JSON.stringify({ round, position })
        });
    },

    // Coordinator confirms an official's self-signup (SIGNED_UP -> CONFIRMED)
    async confirmSignup(id, role) {
        return request(`/coordinator/assignments/${id}/confirm?role=${role}`, { method: 'POST' });
    },

    // Fresh confirm link for a proposal still awaiting a reply (usually an expired one). Any earlier
    // link stops working. Rejects if the email wasn't accepted — in which case nothing changed.
    async resendShiftConfirmation(id, role) {
        return request(`/coordinator/assignments/${id}/resend?role=${role}`, { method: 'POST' });
    },

    // Take one matchup's published slots back off the game. They stay confirmed; nobody is emailed.
    async unpublishMatchup(gameId, role) {
        return request(`/coordinator/unpublish?gameId=${gameId}&role=${role}`, { method: 'POST' });
    },

    // Scope narrows season -> week -> single game. dryRun returns the same plan (who gets emailed,
    // who's already live, what's blocked) without writing or sending anything.
    async publishShiftWeek(seasonId, role, week, gameId, dryRun) {
        const params = new URLSearchParams({
            seasonId,
            role,
            ...(week != null && { week }),
            ...(gameId != null && { gameId }),
            ...(dryRun && { dryRun: 'true' }),
        }).toString();
        return request(`/coordinator/publish?${params}`, { method: 'POST' });
    },

    // Admin-only: assign a slot directly, bypassing propose/confirm/publish
    async adminAssignShift(data) {
        return request('/coordinator/admin-assign', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    // ============================================
    // OPEN SLOTS (ref/scorekeeper self sign-up)
    // ============================================
    async getOpenSlots(role, seasonId, week) {
        const params = new URLSearchParams({ role, seasonId, ...(week != null && { week }) }).toString();
        return request(`/open-slots?${params}`);
    },

    async signupForSlot(slotId) {
        return request(`/slots/${slotId}/signup`, { method: 'POST' });
    },

    async dropSlotSignup(slotId) {
        return request(`/slots/${slotId}/signup`, { method: 'DELETE' });
    },

    // ============================================
    // GOALIE WEEKLY AVAILABILITY (v3, positive)
    // ============================================
    async getGoalieAvailability(seasonId) {
        return request(`/goalie/availability?seasonId=${seasonId}`);
    },

    // Sets every game night of the week at once.
    async setGoalieAvailability(seasonId, week, status) {
        return request('/goalie/availability', {
            method: 'PUT',
            body: JSON.stringify({ seasonId, week, status })
        });
    },

    // Sets one game night (date = 'YYYY-MM-DD', league-local), for weeks with games on several nights.
    async setGoalieNightAvailability(seasonId, date, status) {
        return request('/goalie/availability', {
            method: 'PUT',
            body: JSON.stringify({ seasonId, date, status })
        });
    },

    // ============================================
    // GOALIE STATS (season GAA/W-L/last-5, derived from completed games)
    // ============================================
    async getGoaliePerformance(seasonId) {
        return request(`/goalies/performance?seasonId=${seasonId}`);
    },

    // Career W-L-T / GAA across every league season (regular season + playoffs, no
    // tournament games). Keyed by user id — the same key games.goalie1Id/goalie2Id use.
    async getGoalieCareer(userId, seasonId) {
        return request(`/goalies/${userId}/career?seasonId=${seasonId}`);
    },

    async getMyGoalieCareer() {
        return request('/goalies/me/career');
    },

    async updateGoalieRating(playerId, skillRating) {
        // skillRating: integer 1-10 for skaters, 0-10 for goalies, or null to clear
        return request(`/gm/players/${playerId}/skill`, {
            method: 'PATCH',
            body: JSON.stringify({ skillRating })
        });
    },

    // ============================================
    // SHIFT CONFIRMATIONS (in-app + public token)
    // ============================================
    async getPendingShifts() {
        return request('/shifts/pending');
    },

    async respondToShift(id, action, reason) {
        return request(`/shifts/${id}/respond`, {
            method: 'POST',
            body: JSON.stringify({ action, reason })
        });
    },

    async getShiftByToken(id, token) {
        return request(`/auth/shift-confirm?id=${id}&token=${encodeURIComponent(token)}`);
    },

    async respondToShiftByToken(id, token, action, reason) {
        return request('/auth/shift-confirm', {
            method: 'POST',
            body: JSON.stringify({ id, token, action, reason })
        });
    },

    // Staff availability self-service (referees)
    async getMyStaffAvailability(role) {
        return request(`/staff/availability?role=${role}`);
    },

    async markStaffUnavailable(role, dates) {
        return request(`/staff/availability?role=${role}`, {
            method: 'POST',
            body: JSON.stringify({ dates })
        });
    },

    async removeStaffUnavailable(role, date) {
        return request(`/staff/availability?role=${role}&date=${date}`, { method: 'DELETE' });
    },

    // ============================================
    // PLAYER STATS API
    // ============================================
    async getPlayerStats(seasonId, teamId = null) {
        const queryString = new URLSearchParams({ seasonId, ...(teamId && { teamId }) }).toString();
        return request(`/stats/players?${queryString}`);
    },

    async getPlayerStatsBulk(seasonId) {
        return request(`/stats/players?seasonId=${seasonId}`);
    },

    async generatePreview() {
        return request('/users/generate-preview');
    },

    async generateUsers() {
        return request('/users/generate', { method: 'POST' });
    },

    // One record per person: who may be here twice, and the answers.
    async getPossiblySamePeople() {
        return request('/people/possibly-same');
    },

    async joinPeople(keep, join) {
        return request('/people/join', { method: 'POST', body: JSON.stringify({ keep, join }) });
    },

    async peopleNotSame(one, other) {
        return request('/people/not-same', { method: 'POST', body: JSON.stringify({ one, other }) });
    },

    async personAlsoUses(personId, email) {
        return request(`/people/${personId}/emails`, { method: 'POST', body: JSON.stringify({ email }) });
    },

    // The season's goalies: [{ userId, name, email, rating, signedUp, fullTime, skater, team }]
    async getGoalieRoster(seasonId) {
        return request(`/users/goalie-roster?seasonId=${seasonId}`);
    },

    async changeGoalie(seasonId, userId, fullTime) {
        return request(`/users/goalie-roster/${userId}?seasonId=${seasonId}&fullTime=${fullTime}`, { method: 'PUT' });
    },

    async syncGoalieRoster() {
        return request(`/users/goalie-roster/sync?seasonId=${requestSeasonId}`, { method: 'POST' });
    },

    async previewGoalieImport(goalies) {
        return request(`/users/import-goalies/preview?seasonId=${requestSeasonId}`, {
            method: 'POST',
            body: JSON.stringify(goalies)
        });
    },

    async importGoalies(goalies) {
        return request(`/users/import-goalies?seasonId=${requestSeasonId}`, {
            method: 'POST',
            body: JSON.stringify(goalies)
        });
    },

    async getPlayerDashboard(seasonId = requestSeasonId) {
        return request(`/user/dashboard?seasonId=${seasonId}`);
    },

    async checkPlayerProfileExists(email) {
        try {
            const data = await request(`/players/exists?email=${encodeURIComponent(email)}`);
            return data.exists === true;
        } catch {
            return false;
        }
    },

    // ============================================
    // ANNOUNCEMENTS API
    // ============================================
    async getAnnouncements(activeOnly = false) {
        return request(`/announcements?activeOnly=${activeOnly}`);
    },

    async createAnnouncement(data) {
        return request('/announcements', {
            method: 'POST',
            body: JSON.stringify(data)
        });
    },

    async updateAnnouncement(id, data) {
        return request(`/announcements/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    async toggleAnnouncementActive(id, active) {
        return request(`/announcements/${id}/toggle?active=${active}`, {
            method: 'PATCH'
        });
    },

    async deleteAnnouncement(id) {
        return request(`/announcements/${id}`, { method: 'DELETE' });
    },

    // ============================================
    // HIGHLIGHTS API (weekly video highlight)
    // ============================================
    // Returns null when nothing is posted — the endpoint answers 204, which the
    // shared request() helper turns into {}.
    async getCurrentHighlight() {
        const data = await request('/highlights/current');
        return data && data.id ? data : null;
    },

    async getHighlights(activeOnly = false) {
        return request(`/highlights?activeOnly=${activeOnly}`);
    },

    // Multipart, so this deliberately bypasses request(): that helper forces
    // Content-Type: application/json, and for FormData the header must be left
    // unset so the browser can add the multipart boundary. Uses XHR rather than
    // fetch() because a 25MB upload needs a progress bar to not look hung.
    uploadHighlight(formData, onProgress) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `${API_BASE_URL}/highlights`);
            const token = getAuthToken();
            if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

            xhr.upload.onprogress = (e) => {
                if (onProgress && e.lengthComputable) {
                    onProgress(Math.round((e.loaded / e.total) * 100));
                }
            };
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        resolve(xhr.responseText ? JSON.parse(xhr.responseText) : {});
                    } catch {
                        resolve({});
                    }
                    return;
                }
                // Mirror request()'s 401 handling so an expired session behaves the
                // same here as everywhere else in the app.
                if (xhr.status === 401) {
                    window.dispatchEvent(new Event('auth-error'));
                    reject(new Error('Your session has expired. Please log in again.'));
                    return;
                }
                let message = xhr.responseText;
                try {
                    const parsed = JSON.parse(xhr.responseText);
                    message = parsed.error || parsed.message || message;
                } catch { /* not JSON — use raw text */ }
                reject(new Error(message || `Upload failed with status ${xhr.status}`));
            };
            xhr.onerror = () => reject(new Error('Upload failed — check your connection and try again.'));
            xhr.send(formData);
        });
    },

    async updateHighlight(id, data) {
        return request(`/highlights/${id}`, {
            method: 'PUT',
            body: JSON.stringify(data)
        });
    },

    async toggleHighlightActive(id, active) {
        return request(`/highlights/${id}/toggle?active=${active}`, {
            method: 'PATCH'
        });
    },

    async deleteHighlight(id) {
        return request(`/highlights/${id}`, { method: 'DELETE' });
    },

    // ============================================
    // LEAGUE RULES API
    // ============================================
    // Public: { sections:[{id,group,title,content,order}], publishedAt, publishedBy }
    async getRules(league = "C") {
        return request(`/rules?league=${encodeURIComponent(league)}`);
    },

    // Admin editing view (same shape as getRules)
    async getAdminRules(league = "C") {
        return request(`/admin/rules?league=${encodeURIComponent(league)}`);
    },

    // Admin: replace the full ordered section list
    async saveRules(sections, league = "C") {
        return request(`/admin/rules?league=${encodeURIComponent(league)}`, {
            method: 'PUT',
            body: JSON.stringify({ sections })
        });
    },

    // Admin: stamp published_at / published_by
    async publishRules(league = "C") {
        return request(`/admin/rules/publish?league=${encodeURIComponent(league)}`, { method: 'POST' });
    },

    // ============================================
    // CHICKEN LICKS ORDERING API
    // ============================================
    async getChickenLicksOrders(seasonId) {
        return request(`/chicken-licks/orders?seasonId=${seasonId}`);
    },
    async startChickenLicksPersonalOrder(seasonId) {
        return request(`/chicken-licks/orders/personal?seasonId=${seasonId}`, { method: 'POST' });
    },
    async startChickenLicksTeamOrder(seasonId) {
        return request(`/chicken-licks/orders/team?seasonId=${seasonId}`, { method: 'POST' });
    },
    // orderKey: 'personal' | 'team'. item: { itemKey, flavor, sauces, hotMode, hotMultiplier, celery, bacon, qty }
    async addChickenLicksItem(orderKey, seasonId, item) {
        return request(`/chicken-licks/orders/${orderKey}/items?seasonId=${seasonId}`, {
            method: 'POST',
            body: JSON.stringify(item)
        });
    },
    async updateChickenLicksItemQty(itemId, qty) {
        return request(`/chicken-licks/items/${itemId}`, {
            method: 'PUT',
            body: JSON.stringify({ qty })
        });
    },
    async removeChickenLicksItem(itemId) {
        return request(`/chicken-licks/items/${itemId}`, { method: 'DELETE' });
    },
    async moveChickenLicksToTeam(seasonId) {
        return request(`/chicken-licks/orders/personal/move-to-team?seasonId=${seasonId}`, { method: 'POST' });
    },
    async closeChickenLicksTeamOrder(seasonId) {
        return request(`/chicken-licks/orders/team/close?seasonId=${seasonId}`, { method: 'POST' });
    },
    async placeChickenLicksPersonalOrder() {
        return request('/chicken-licks/orders/personal/place', { method: 'POST' });
    },
    // orderKey: 'personal' | 'team'
    async cancelChickenLicksOrder(orderKey, seasonId) {
        return request(`/chicken-licks/orders/${orderKey}/cancel?seasonId=${seasonId}`, { method: 'POST' });
    },
    async getChickenLicksHistory(seasonId) {
        return request(`/chicken-licks/history?seasonId=${seasonId}`);
    },
    async reorderChickenLicks(orderId, seasonId) {
        return request(`/chicken-licks/history/${orderId}/reorder?seasonId=${seasonId}`, { method: 'POST' });
    },
    async getChickenLicksMyTotal(seasonId) {
        return request(`/chicken-licks/my-total?seasonId=${seasonId}`);
    },
    // Public — no auth required
    async getChickenLicksStandings(seasonId) {
        return request(`/chicken-licks/standings?seasonId=${seasonId}`);
    },

    // ── Player profile card ──
    // The card is public, but MUST go through the gateway (not /stats-api): the auth header
    // request() attaches is how the server decides isSelf, and the gateway is what joins the
    // season row to the person-level profile and season history.
    async getPlayerCard(playerId) {
        return request(`/players/${playerId}/card`);
    },
    async getMyPlayerProfile() {
        return request('/user/player-profile');
    },
    async updateMyPlayerProfile(data) {
        return request('/user/player-profile', { method: 'PUT', body: JSON.stringify(data) });
    },
    // Multipart — same XHR shape as uploadHighlight, for the same reason (request() forces a
    // JSON Content-Type and would break the multipart boundary).
    uploadMyPlayerPhoto(blob, onProgress) {
        return uploadPlayerPhotoTo(`${API_BASE_URL}/user/player-profile/photo`, blob, onProgress);
    },
    // ADMIN: edit any player's profile (same shape as the self-service calls, resolved from the row)
    async adminGetPlayerProfile(playerId) {
        return request(`/players/${playerId}/profile`);
    },
    async adminUpdatePlayerProfile(playerId, data) {
        return request(`/players/${playerId}/profile`, { method: 'PUT', body: JSON.stringify(data) });
    },
    adminUploadPlayerPhoto(playerId, blob, onProgress) {
        return uploadPlayerPhotoTo(`${API_BASE_URL}/players/${playerId}/photo`, blob, onProgress);
    },
    async deleteMyPlayerPhoto() {
        return request('/user/player-profile/photo', { method: 'DELETE' });
    },
    // ADMIN audit: { "<email lowercased>": "<photoUrl>" } for everyone with a photo
    async getPlayerPhotoIndex() {
        return request('/players/photos');
    },
    // ADMIN moderation
    async adminDeletePlayerPhoto(playerId) {
        return request(`/players/${playerId}/photo`, { method: 'DELETE' });
    },

    // ============================================
    // STAFF PAY (admin) — referee / scorekeeper season pay
    // ============================================
    async getStaffPayRates(seasonId) {
        return request(`/admin/staff-pay/rates${seasonId ? `?seasonId=${seasonId}` : ''}`);
    },
    async saveStaffPayRate({ userId, role, rateCents }) {
        return request(`/admin/staff-pay/rates?seasonId=${requestSeasonId}`, {
            method: 'PUT',
            body: JSON.stringify({ userId, role, rateCents })
        });
    },
    async getStaffPaySummary(seasonId) {
        return request(`/admin/staff-pay/${seasonId}`);
    },
    async finalizeStaffPay(seasonId) {
        return request(`/admin/staff-pay/${seasonId}/finalize`, { method: 'POST' });
    },
    async sendStaffPayConfirmations(seasonId) {
        return request(`/admin/staff-pay/${seasonId}/send-confirmations`, { method: 'POST' });
    },
    async resendStaffPayLine(lineId) {
        return request(`/admin/staff-pay/lines/${lineId}/resend`, { method: 'POST' });
    },
    async adminConfirmStaffPayLine(lineId) {
        return request(`/admin/staff-pay/lines/${lineId}/admin-confirm`, { method: 'POST' });
    },
    async sendStaffPayReport(seasonId, toEmail, saveAsDefault) {
        return request(`/admin/staff-pay/${seasonId}/send-report`, {
            method: 'POST',
            body: JSON.stringify({ toEmail, saveAsDefault })
        });
    },
    async getFinanceReportEmail() {
        return request('/admin/staff-pay/settings/finance-email');
    },
    async setFinanceReportEmail(value) {
        return request('/admin/staff-pay/settings/finance-email', {
            method: 'PUT',
            body: JSON.stringify({ value })
        });
    },
    // Public-site holiday themes: { mode: 'auto'|'off', overrides: { [key]: {...} } }.
    // The calendar itself lives in utils/holidayTheme.js.
    // Plain fetch with no token: it's a public endpoint loaded on every public page, and a stale
    // token must not turn a cosmetic lookup into a "session expired" logout.
    async getHolidayThemeConfig() {
        const response = await fetch(`${API_BASE_URL}/holiday-theme`);
        if (!response.ok) throw new Error(`Holiday theme lookup failed (${response.status})`);
        return response.json();
    },
    async saveHolidayThemeConfig(config) {
        return request('/holiday-theme', {
            method: 'PUT',
            body: JSON.stringify(config)
        });
    },
    // ---- Game attendance and suspensions ----
    // Every answer sends back the night the page was showing. A 409 carries what stands instead.
    async getMyAttendance() {
        return request('/attendance/mine');
    },
    async saveMyAttendance(gameId, answer) {
        return request(`/attendance/games/${gameId}/me`, { method: 'PUT', body: JSON.stringify(answer) });
    },
    async getTeamAttendance(teamId) {
        return request(`/attendance/teams/${teamId}/games`);
    },
    async getGameDay(gameId, teamId) {
        return request(`/attendance/games/${gameId}/teams/${teamId}`);
    },
    async savePlayerAttendance(gameId, teamId, playerId, answer) {
        return request(`/attendance/games/${gameId}/teams/${teamId}/players/${playerId}`, { method: 'PUT', body: JSON.stringify(answer) });
    },
    async getAttendanceLeagues() {
        return request('/attendance/leagues');
    },
    async setLeagueAttendance(code, on) {
        return request(`/attendance/leagues/${code}`, { method: 'PUT', body: JSON.stringify({ on }) });
    },
    async setLeagueAttendanceEmails(code, on) {
        return request(`/attendance/leagues/${code}/emails`, { method: 'PUT', body: JSON.stringify({ on }) });
    },
    // From the link in a reminder, without signing in. `link` is the game, the player and the link's own code.
    async getLinkedAttendance(link) {
        return request(`/auth/attendance?${new URLSearchParams(link)}`);
    },
    async saveLinkedAttendance(link, answer) {
        return request('/auth/attendance', { method: 'POST', body: JSON.stringify({ ...link, ...answer }) });
    },
    // From "Stop these reminders" in one of them. `link` is the player and the link's own code.
    async getReminders(link) {
        return request(`/auth/attendance/reminders?${new URLSearchParams(link)}`);
    },
    async setReminders(link, on) {
        return request('/auth/attendance/reminders', { method: 'PUT', body: JSON.stringify({ ...link, on }) });
    },
    async getSuspensions(league) {
        return request(`/suspensions?league=${league}`);
    },
    // games counts from the game after the one where it happened. Null goes back to the rules.
    async decideSuspension({ gameId, playerId }, games) {
        return request(`/suspensions/games/${gameId}/players/${playerId}`, { method: 'PUT', body: JSON.stringify({ games }) });
    },
    // The workbook is binary, so this can't go through request(), which JSON-parses every
    // response. Resolves to { blob, filename } for the caller to hand to an anchor download.
    async downloadStaffPayReport(seasonId) {
        const response = await fetch(`${API_BASE_URL}/admin/staff-pay/${seasonId}/report.xlsx`, {
            headers: getAuthHeaders()
        });
        if (response.status === 401) {
            window.dispatchEvent(new Event('auth-error'));
            throw new Error('Your session has expired. Please log in again.');
        }
        if (!response.ok) {
            let message = `Download failed with status ${response.status}`;
            try {
                const parsed = await response.json();
                message = parsed.error || parsed.message || message;
            } catch { /* not JSON */ }
            throw new Error(message);
        }
        const disposition = response.headers.get('Content-Disposition') || '';
        const match = disposition.match(/filename="?([^";]+)"?/);
        return { blob: await response.blob(), filename: match ? match[1] : `OBHL_Staff_Pay_${seasonId}.xlsx` };
    },

    // Public, token-based (emailed "confirm your pay total" links)
    async getPayLineByToken(id, token) {
        return request(`/auth/pay-confirm?id=${id}&token=${encodeURIComponent(token)}`);
    },
    async respondToPayLineByToken(id, token, action, note) {
        return request('/auth/pay-confirm', {
            method: 'POST',
            body: JSON.stringify({ id, token, action, note })
        });
    }
};

// Export all functions individually
export const {
    login,
    logout,
    getPlayers,
    getTeams,
    getStandings,
    getTeam,
    updateTeam,
    createTeam,
    deleteTeam,
    getGames,
    getGame,
    updateGame,
    getSeasons,
    getCurrentSeason,
    createSeason,
    updateSeason,
    deleteSeason,
    getPlayerStats,
    getPlayerStatsBulk,
    scorekeeperSignup,
    getUserRoles,
    updateUserRoles,
    getUsers,
    createUser,
    updateUser,
    deleteUser,
    generatePreview,
    generateUsers,
    getPossiblySamePeople,
    joinPeople,
    peopleNotSame,
    personAlsoUses,
    getGoalieRoster,
    changeGoalie,
    syncGoalieRoster,
    previewGoalieImport,
    importGoalies,
    getAllGoalieUnavailability,
    getCoordinatorAssignments,
    getCoordinatorAvailability,
    getGoalieNightsOut,
    getCoordinatorGoalieAvailability,
    proposeShift,
    withdrawShift,
    autoProposeGoalies,
    getSeasonGoalieRoster,
    sendGoalieConfirmations,
    swapGoalieSlots,
    simulateShiftResponse,
    designateBracketSlot,
    confirmSignup,
    resendShiftConfirmation,
    publishShiftWeek,
    unpublishMatchup,
    getOpenSlots,
    signupForSlot,
    dropSlotSignup,
    getGoalieAvailability,
    setGoalieAvailability,
    setGoalieNightAvailability,
    getGoaliePerformance,
    updateGoalieRating,
    getPendingShifts,
    respondToShift,
    getShiftByToken,
    respondToShiftByToken,
    getPayLineByToken,
    respondToPayLineByToken,
    getMyStaffAvailability,
    markStaffUnavailable,
    removeStaffUnavailable,
    getMyAssignments,
    getMyShifts,
    goalieSignup,
    signup,
    getSecurityQuestion,
    resetPassword,
    forgotPassword,
    resetPasswordWithToken,
    changePassword,
    getProfile,
    updateProfile,
    getGameEvents,
    getPlayerDashboard,
    getUserPublicName,
    checkPlayerProfileExists,
    updatePlayer,
    createPlayer,
    deletePlayer,
    updateGameScore,
    saveGameEvent,
    finalizeGame,
    unfinalizeGame,
    validatePenalty,
    getUserById,
    getRoles,
    createRole,
    updateRole,
    deleteRole,
    removeGoalieUnavailability,
    getAnnouncements,
    createAnnouncement,
    updateAnnouncement,
    toggleAnnouncementActive,
    deleteAnnouncement,
    getCurrentHighlight,
    getHighlights,
    uploadHighlight,
    updateHighlight,
    toggleHighlightActive,
    deleteHighlight,
    getRules,
    getAdminRules,
    saveRules,
    publishRules,
    getChickenLicksOrders,
    startChickenLicksPersonalOrder,
    startChickenLicksTeamOrder,
    addChickenLicksItem,
    updateChickenLicksItemQty,
    removeChickenLicksItem,
    moveChickenLicksToTeam,
    closeChickenLicksTeamOrder,
    placeChickenLicksPersonalOrder,
    cancelChickenLicksOrder,
    getChickenLicksHistory,
    reorderChickenLicks,
    getChickenLicksMyTotal,
    getChickenLicksStandings,
    getPlayerCard,
    getMyPlayerProfile,
    updateMyPlayerProfile,
    uploadMyPlayerPhoto,
    deleteMyPlayerPhoto,
    getPlayerPhotoIndex,
    adminGetPlayerProfile,
    adminUpdatePlayerProfile,
    adminUploadPlayerPhoto,
    adminDeletePlayerPhoto
} = api;

export default api;
