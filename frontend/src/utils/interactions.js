const actions = new Set(['choose_league', 'view_schedule', 'view_standings'])

// Only the three explicit Home controls call this. Never inspect a URL, DOM text,
// storage, account state, or the event target. Navigation must work offline.
export async function countInteraction(action, enabled = import.meta.env?.VITE_OBHL_INTERACTIONS,
    privacy = navigator, send = fetch) {
    if (enabled !== 'true' || !actions.has(action) || privacy.doNotTrack === '1' || privacy.globalPrivacyControl) return
    try {
        await send('/api/v1/telemetry/interaction', {
            method: 'POST', body: action, credentials: 'omit', referrerPolicy: 'no-referrer',
            mode: 'same-origin', redirect: 'error', keepalive: true, cache: 'no-store',
        })
    } catch {
        // Best effort. No retry queue or persistent identifiers.
    }
}
