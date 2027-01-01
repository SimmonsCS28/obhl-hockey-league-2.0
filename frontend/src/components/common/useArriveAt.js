import { useEffect, useState } from 'react';

const TOUCHED = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
const SETTLED_MS = 10000;

/**
 * Opens a page at the part its link names, such as /dashboard#game-day. The browser looks for that
 * part before it has loaded, so this waits for it, and stays with it while the page above it still
 * grows. It stops as soon as they touch the page.
 */
export default function useArriveAt(hash) {
    const [id] = useState(() => hash.slice(1)); // later clicks on the page's own links work by themselves

    useEffect(() => {
        if (!id) return;
        let timer;
        const observer = new ResizeObserver(() => {
            const part = document.getElementById(id);
            if (!part) return;
            part.scrollIntoView({ behavior: 'instant' });
            timer ??= setTimeout(stop, SETTLED_MS);
        });
        const stop = () => {
            observer.disconnect();
            clearTimeout(timer);
            TOUCHED.forEach(type => window.removeEventListener(type, stop));
        };
        TOUCHED.forEach(type => window.addEventListener(type, stop, { passive: true }));
        observer.observe(document.body);
        return stop;
    }, [id]);
}
