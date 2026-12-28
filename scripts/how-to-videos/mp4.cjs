/** The smallest MP4 file that holds one H.264 picture track and, if there is one, an AAC sound track. Index first, so it streams. */
const u8 = (...n) => Buffer.from(n), u16 = (...n) => Buffer.concat(n.map(v => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; }));
const u32 = (...n) => Buffer.concat(n.map(v => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; }));
const box = (name, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(name, 'latin1'), body]); };
const full = (name, version, flags, ...parts) => box(name, u32((version << 24) | flags), ...parts);
const piece = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u8(tag, body.length), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const SCALE = 1000;   // the movie's own clock

/** `track`: samples (Buffers), ticks per sample, clock, how it is described, keys. */
function trak(id, t, places, perChunk) {
    const seconds = t.samples.length * t.ticks / t.clock, runs = [];
    perChunk.forEach((n, i) => { if (!runs.length || runs.at(-1)[1] !== n) runs.push([i + 1, n, 1]); });
    return box('trak',
        full('tkhd', 0, 3, u32(0, 0, id, 0, Math.round(seconds * SCALE), 0, 0), u16(0, 0, t.sound ? 0x100 : 0, 0), MATRIX, u32((t.width || 0) * 65536, (t.height || 0) * 65536)),
        box('mdia',
            full('mdhd', 0, 0, u32(0, 0, t.clock, t.samples.length * t.ticks), u16(0x55c4, 0)),
            full('hdlr', 0, 0, u32(0), Buffer.from(t.sound ? 'soun' : 'vide'), Buffer.alloc(12), Buffer.from(t.sound ? 'Sound\0' : 'Video\0')),
            box('minf',
                t.sound ? full('smhd', 0, 0, u32(0)) : full('vmhd', 0, 1, Buffer.alloc(8)),
                box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
                box('stbl',
                    full('stsd', 0, 0, u32(1), t.description),
                    full('stts', 0, 0, u32(1, t.samples.length, t.ticks)),
                    ...(t.keys ? [full('stss', 0, 0, u32(t.keys.length, ...t.keys))] : []),
                    full('stsc', 0, 0, u32(runs.length, ...runs.flat())),
                    full('stsz', 0, 0, u32(0, t.samples.length, ...t.samples.map(s => s.length))),
                    full('stco', 0, 0, u32(places.length, ...places))))));
}

function mp4({ samples, fps, width, height, avcC, sound }) {
    const tracks = [{
        samples: samples.map(s => s.data), ticks: 1000, clock: fps * 1000, width, height, keys: samples.flatMap((s, i) => (s.key ? [i + 1] : [])),
        description: box('avc1', Buffer.alloc(6), u16(1), Buffer.alloc(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), Buffer.alloc(32), u16(24, 0xffff),
            box('avcC', avcC), box('colr', Buffer.from('nclx'), u16(1, 1, 1), u8(0)))
    }];
    if (sound) {
        tracks.push({
            sound: true, samples: sound.samples, ticks: 1024, clock: sound.rate,
            description: box('mp4a', Buffer.alloc(6), u16(1), u32(0, 0), u16(sound.channels, 16, 0, 0), u32(sound.rate * 65536),
                full('esds', 0, 0, piece(3, u16(1), u8(0), piece(4, u8(0x40, 0x15, 0, 0, 0), u32(sound.bitrate, sound.bitrate), piece(5, sound.config)), piece(6, u8(2)))))
        });
    }
    // One second of picture, then the same second of sound, and so on, so a phone never has to jump around.
    const seconds = Math.ceil(Math.max(...tracks.map(t => t.samples.length * t.ticks / t.clock)));
    const chunks = [], counts = tracks.map(() => []);
    for (let s = 0; s < seconds; s++) {
        tracks.forEach((t, k) => {
            const at = (sec) => Math.min(t.samples.length, Math.ceil(sec * t.clock / t.ticks));
            const some = t.samples.slice(at(s), at(s + 1));
            if (some.length) { chunks.push({ k, data: Buffer.concat(some) }); counts[k].push(some.length); }
        });
    }
    const ftyp = box('ftyp', Buffer.from('isom'), u32(0x200), Buffer.from('isomiso2avc1mp41'));
    const moov = (start) => {
        const places = tracks.map(() => []); let at = start;
        for (const c of chunks) { places[c.k].push(at); at += c.data.length; }
        return box('moov', full('mvhd', 0, 0, u32(0, 0, SCALE, Math.round(samples.length / fps * SCALE), 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, Buffer.alloc(24), u32(tracks.length + 1)),
            ...tracks.map((t, k) => trak(k + 1, t, places[k], counts[k])));
    };
    const start = ftyp.length + moov(0).length + 8;
    return Buffer.concat([ftyp, moov(start), box('mdat', ...chunks.map(c => c.data))]);
}
module.exports = { mp4 };
