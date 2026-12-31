/* Draws any moment of a filmed how-to on a canvas: the page, the pointer, and the caption strip under it. */
const W = 1920, H = 1080, STRIP = 132, VIEW_H = H - STRIP, FADE = 0.35, RATE = 48000, SOUND_BITS = 96000;
const AMBER = '#f9ab1f', INK = '#0b0d12', SKY = '#8fd6ff';
const canvas = document.getElementById('stage'), g = canvas.getContext('2d', { alpha: false });
let film, logo, OPEN, CLOSE;
const pictures = new Map();
const clamp = (v) => Math.max(0, Math.min(1, v));
const ease = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const mix = (a, b, k) => a + (b - a) * k;
const latest = (list, t) => { let found = null; for (const x of list) { if (x.t <= t + 1e-6) found = x; else break; } return found; };

window.ready = (async () => {
    film = await (await fetch('film.json')).json();
    OPEN = film.open ?? 3.4; CLOSE = film.close ?? 4.2;
    logo = await createImageBitmap(await (await fetch('logo.png')).blob());
    await Promise.all(['700 40px "Saira Condensed"', '800 40px "Saira Condensed"', '500 40px "Saira"', '600 40px "Saira"'].map(f => document.fonts.load(f)));
    return Math.round((OPEN + film.length + CLOSE) * film.fps);
})();

async function picture(shot) {
    if (!pictures.has(shot.file)) {
        if (pictures.size > 8) { const [old, bitmap] = pictures.entries().next().value; bitmap.close(); pictures.delete(old); }
        pictures.set(shot.file, await createImageBitmap(await (await fetch(shot.file)).blob()));
    }
    return pictures.get(shot.file);
}

function lines(text, width) {
    const out = [''];
    for (const word of text.split(' ')) {
        const longer = out.at(-1) ? `${out.at(-1)} ${word}` : word;
        if (g.measureText(longer).width > width && out.at(-1)) out.push(word); else out[out.length - 1] = longer;
    }
    return out;
}

function card(k, big, small, note) {
    g.globalAlpha = 1;
    const back = g.createLinearGradient(0, 0, W, H);
    back.addColorStop(0, '#10141d'); back.addColorStop(1, INK);
    g.fillStyle = back; g.fillRect(0, 0, W, H);
    g.fillStyle = AMBER; g.fillRect(0, H - 14, W, 14);
    g.globalAlpha = clamp(k);
    const h = 440, w = h * logo.width / logo.height;
    g.drawImage(logo, (W - w) / 2, 110, w, h);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#fff'; g.font = '800 112px "Saira Condensed"'; g.fillText(big, W / 2, 700);
    g.fillStyle = AMBER; g.font = '600 46px "Saira"'; g.fillText(small, W / 2, 785);
    if (note) { g.fillStyle = '#a9b4c6'; g.font = '500 34px "Saira"'; g.fillText(note, W / 2, 900); }
    g.globalAlpha = 1;
}

function strip(t) {
    g.fillStyle = INK; g.fillRect(0, VIEW_H, W, STRIP);
    g.fillStyle = '#232a37'; g.fillRect(0, VIEW_H, W, 5);
    g.fillStyle = AMBER; g.fillRect(0, VIEW_H, W * clamp(t / film.length), 5);
    const now = latest(film.captions, t);
    if (!now) return;
    const mid = VIEW_H + 5 + (STRIP - 5) / 2, step = film.steps[now.step];
    g.textBaseline = 'middle'; g.textAlign = 'left';
    g.fillStyle = AMBER; g.font = '800 30px "Saira Condensed"';
    g.fillText(now.step ? `STEP ${now.step} OF ${film.steps.length - 1}` : 'BEFORE YOU START', 48, mid - (step ? 20 : 0));
    if (step) { g.fillStyle = '#c5cfdf'; g.font = '600 28px "Saira"'; g.fillText(step, 48, mid + 20); }
    g.fillStyle = '#2f3848'; g.fillRect(330, mid - 38, 2, 76);
    g.globalAlpha = clamp((t - now.t) / 0.2);
    g.fillStyle = '#fff'; g.font = '500 39px "Saira"';
    const rows = lines(now.text, W - 370 - 48);
    rows.forEach((row, i) => g.fillText(row, 370, mid + (i - (rows.length - 1) / 2) * 50));
    g.globalAlpha = 1;
}

function arrow(x, y, pressed) {
    g.save(); g.translate(x, y); g.scale(pressed ? 1.75 : 2, pressed ? 1.75 : 2);
    g.beginPath(); [[0, 0], [0, 19], [4.6, 15], [7.7, 22.2], [11, 20.8], [8, 13.8], [14, 13.4]].forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath();
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
    g.fillStyle = '#fff'; g.fill(); g.shadowColor = 'transparent';
    g.lineWidth = 1.4; g.strokeStyle = '#111'; g.lineJoin = 'round'; g.stroke();
    g.restore();
}

async function scene(t) {
    const z = latest(film.zooms, t), k = z && ease(clamp((t - z.t) / (z.end - z.t)));
    const v = z ? { x: mix(z.from.x, z.to.x, k), y: mix(z.from.y, z.to.y, k), w: mix(z.from.w, z.to.w, k), h: mix(z.from.h, z.to.h, k) } : { x: 0, y: 0, w: film.page.width, h: film.page.height };
    const s = W / v.w, X = (x) => (x - v.x) * s, Y = (y) => (y - v.y) * s;
    const image = await picture(latest(film.shots, t) || film.shots[0]);
    g.imageSmoothingQuality = 'high';
    g.fillStyle = INK; g.fillRect(0, 0, W, VIEW_H);
    g.save(); g.beginPath(); g.rect(0, 0, W, VIEW_H); g.clip();
    const d = film.scale ?? 2;
    g.drawImage(image, v.x * d, v.y * d, v.w * d, v.h * d, 0, 0, W, v.h * s);

    for (const r of film.rings) {
        const a = clamp((t - r.t) / 0.18) * clamp((r.end + 0.2 - t) / 0.2);
        if (a <= 0) continue;
        const pad = 6;
        g.globalAlpha = a; g.strokeStyle = SKY; g.lineWidth = 5; g.shadowColor = SKY; g.shadowBlur = 16;
        g.beginPath(); g.roundRect(X(r.x) - pad, Y(r.y) - pad, r.w * s + pad * 2, r.h * s + pad * 2, 14); g.stroke();
        g.shadowBlur = 0; g.globalAlpha = 1;
    }
    const p = latest(film.pointer, t);
    if (p) {
        const m = p.end > p.t ? ease(clamp((t - p.t) / (p.end - p.t))) : 1;
        const x = X(mix(p.from.x, p.to.x, m)), y = Y(mix(p.from.y, p.to.y, m));
        const pressed = film.clicks.some(c => t >= c.t - 0.06 && t < c.t + 0.1);
        for (const c of film.clicks) {
            const q = (t - c.t) / 0.5;
            if (q < 0 || q > 1) continue;
            g.globalAlpha = (1 - q) * 0.9; g.strokeStyle = '#fff'; g.lineWidth = 6;
            g.beginPath(); g.arc(X(c.x), Y(c.y), 12 + 52 * q, 0, 7); g.stroke(); g.globalAlpha = 1;
        }
        const d = film.drags.find(o => t >= o.t && t <= o.end);
        if (d) {
            g.globalAlpha = Math.min(clamp((t - d.t) / 0.15), clamp((d.end - t) / 0.2));
            g.font = '600 28px "Saira"'; g.textAlign = 'left'; g.textBaseline = 'middle';
            const text = d.card ? 24 : 70, w = g.measureText(d.name).width + text + 22, bx = Math.min(x + 26, W - w - 20), by = y + 34;
            g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 22; g.fillStyle = '#f4f7fb';
            g.beginPath(); g.roundRect(bx, by, w, 66, 12); g.fill(); g.shadowBlur = 0;
            if (!d.card) {
                g.fillStyle = '#1f8a52'; g.beginPath(); g.roundRect(bx + 16, by + 14, 38, 38, 6); g.fill();
                g.fillStyle = '#fff'; g.font = '800 17px "Saira Condensed"'; g.textAlign = 'center'; g.fillText(d.name.split('.').pop().toUpperCase(), bx + 35, by + 34);
            }
            g.fillStyle = '#151a23'; g.font = '600 28px "Saira"'; g.textAlign = 'left'; g.fillText(d.name, bx + text, by + 35);
            g.globalAlpha = 1;
        }
        arrow(x, y, pressed);
    }
    g.restore();
    strip(t);
}

async function draw(seconds) {
    const t = seconds - OPEN;
    if (t < 0) { card(seconds / 0.5, film.title.big, film.title.small, film.title.note); }
    else if (t < film.length) await scene(t);
    else card((t - film.length) / 0.5, film.title.endBig, film.title.endSmall);
    // Fades between the cards and the screen.
    const edges = [OPEN, OPEN + film.length];
    for (const e of edges) { const d = Math.abs(seconds - e); if (d < FADE) { g.globalAlpha = 1 - d / FADE; g.fillStyle = INK; g.fillRect(0, 0, W, H); g.globalAlpha = 1; } }
}

window.still = async (seconds) => { await draw(seconds); await fetch('still', { method: 'POST', body: await new Promise(r => canvas.toBlob(r, 'image/png')) }); };

window.cover = async (seconds) => {
    await draw(seconds);
    const small = new OffscreenCanvas(960, 540);
    small.getContext('2d').drawImage(canvas, 0, 0, 960, 540);
    await fetch('cover', { method: 'POST', body: await small.convertToBlob({ type: 'image/jpeg', quality: 0.86 }) });
};

window.encode = async (n, from, to, bitrate) => {
    const chunks = [], sizes = []; let avcC = '', failed = null;
    const encoder = new VideoEncoder({
        output: (chunk, meta) => {
            if (meta?.decoderConfig?.description && !avcC) avcC = btoa(String.fromCharCode(...new Uint8Array(meta.decoderConfig.description)));
            const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push(bytes); sizes.push([bytes.length, chunk.type === 'key']);
        },
        error: (e) => { failed = e; }
    });
    encoder.configure({ codec: 'avc1.640028', width: W, height: H, framerate: film.fps, bitrate, bitrateMode: 'variable', latencyMode: 'quality', hardwareAcceleration: 'prefer-software', avc: { format: 'avc' } });
    for (let i = from; i < to; i++) {
        if (failed) throw failed;
        await draw(i / film.fps);
        const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / film.fps), duration: Math.round(1e6 / film.fps) });
        encoder.encode(frame, { keyFrame: (i - from) % 120 === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 6) await new Promise(r => setTimeout(r, 1));
    }
    await encoder.flush();
    if (failed) throw failed;
    await fetch(`part${n}`, { method: 'POST', body: new Blob(chunks) });
    return { sizes, avcC };
};

/** The narration, each line at its moment, as AAC. */
window.sound = async () => {
    if (!film.voices?.length) return null;
    const length = Math.ceil((OPEN + film.length + CLOSE) * RATE), mix = new OfflineAudioContext(1, length, RATE);
    for (const v of film.voices) {
        const source = mix.createBufferSource();
        source.buffer = await mix.decodeAudioData(await (await fetch(v.file)).arrayBuffer());
        source.connect(mix.destination); source.start(v.t);
    }
    const all = (await mix.startRendering()).getChannelData(0), chunks = [], sizes = []; let config = '', failed = null;
    const encoder = new AudioEncoder({
        output: (chunk, meta) => {
            if (meta?.decoderConfig?.description && !config) config = btoa(String.fromCharCode(...new Uint8Array(meta.decoderConfig.description)));
            const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push(bytes); sizes.push(bytes.length);
        },
        error: (e) => { failed = e; }
    });
    encoder.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 1, bitrate: SOUND_BITS });
    for (let i = 0; i < length; i += 4800) {
        const data = all.slice(i, i + 4800);
        encoder.encode(new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfChannels: 1, numberOfFrames: data.length, timestamp: Math.round(i / RATE * 1e6), data }));
    }
    await encoder.flush();
    if (failed) throw failed;
    await fetch('sound', { method: 'POST', body: new Blob(chunks) });
    return { sizes, config, rate: RATE, channels: 1, bitrate: SOUND_BITS };
};
