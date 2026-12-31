/**
 * Draws a ten-second goal at a made-up rink, so the Highlights how-to has a clip to upload that shows no real player.
 *   node sample-goal.cjs <clip.mp4> [--stills <folder>]
 */
const fs = require('fs'), path = require('path');
const { chromium } = require(path.join(process.env.APPDATA, 'npm/node_modules/playwright'));
const { mp4 } = require('./mp4.cjs');

/** Runs in the page. Feet, on a 200 by 85 rink: x along it, y away from the camera, z up. */
function rink() {
    const W = 1280, H = 720, FPS = 30, LENGTH = 10, GOAL = 4.98, BLUE = '#2f6fd0', ORANGE = '#e8772e';
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = canvas.getContext('2d');
    document.body.append(canvas);
    const ease = k => k * k * (3 - 2 * k);
    /** Where something is at a moment, from [second, ...numbers] stops. */
    const along = (stops, t) => {
        if (t <= stops[0][0]) return stops[0].slice(1);
        for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
            const [a, b] = [stops[i - 1], stops[i]], k = (t - a[0]) / (b[0] - a[0]), p = stops[i - 2] || a, n = stops[i + 1] || b;
            return a.slice(1).map((v, j) => { const w = b[j + 1], m0 = (w - p[j + 1]) / 2, m1 = (n[j + 1] - v) / 2; return (2 * k ** 3 - 3 * k ** 2 + 1) * v + (k ** 3 - 2 * k ** 2 + k) * m0 + (-2 * k ** 3 + 3 * k ** 2) * w + (k ** 3 - k ** 2) * m1; });
        }
        return stops.at(-1).slice(1);
    };
    const SKATERS = [
        { team: BLUE, n: 9, at: [[0, 92, 30], [1.3, 116, 20], [2.5, 136, 30], [3.5, 153, 19], [4.6, 168, 17], [6.4, 176, 34], [10, 172, 52]] },
        { team: BLUE, n: 17, at: [[0, 88, 62], [1.8, 122, 67], [3, 147, 62], [4.1, 164, 54], [4.7, 170, 50], [6, 181, 62], [8, 173, 62], [10, 168, 58]], scorer: true },
        { team: BLUE, n: 22, at: [[0, 76, 46], [3.4, 137, 45], [5.4, 158, 44], [7.6, 171, 57], [10, 166, 63]] },
        { team: BLUE, n: 4, at: [[0, 62, 24], [5, 126, 22], [9, 158, 49], [10, 161, 53]] },
        { team: BLUE, n: 6, at: [[0, 62, 64], [5, 124, 66], [9, 163, 67], [10, 164, 68]] },
        { team: ORANGE, n: 3, at: [[0, 122, 36], [2, 141, 34], [3.4, 156, 26], [4.6, 166, 25], [10, 169, 27]] },
        { team: ORANGE, n: 8, at: [[0, 126, 55], [2.8, 150, 51], [4.2, 168, 42], [5.2, 177, 46], [10, 178, 40]] },
        { team: ORANGE, n: 11, at: [[0, 98, 40], [4, 146, 35], [6, 160, 36], [10, 164, 38]] },
        { team: ORANGE, n: 14, at: [[0, 96, 74], [4.2, 149, 72], [6, 160, 74], [10, 163, 77]] },
        { team: ORANGE, n: 19, at: [[0, 82, 20], [4.2, 138, 13], [6, 152, 12], [10, 156, 12]] },
        { team: ORANGE, n: 30, goalie: true, at: [[0, 185, 42], [3, 184.5, 38.5], [4.1, 185, 41], [4.8, 185.5, 45], [5.4, 186, 45], [10, 186, 43]] }
    ];
    const stick = (s, t) => { const [x, y] = along(s.at, t); return [x + 3.6, y + 0.9, 0.1]; };
    const puckAt = t => {
        const [a, b] = SKATERS, mix = (p, q, k) => p.map((v, i) => v + (q[i] - v) * k), NET = [190.6, 46.4, 3];
        if (t < 3.55) { const p = stick(a, t); return [p[0], p[1] + Math.sin(t * 9) * 0.8, 0.1]; }
        if (t < 4.1) return mix(stick(a, 3.55), stick(b, 4.1), (t - 3.55) / 0.55);
        if (t < 4.68) return stick(b, t);
        if (t < GOAL) return mix(stick(b, 4.68), NET, (t - 4.68) / (GOAL - 4.68));
        return [191.6, 46, Math.max(0.1, 3 - 26 * (t - GOAL) ** 2)];
    };
    let cam;
    const look = t => {
        const x = along([[0, 104], [2, 126], [4, 158], [5, 168], [7, 171], [10, 168]], t)[0], up = along([[0, 46], [5, 40], [7.5, 31], [10, 30]], t)[0], near = along([[0, -52], [5, -44], [7.5, -26], [10, -24]], t)[0];
        const from = [x - 6, near, up], to = [x + 3, 48, 2], d = to.map((v, i) => v - from[i]), l = Math.hypot(...d), f = d.map(v => v / l), r = [f[1], -f[0], 0].map(v => v / Math.hypot(f[0], f[1]));
        cam = { from, f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] };
    };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const see = (x, y, z = 0) => { const d = [x - cam.from[0], y - cam.from[1], z - cam.from[2]], deep = Math.max(2, dot(d, cam.f)), s = 1240 / deep; return [W / 2 + dot(d, cam.r) * s, H / 2 - dot(d, cam.u) * s, s]; };
    const trace = (points, close) => { g.beginPath(); points.forEach((p, i) => { const [x, y] = see(...p); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); if (close) g.closePath(); };
    const EDGE = (() => { const R = 26, out = []; for (const [cx, cy, a] of [[200 - R, R, -90], [200 - R, 85 - R, 0], [R, 85 - R, 90], [R, R, 180]]) for (let i = 0; i <= 14; i++) { const k = (a + i * 90 / 14) * Math.PI / 180; out.push([cx + R * Math.cos(k), cy + R * Math.sin(k)]); } return [...out, out[0]]; })();
    const ring = (x, y, r, from = 0, to = 360) => Array.from({ length: 41 }, (_, i) => { const k = (from + (to - from) * i / 40) * Math.PI / 180; return [x + r * Math.cos(k), y + r * Math.sin(k)]; });
    const line = (points, color, feet, close) => { trace(points, close); const p = points[points.length >> 1]; g.strokeStyle = color; g.lineWidth = Math.max(1, see(p[0], p[1])[2] * feet); g.lineJoin = 'round'; g.stroke(); };
    const wall = (part, low, high, color) => { for (let i = 1; i < EDGE.length; i++) { const [a, b] = [EDGE[i - 1], EDGE[i]]; if (part((a[1] + b[1]) / 2)) { trace([[...a, low], [...b, low], [...b, high], [...a, high]], true); g.fillStyle = color; g.fill(); } } };
    const skater = (s, t) => {
        const [x, y] = along(s.at, t), [bx, by] = along(s.at, Math.max(0, t - 0.12)), [px, py, k] = see(x, y), speed = Math.hypot(x - bx, y - by) / 0.12, lean = Math.max(-0.32, Math.min(0.32, (x - bx) * 0.12)), step = Math.sin(t * 7 + s.n) * Math.min(1, speed / 14), cheer = s.scorer ? ease(Math.max(0, Math.min(1, (t - 5.3) / 0.5))) : s.team === BLUE ? ease(Math.max(0, Math.min(1, (t - 5.7 - s.n % 3 * 0.2) / 0.5))) : 0;
        g.save(); g.translate(px, py); g.scale(k, k);
        g.fillStyle = 'rgba(40,60,85,.22)'; g.beginPath(); g.ellipse(0.5, 0.1, s.goalie ? 2.6 : 1.9, 0.6, 0, 0, 7); g.fill();
        g.lineCap = 'round'; g.lineJoin = 'round';
        const part = (color, width, ...p) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); p.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); g.stroke(); };
        if (s.goalie) {
            const low = ease(Math.max(0, Math.min(1, (t - 4.75) / 0.25)));
            part('#f4f6f9', 1.15, [-0.9 - low, -2.3 + low * 1.3], [-0.9 - low * 1.3, -0.5]); part('#f4f6f9', 1.15, [0.7 + low, -2.3 + low * 1.3], [0.7 + low * 1.3, -0.5]);
            part(s.team, 2.2, [0, -4 + low * 1.2], [0, -2.7 + low * 1.1]); part(s.team, 0.9, [-0.9, -4 + low], [-2, -2.8 + low]); part(s.team, 0.9, [0.9, -4 + low], [2, -3.3 + low]);
            part('#f4f6f9', 1, [-2.1, -2.6 + low], [-2.1, -2.2 + low]); part('#e2c48f', 0.28, [-2.1, -2.4 + low], [-3, -0.2]);
            g.fillStyle = '#f4f6f9'; g.beginPath(); g.arc(-0.1, -5.4 + low * 1.3, 0.72, 0, 7); g.fill();
        } else {
            g.rotate(lean);
            part('#1b2230', 0.75, [-0.25, -2.5], [-0.55 - step * 0.9, -0.25]); part('#1b2230', 0.75, [0.25, -2.5], [0.55 + step * 0.9, -0.25]);
            part('#c9d2dc', 0.18, [-1.1 - step * 0.9, -0.05], [-0.1 - step * 0.9, -0.05]); part('#c9d2dc', 0.18, [0.1 + step * 0.9, -0.05], [1.1 + step * 0.9, -0.05]);
            const hand = [1.7 - cheer * 0.5, -3 - cheer * 3.6], off = [-1.2 - cheer * 0.4, -3.2 - cheer * 3.4];
            part('#e2c48f', 0.2, [hand[0] - 0.6, hand[1] - 0.9], cheer > 0.4 ? [hand[0] + 1.3, hand[1] - 3.4] : [3.2, -0.15]); if (cheer <= 0.4) part('#222b38', 0.3, [3.1, -0.12], [4, -0.12]);
            part(s.team, 1.75, [0.1, -4.2], [0, -2.9]); part('#fff', 0.28, [-0.75, -2.55], [0.75, -2.55]);
            part(s.team, 0.75, [0.7, -4.4], hand); part(s.team, 0.75, [-0.6, -4.4], off);
            g.fillStyle = '#1b2230'; for (const h of [hand, off]) { g.beginPath(); g.arc(...h, 0.4, 0, 7); g.fill(); }
            g.fillStyle = '#e9b48c'; g.beginPath(); g.arc(0.25, -5.35, 0.5, 0, 7); g.fill(); g.fillStyle = s.team; g.beginPath(); g.arc(0.12, -5.6, 0.62, Math.PI * 0.95, Math.PI * 2.05); g.fill();
            g.fillStyle = '#fff'; g.font = '700 1.15px Arial'; g.textAlign = 'center'; g.fillText(s.n, 0.02, -3.2);
        }
        g.restore();
    };
    const net = () => {
        const B = 39.5, F = 45.5 + 1.4, x = 189, back = 192.6;
        g.globalAlpha = 0.5; for (let i = 0; i <= 8; i++) { const y = B + (F - B) * i / 8; line([[x, y, 4], [back - 1.2, y, 3.8], [back, y, 0]], '#fff', 0.07); } for (let i = 0; i <= 5; i++) { const k = i / 5; line([[back - 1.2 * k, B, 3.8 * k], [back - 1.2 * k, F, 3.8 * k]], '#fff', 0.07); line([[x, B, 4 * k], [back - 1.2 * k, B, 3.8 * k]], '#fff', 0.07); } g.globalAlpha = 1;
        line([[x, B, 0], [x, B, 4], [x, F, 4], [x, F, 0]], '#d3262f', 0.42); line([[x, B, 0], [back, B, 0], [back, F, 0], [x, F, 0]], '#d3262f', 0.3);
    };
    window.draw = t => {
        look(t);
        const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#0b0f16'); sky.addColorStop(1, '#1a2230'); g.fillStyle = sky; g.fillRect(0, 0, W, H);
        for (let row = 0; row < 9; row++) for (let i = 0; i < 96; i++) { const [x, y, k] = see(i * 3 - 10 + row % 2, 96 + row * 3.4, 6 + row * 2.4), who = (i * 31 + row * 57) % 11; g.fillStyle = who < 5 ? ['#3a4657', '#54412f', '#2c4a63', '#4b3440', '#3f4a3a'][who] : '#1c2431'; g.beginPath(); g.arc(x, y - k * 1.1 - (who < 5 && t > GOAL + 0.2 ? Math.abs(Math.sin(t * 6 + i)) * k * 0.8 : 0), k * 0.85, 0, 7); g.fill(); }
        trace(EDGE, true); const ice = g.createLinearGradient(0, H * 0.2, 0, H); ice.addColorStop(0, '#dfe9f2'); ice.addColorStop(1, '#f7fafd'); g.fillStyle = ice; g.fill(); g.save(); g.clip();
        line([[100, 0], [100, 85]], '#cf3340', 1); line([[75, 0], [75, 85]], '#2f5fb5', 1); line([[125, 0], [125, 85]], '#2f5fb5', 1); line([[189, 0], [189, 85]], '#cf3340', 0.3); line(ring(100, 42.5, 15), '#2f5fb5', 0.25);
        for (const y of [20.5, 64.5]) { line(ring(169, y, 15), '#cf3340', 0.25); for (const x of [120, 169]) { trace(ring(x, y, 1.1), true); g.fillStyle = '#cf3340'; g.fill(); } }
        trace([[189, 38.5], ...ring(189, 43, 6, 270, 90)], true); g.fillStyle = '#a9d3ee'; g.fill(); line(ring(189, 43, 6, 90, 270), '#cf3340', 0.2);
        g.strokeStyle = 'rgba(120,150,180,.16)'; g.lineWidth = 1; for (let i = 0; i < 46; i++) { trace(ring((i * 47) % 200, (i * 29) % 85, 5 + i % 7, i * 40, i * 40 + 70)); g.stroke(); }
        g.restore();
        const far = y => y > 30, near = y => y <= 30;
        wall(far, 0, 0.7, '#e9b83a'); wall(far, 0.7, 3.6, '#f3f6fa'); wall(far, 3.6, 3.9, '#2b5fae'); wall(far, 3.9, 8.5, 'rgba(190,215,235,.12)');
        const lit = t > GOAL && Math.sin((t - GOAL) * 13) > -0.3; { const [x, y, k] = see(201, 43, 10); if (lit) { const glow = g.createRadialGradient(x, y, 0, x, y, k * 9); glow.addColorStop(0, 'rgba(255,60,50,.75)'); glow.addColorStop(1, 'rgba(255,60,50,0)'); g.fillStyle = glow; g.fillRect(x - k * 9, y - k * 9, k * 18, k * 18); } g.fillStyle = lit ? '#ff4538' : '#6b1b1b'; g.beginPath(); g.arc(x, y, k * 0.8, 0, 7); g.fill(); }
        const puck = puckAt(t), things = SKATERS.map(s => [along(s.at, t)[1], () => skater(s, t)]); things.push([47.2, net]);
        things.push([puck[1] - 0.4, () => { const [x, y, k] = see(...puck); g.fillStyle = '#14181f'; g.beginPath(); g.ellipse(x, y, k * 0.42, k * 0.24, 0, 0, 7); g.fill(); }]);
        things.sort((a, b) => b[0] - a[0]).forEach(([, show]) => show());
        wall(near, 0, 0.7, '#e9b83a'); wall(near, 0.7, 3.6, '#eef2f7'); wall(near, 3.6, 3.9, '#2b5fae'); wall(near, 3.9, 8.5, 'rgba(190,215,235,.07)');
    };
    window.clip = async () => {
        const sizes = [], chunks = []; let avcC = '', failed;
        const e = new VideoEncoder({ output: (c, m) => { if (m?.decoderConfig?.description) avcC = btoa(String.fromCharCode(...new Uint8Array(m.decoderConfig.description))); const b = new Uint8Array(c.byteLength); c.copyTo(b); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); chunks.push(btoa(s)); sizes.push(c.type === 'key'); }, error: x => { failed = x; } });
        e.configure({ codec: 'avc1.640028', width: W, height: H, framerate: FPS, bitrate: 4e6, latencyMode: 'quality', hardwareAcceleration: 'prefer-software', avc: { format: 'avc' } });
        for (let i = 0; i < LENGTH * FPS; i++) { window.draw(i / FPS); const f = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / FPS) }); e.encode(f, { keyFrame: i % 30 === 0 }); f.close(); while (e.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 1)); }
        await e.flush(); if (failed) throw failed;
        return { avcC, fps: FPS, width: W, height: H, samples: chunks.map((data, i) => ({ data, key: sizes[i] })) };
    };
}

/** Writes the clip, unless it's there already. */
async function sampleGoal(target, stills) {
    if (fs.existsSync(target) && !stills) return target;
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
        page.on('pageerror', e => { throw e; });
        // The encoder only works on a page the browser counts as secure, and localhost is one.
        await page.route('http://localhost/', r => r.fulfill({ contentType: 'text/html', body: '<body style="margin:0">' }));
        await page.goto('http://localhost/');
        await page.evaluate(rink);
        if (stills) {
            fs.mkdirSync(stills, { recursive: true });
            for (const t of [0.2, 2.2, 3.7, 4.6, 4.9, 5.2, 6.4, 8.5]) { await page.evaluate(s => window.draw(s), t); await page.screenshot({ path: path.join(stills, `goal-${t}.png`) }); }
        }
        const clip = await page.evaluate(() => window.clip());
        fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
        fs.writeFileSync(target, mp4({ ...clip, avcC: Buffer.from(clip.avcC, 'base64'), samples: clip.samples.map(s => ({ ...s, data: Buffer.from(s.data, 'base64') })) }));
        return target;
    } finally { await browser.close(); }
}
module.exports = { sampleGoal };
if (require.main === module) {
    const [target, flag, folder] = process.argv.slice(2);
    sampleGoal(target, flag === '--stills' && folder).then(f => console.log(f, (fs.statSync(f).size / 1e6).toFixed(1) + ' MB')).catch(e => { console.error(e); process.exit(1); });
}
