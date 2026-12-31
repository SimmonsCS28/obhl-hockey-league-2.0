/**
 * Films one how-to video. It drives the real site in a hidden browser, takes a picture every time
 * the page changes, and writes down what happens when (pointer, captions, zoom). build.cjs turns
 * that into a video. Because it is a script, a video is filmed again by running it again.
 */
const fs = require('fs'), path = require('path');
const { chromium } = require(path.join(process.env.APPDATA, 'npm/node_modules/playwright'));

const FPS = 30, PAGE = { width: 1440, height: 711 }, FULL = { x: 0, y: 0, w: 1440, h: 711 };
const readingTime = (text) => Math.max(2.4, 1.1 + text.length / 17);

/** With `narrate`, every caption is read aloud and the steps wait for the voice. `chrome` films in the computer's own Chrome, for pages that play a video. */
async function film({ out, title, steps, session, narrate = false, scale = 2, chrome = false, run }) {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    const { speak } = narrate ? await import('./voice.mjs') : {};
    const voices = [];
    /** Reads a line aloud from this moment on. Times before 0 are the title card. */
    const read = async (text, from) => {
        const { file, seconds } = await speak(text);
        fs.copyFileSync(file, path.join(out, path.basename(file)));
        voices.push({ t: from, seconds, file: path.basename(file) });
        return seconds;
    };
    const open = narrate && title.openSay ? 0.6 + await read(title.openSay, 0.6) + 0.6 : 3.4;
    const browser = await chromium.launch(chrome ? { channel: 'chrome' } : {});
    const context = await browser.newContext({ viewport: PAGE, deviceScaleFactor: scale, locale: 'en-US' });
    await context.addInitScript((s) => {
        localStorage.setItem('obhl-donate-prompt', 'seen');
        if (s) { localStorage.setItem('token', s.token); localStorage.setItem('user', JSON.stringify(s.user || s)); }
    }, session);
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    page.setDefaultNavigationTimeout(40000);   // the first page after starting the site is slow
    const problems = [];
    page.on('pageerror', e => problems.push(e.message));

    const film = { fps: FPS, scale, open, close: 4.2, voices, page: PAGE, title, steps, shots: [], pointer: [], clicks: [], rings: [], zooms: [], captions: [], drags: [] };
    let t = 0, at = { x: 980, y: 420 }, view = FULL, last = null, caption = null;

    const wait = (seconds) => { t += seconds; };
    const snap = async () => {
        const image = await page.screenshot({ type: 'jpeg', quality: 94, animations: 'disabled', caret: 'initial' });
        if (last && image.equals(last)) return;
        last = image;
        const file = `${String(film.shots.length).padStart(4, '0')}.jpg`;
        fs.writeFileSync(path.join(out, file), image);
        film.shots.push({ t, file });
    };
    const settle = async (ms = 250) => { await page.waitForTimeout(ms); await snap(); };
    /** A caption stays up long enough to read, whatever happens under it. */
    const finishCaption = () => {
        if (!caption) return;
        t = Math.max(t, caption.t + caption.need);
        caption.end = t;
        caption = null;
    };
    const say = async (text, { step = film.captions.at(-1)?.step ?? 0, lead = 1.1 } = {}) => {
        finishCaption();
        caption = { t, text, step, need: readingTime(text) };
        if (narrate) caption.need = 0.15 + await read(text, open + t + 0.15) + 0.4;
        film.captions.push(caption);
        t += lead;
    };
    const boxOf = async (target) => {
        const b = await target.boundingBox();
        if (!b) throw new Error('Nothing to point at: ' + target);
        return b;
    };
    const pointTo = async (target, { ring = true, spot = [0.5, 0.5], hover = true } = {}) => {
        const b = await boxOf(target);
        const to = { x: b.x + b.width * spot[0], y: b.y + b.height * spot[1] };
        const far = Math.hypot(to.x - at.x, to.y - at.y), dur = far < 2 ? 0 : Math.min(0.95, 0.38 + far / 1500);
        film.pointer.push({ t, end: t + dur, from: at, to });
        const shown = ring && { t: t + dur * 0.6, end: null, x: b.x, y: b.y, w: b.width, h: b.height };
        if (shown) film.rings.push(shown);
        at = to;
        t += dur;
        if (hover) { await page.mouse.move(to.x, to.y); await settle(60); }
        return shown;
    };
    const show = async (target, seconds = 1.4, options) => {
        const ring = await pointTo(target, options);
        t += seconds;
        if (ring) ring.end = t;
    };
    /** `ready` is how much of the caption has been read before the page changes under it. */
    const click = async (target, { after, ms, act, ready = 0.6, ...options } = {}) => {
        const ring = await pointTo(target, options);
        t += 0.4;
        if (caption) t = Math.max(t, caption.t + caption.need * ready);
        film.clicks.push({ t, ...at });
        if (ring) ring.end = t - 0.06;   // gone before the page changes under it
        if (act) await act(); else await page.mouse.click(at.x, at.y);
        t += 0.14;
        if (after) await after();
        await settle(ms);
        t += 0.45;
    };
    const type = async (text, { every = 0.075 } = {}) => {
        for (const letter of text) { await page.keyboard.type(letter); await settle(12); t += every; }
        t += 0.25;
    };
    /** Scrolls the page smoothly until the target sits at this height on the screen. */
    const scrollTo = async (target, height) => {
        const from = await page.evaluate(() => window.scrollY);
        const want = target ? from + (await boxOf(target)).y - height : 0;
        const to = await page.evaluate(y => Math.max(0, Math.min(y, document.documentElement.scrollHeight - innerHeight)), want);
        const frames = Math.min(26, Math.max(10, Math.round(Math.abs(to - from) / 24)));
        if (Math.abs(to - from) < 2) return;
        for (let i = 1; i <= frames; i++) {
            const k = i / frames, eased = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
            await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), from + (to - from) * eased);
            await snap();
            t += 1 / FPS;
        }
        t += 0.3;
    };
    /** The same, for a list that scrolls inside the page. */
    const scrollInside = async (list, target, gap = 0) => {
        const from = await list.evaluate(e => e.scrollTop);
        const to = Math.max(0, from + (target ? (await boxOf(target)).y - (await boxOf(list)).y - gap : -from));
        const frames = Math.min(34, Math.max(10, Math.round(Math.abs(to - from) / 40)));
        for (let i = 1; i <= frames; i++) {
            const k = i / frames, eased = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
            await list.evaluate((e, y) => { e.scrollTop = y; }, from + (to - from) * eased);
            await snap();
            t += 1 / FPS;
        }
        t += 0.3;
    };
    const zoom = (to = FULL, seconds = 0.9) => { film.zooms.push({ t, end: t + seconds, from: view, to }); view = to; t += seconds; };
    /** A file carried in from the edge of the screen and dropped on the target. */
    const dropFile = async (target, file, name, after) => {
        const b = await boxOf(target), to = { x: b.x + b.width / 2, y: b.y + b.height * 0.42 };
        const from = { x: view.x + view.w - 60, y: view.y + 40 };
        film.pointer.push({ t, end: t + 0.6, from: at, to: from });
        t += 0.75;
        film.pointer.push({ t, end: t + 1.3, from, to });
        film.drags.push({ t: t - 0.15, end: t + 1.55, name });
        film.rings.push({ t: t + 0.5, end: t + 1.6, x: b.x, y: b.y, w: b.width, h: b.height });
        at = to;
        t += 1.55;
        await page.locator('input[type=file]').setInputFiles(file);
        await after();
        await settle();
        t += 0.4;
    };

    /** Something on the page picked up and dropped somewhere else on it, with its name beside the pointer. */
    const drag = async (from, to, name, { after, spot = [0.5, 0.5] } = {}) => {
        await pointTo(from, { hover: false });
        const ring = film.rings.at(-1), b = await boxOf(to), start = at;
        const end = { x: b.x + b.width * spot[0], y: b.y + b.height * spot[1] };
        t += 0.4;
        if (caption) t = Math.max(t, caption.t + caption.need * 0.45);
        ring.end = t;
        film.pointer.push({ t, end: t + 1.2, from: start, to: end });
        film.drags.push({ t: t - 0.1, end: t + 1.35, name, card: true });
        film.rings.push({ t: t + 0.6, end: t + 1.3, x: b.x, y: b.y, w: b.width, h: b.height });
        at = end;
        t += 1.35;
        await from.dragTo(to, { targetPosition: { x: b.width * spot[0], y: b.height * spot[1] } });
        if (after) await after();
        await settle();
        t += 0.5;
    };

    const tools = { page, finish: finishCaption, wait, snap, settle, say, show, click, type, scrollTo, scrollInside, zoom, dropFile, drag, pointTo, FULL };
    let stopped = null;
    try { await run(tools); } catch (e) { stopped = e; await page.screenshot({ path: path.join(out, 'stopped.png') }); }
    finishCaption();
    film.length = t;
    if (narrate && title.closeSay) film.close = 0.5 + await read(title.closeSay, open + t + 0.5) + 1.4;
    fs.writeFileSync(path.join(out, 'film.json'), JSON.stringify(film, null, 1));
    await browser.close();
    if (problems.length) console.log('page errors:', problems);
    if (stopped) throw stopped;
    console.log(`filmed ${t.toFixed(1)} seconds, ${film.shots.length} pictures`);
}

module.exports = { film };
