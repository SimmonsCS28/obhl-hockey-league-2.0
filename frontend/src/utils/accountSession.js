// The account shell is tab-local but its login is shared across tabs. Snapshot the
// bearer once and stop this view permanently if the login changes. Reading sub here
// only detects a mixed browser snapshot. The gateway verifies identity and ownership.
export function openAccountSession(memberId, resource, onChange) {
    if (!['payments', 'merch'].includes(resource)) throw new Error('Unknown account resource.');
    const controller = new AbortController();
    const token = localStorage.getItem('token');
    const expected = String(memberId);

    function matches() {
        try {
            const stored = JSON.parse(localStorage.getItem('user'));
            if (!token || String(stored?.id) !== expected || localStorage.getItem('token') !== token) return false;
            const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            return JSON.parse(atob(payload)).sub === expected;
        } catch {
            return false;
        }
    }

    function invalidate() {
        if (controller.signal.aborted) return;
        controller.abort();
        onChange();
    }

    function current() {
        if (controller.signal.aborted) return false;
        if (!matches()) invalidate();
        return !controller.signal.aborted;
    }

    function changed(event) {
        if (event.storageArea !== localStorage) return;
        if (event.key === null || event.key === 'token') invalidate();
        else if (event.key === 'user') current();
    }

    function restore(event) {
        if (event.persisted) {
            // pagehide retired this view and its pending requests. Rehydrate the
            // current login and fetch its history when browser Back restores it.
            invalidate();
            if (matches()) window.location.reload();
        } else {
            current();
        }
    }

    // Do not let a late 401 from this account dispatch the shared logout event
    // and erase the next account's login. Always send the original bearer.
    async function request(path = '', options = {}) {
        if (!current()) throw new Error('Account session changed.');
        const response = await fetch('/api/v1/' + resource + path, {
            ...options,
            cache: 'no-store',
            redirect: 'error',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json', ...options.headers, Authorization: 'Bearer ' + token },
        });
        if (response.status === 401) invalidate();
        if (!current()) throw new Error('Account session changed.');
        const data = await response.json();
        if (!current()) throw new Error('Account session changed.');
        if (!response.ok) throw new Error(data.error || 'Account request failed. Reload and check your history.');
        return data;
    }

    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', restore);
    window.addEventListener('pagehide', invalidate);
    return {
        current,
        request,
        close() {
            controller.abort();
            window.removeEventListener('storage', changed);
            window.removeEventListener('pageshow', restore);
            window.removeEventListener('pagehide', invalidate);
        },
    };
}
