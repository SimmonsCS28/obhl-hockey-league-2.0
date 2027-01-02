/**
 * Reads captions aloud with Kokoro, a free voice (Apache 2.0) that runs on this computer. Nothing is sent anywhere.
 * Every line is kept, so only a caption that changed is read again.
 *   Set up once:  mkdir -p build/howto/voice && cd build/howto/voice && npm init -y && npm i kokoro-js@1.2.1 --ignore-scripts
 *   Read every line of a video ahead of time:  node voice.mjs <video script> [part] [of parts]   (run parts 0 to 3 of 4 side by side)
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../build/howto/voice'), KEPT = path.join(HOME, 'kept');
// A little slower than the voice's own pace, because people are following along.
const VOICE = process.env.HOWTO_VOICE || 'af_heart', SPEED = 0.9, RATE = 24000;
/** Said differently from how it is written. */
const SAY_AS = [[/\bOBHL\b/g, 'O B H L'], [/oldbuzzardhockey\.com/g, 'old buzzard hockey dot com']];
let tts = null;

async function load() {
    const need = createRequire(path.join(HOME, 'package.json'));
    const get = (name, from = need) => import(pathToFileURL(from.resolve(name)).href);
    const kokoro = await get('kokoro-js');
    const helper = await get('@huggingface/transformers', createRequire(need.resolve('kokoro-js')));
    const { env, StyleTextToSpeech2Model: Model } = helper.env ? helper : helper.default;
    env.cacheDir = path.join(HOME, 'models');
    // Two threads each: four copies side by side then read faster than one copy with all of them.
    const plain = Model.from_pretrained.bind(Model);
    Model.from_pretrained = (id, options) => plain(id, { ...options, session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } });
    return (kokoro.KokoroTTS || kokoro.default.KokoroTTS).from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
}

/** Cuts the silence off both ends and brings every line to the same loudness. */
function tidy(audio) {
    const loud = (i) => Math.abs(audio[i]) > 0.012;
    let a = 0, b = audio.length - 1;
    while (a < b && !loud(a)) a++;
    while (b > a && !loud(b)) b--;
    const cut = audio.slice(Math.max(0, a - RATE * 0.04), Math.min(audio.length, b + RATE * 0.12));
    const spoken = cut.filter(v => Math.abs(v) > 0.02), rms = Math.sqrt(spoken.reduce((s, v) => s + v * v, 0) / spoken.length);
    const gain = Math.min(0.15 / rms, 0.93 / cut.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
    return cut.map(v => v * gain);
}

function wav(audio) {
    const out = Buffer.alloc(44 + audio.length * 2);
    out.write('RIFF', 0); out.writeUInt32LE(36 + audio.length * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
    out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(audio.length * 2, 40);
    audio.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
    return out;
}

/** The recording of one line: where it is and how long it takes. */
export async function speak(text) {
    const said = SAY_AS.reduce((s, [what, as]) => s.replace(what, as), text);
    const file = path.join(KEPT, crypto.createHash('sha1').update(`${VOICE}|${SPEED}|${said}`).digest('hex').slice(0, 16) + '.wav');
    if (!fs.existsSync(file)) {
        tts ??= await load();
        fs.mkdirSync(KEPT, { recursive: true });
        fs.writeFileSync(file, wav(tidy((await tts.generate(said, { voice: VOICE, speed: SPEED })).audio)));
    }
    return { file, seconds: (fs.statSync(file).size - 44) / 2 / RATE };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [script, part = 0, parts = 1] = process.argv.slice(2);
    const lines = [...fs.readFileSync(script, 'utf8').matchAll(/(?:\bsay\(|(?:open|close)Say: )'([^']+)'/g)].map(m => m[1]);
    for (const [i, line] of lines.entries()) if (i % parts === +part) console.log((await speak(line)).seconds.toFixed(2).padStart(5), line);
}
