/**
 * Turns what recorder.cjs filmed into an MP4 (H.264 with AAC sound, plays on phones and computers), plus what the How To
 * page needs next to it: a cover picture (.jpg) and the length and the second each step starts at (.json).
 *   node build.cjs <filmed folder> <video.mp4> [--stills 5,20.5]   stills only writes pictures at those seconds
 * For the site, the video goes to frontend/src/assets/how-to/<topic id>.mp4.
 * The computer's own Chrome does the encoding, so nothing has to be installed.
 */
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require(path.join(process.env.APPDATA, 'npm/node_modules/playwright'));
const { mp4 } = require('./mp4.cjs');

const [dir, target, flag, list] = process.argv.slice(2);
const PARTS = 4;
const RATE = Number(process.env.HOWTO_BITRATE) || 6e5; // the text reads as well as at 3e6, at about half the size; only a zoom looks a little rougher
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.wav': 'audio/wav' };

(async () => {
    const film = JSON.parse(fs.readFileSync(path.join(dir, 'film.json'), 'utf8'));
    const logo = path.join(__dirname, 'obhl-logo.png');
    const posts = {};
    const server = http.createServer((req, res) => {
        const name = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1));
        if (req.method === 'POST') {
            const got = [];
            req.on('data', c => got.push(c)).on('end', () => { posts[name] = Buffer.concat(got); res.end(); });
            return;
        }
        const file = name === 'logo.png' ? logo : name === '' ? path.join(__dirname, 'stage.html') : name === 'stage.js' ? path.join(__dirname, name) : path.join(dir, path.basename(name));
        if (!fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
        res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
        res.end(fs.readFileSync(file));
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        const open = async () => {
            const page = await browser.newPage();
            page.on('pageerror', e => console.log('stage error:', e.message));
            await page.goto(`http://127.0.0.1:${server.address().port}/`);
            const frames = await page.evaluate(() => window.ready);
            return { page, frames };
        };
        const first = await open();
        const still = async (seconds, file) => {
            await first.page.evaluate(s => window.still(s), seconds);
            fs.writeFileSync(file, posts.still);
        };
        if (flag === '--stills') {
            fs.mkdirSync(target, { recursive: true });
            for (const s of list.split(',')) await still(Number(s), path.join(target, `still-${s.padStart(6, '0')}.png`));
            return;
        }
        const { frames } = first, each = Math.ceil(frames / PARTS / 120) * 120;
        const pages = [first.page, ...(await Promise.all(Array.from({ length: PARTS - 1 }, open))).map(o => o.page)];
        const parts = await Promise.all(pages.map((page, i) => page.evaluate(([n, from, to, rate]) => window.encode(n, from, to, rate), [i, i * each, Math.min(frames, (i + 1) * each), RATE])));
        const heard = await first.page.evaluate(() => window.sound());
        const cut = (sizes, data) => { let at = 0; return sizes.map(n => data.subarray(at, at += n)); };
        const sound = heard && { ...heard, config: Buffer.from(heard.config, 'base64'), samples: cut(heard.sizes, posts.sound) };
        const samples = [];
        parts.forEach((part, i) => {
            let at = 0;
            for (const [size, key] of part.sizes) { samples.push({ data: posts[`part${i}`].subarray(at, at += size), key }); }
            if (part.avcC !== parts[0].avcC) throw new Error('The parts were encoded differently, so they can’t be joined.');
        });
        if (samples.length !== frames) throw new Error(`Made ${samples.length} frames, expected ${frames}`);
        fs.writeFileSync(target, mp4({ samples, fps: 30, width: 1920, height: 1080, avcC: Buffer.from(parts[0].avcC, 'base64'), sound }));
        await first.page.evaluate(() => window.cover(1.6));
        fs.writeFileSync(target.replace(/\.mp4$/, '.jpg'), posts.cover);
        const starts = film.steps.slice(1).map((name, i) => ({ name, at: Number((film.captions.find(c => c.step === i + 1).t + film.open).toFixed(1)) }));
        fs.writeFileSync(target.replace(/\.mp4$/, '.json'), JSON.stringify({ seconds: Math.round(frames / 30), steps: starts }, null, 2) + '\n');
        console.log(`${target}: ${(frames / 30).toFixed(1)} seconds, ${(fs.statSync(target).size / 1e6).toFixed(1)} MB`);
    } finally { await browser.close(); server.close(); }
})().catch(e => { console.error(e); process.exit(1); });
