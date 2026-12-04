// The engine's timing and loop, checked against a stand-in audio context that records what is
// scheduled instead of playing it. Browsers render the sound; these check that it is planned right.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

await import('../music/engine.js');
const E = globalThis.siteMusicEngine;

class Param {
  constructor(value = 0) { this.value = value; this.events = []; }
  setValueAtTime(v, t) { this.events.push(['set', v, t]); return this; }
  linearRampToValueAtTime(v, t) { this.events.push(['linear', v, t]); return this; }
  exponentialRampToValueAtTime(v, t) { this.events.push(['exp', v, t]); return this; }
  cancelScheduledValues(t) { this.events.push(['cancel', t]); return this; }
}
class Node {
  constructor(ac) { this.ac = ac; this.out = []; }
  connect(target) { this.out.push(target); return target; }
  disconnect() { this.out = []; }
}
class Fake {
  constructor(sampleRate = 22050) { this.sampleRate = sampleRate; this.currentTime = 0; this.destination = new Node(this); this.oscillators = []; this.sources = []; }
  createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
  createOscillator() {
    const n = new Node(this); n.type = 'sine'; n.frequency = new Param(440); n.detune = new Param(0);
    n.start = t => { n.started = t; }; n.stop = t => { n.stopped = t; };
    this.oscillators.push(n); return n;
  }
  createBiquadFilter() { const n = new Node(this); n.frequency = new Param(350); n.Q = new Param(1); n.type = 'lowpass'; return n; }
  createDelay() { const n = new Node(this); n.delayTime = new Param(0); return n; }
  createDynamicsCompressor() { const n = new Node(this); n.threshold = new Param(-24); n.ratio = new Param(12); return n; }
  createBuffer(channels, length, rate) { const data = new Float32Array(length); return { length, sampleRate: rate, getChannelData: () => data }; }
  createBufferSource() { const n = new Node(this); n.start = t => { n.started = t; }; n.stop = t => { n.stopped = t; }; this.sources.push(n); return n; }
}
const near = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

// What renderLoop schedules: one chord of lead-in, the loop, and two seconds past it.
function rendered(options = {}) {
  const ac = new Fake(), hold = options.hold ?? E.HOLD, music = E.create(ac, { ...options, hold });
  music.start(0, -hold, hold / 3);
  music.advance(hold + hold * 4 + 2);
  return { ac, music, hold };
}
// Pulses are the oscillators whose pitch glides down from twice the root.
const pulses = ac => ac.oscillators.filter(o => o.frequency.events.some(e => e[0] === 'exp'));

test('the chords are the ones their names say, in A = 440 tuning', () => {
  const midi = f => 69 + 12 * Math.log2(f / 440), names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const name = f => { const m = Math.round(midi(f)); return names[m % 12] + (Math.floor(m / 12) - 1); };
  assert.equal(E.chords.length, 4);
  for (const chord of E.chords) {
    assert.deepEqual(chord.notes.map(name), chord.labels, chord.name);
    for (const f of [...chord.notes, chord.root]) assert.ok(Math.abs(midi(f) - Math.round(midi(f))) < .02, `${chord.name} ${f} Hz is in tune`);
    assert.equal(name(chord.root)[0], chord.symbol[0], `${chord.name}'s drone is on its root`);
  }
});

test('the render starts a chord early, then holds each chord 26 seconds, in order', () => {
  const { ac } = rendered(), hold = E.HOLD;
  // Each chord's lowest drone voice is its root, started when the chord starts.
  const roots = ac.oscillators.filter(o => E.chords.some(c => c.root === o.frequency.value) && o.started !== undefined);
  const starts = roots.map(o => [o.started, E.chords.findIndex(c => c.root === o.frequency.value)]);
  assert.deepEqual(starts, [[0, 3], [hold, 0], [2 * hold, 1], [3 * hold, 2], [4 * hold, 3], [5 * hold, 0]]);
  // Each chord stops a third of a chord after the next begins.
  for (const [at] of starts.slice(0, -1)) {
    const voice = roots.find(o => o.started === at);
    assert.ok(near(voice.stopped, at + hold + hold / 3 + .1), `chord at ${at}`);
  }
});

test('the pulse falls 32 times a loop, a second into it, on the root of the chord it falls in', () => {
  const { ac, hold } = rendered(), loop = hold * 4;
  const inLoop = pulses(ac).filter(o => o.started >= hold - 1e-9 && o.started < hold + loop - 1e-9);
  assert.equal(inLoop.length, 32);
  assert.ok(near(inLoop[0].started, hold + 1));
  inLoop.forEach((o, i) => {
    assert.ok(near(o.started, hold + 1 + i * hold / 8), `pulse ${i}`);
    const chord = E.chords[Math.floor((o.started - hold) / hold) % 4];
    assert.ok(near(o.frequency.events[0][1], chord.root * 2), `pulse ${i} on ${chord.name}`);
  });
});

test('every slow movement repeats a whole number of times a loop, so the loop has no seam', () => {
  for (const hold of [E.HOLD, 10, 40]) {
    const { ac } = rendered({ hold }), loop = hold * 4;
    // The sweep and the air's swells start with the render and run for all of it.
    const slow = ac.oscillators.filter(o => o.started === 0 && o.frequency.value < .2 && o.stopped === undefined);
    assert.equal(slow.length, 3, `hold ${hold}`);
    for (const o of slow) {
      const turns = o.frequency.value * loop;
      assert.ok(near(turns, Math.round(turns), 1e-9), `${o.frequency.value} Hz turns ${turns} times a loop`);
    }
    // The noise buffer is two seconds long and starts with the render: whole buffers per loop.
    assert.equal(ac.sources.length, 1);
    assert.equal(ac.sources[0].started, 0);
    assert.ok(Number.isInteger(loop / 2), `hold ${hold}: whole noise buffers a loop`);
  }
});

test('the music plays from any chord, and a new chord length takes over from the next chord', () => {
  const ac = new Fake(), music = E.create(ac);
  music.start(10, 2 * E.HOLD, 4);
  assert.deepEqual(music.at(12), { index: 2, into: 2, hold: E.HOLD });
  music.advance(12);
  ac.currentTime = 12;
  music.setHold(10);
  music.advance(60);
  // The next chord comes at most 10 seconds on, then every 10 seconds.
  assert.equal(music.at(21.9).index, 2);
  assert.equal(music.at(22.1).index, 3);
  assert.equal(music.at(32.1).index, 0);
  assert.equal(music.at(42.1).index, 1);
});

test('layers, sweep and brightness start as asked', () => {
  const ac = new Fake(), music = E.create(ac, { layers: { echo: 0, air: 0 }, sweep: false, brightness: 1200 });
  assert.equal(music.layers.echo.gain.value, 0);
  assert.equal(music.layers.air.gain.value, 0);
  for (const name of ['chords', 'drone', 'pulse']) assert.equal(music.layers[name].gain.value, 1);
  assert.deepEqual(Object.keys(music.layers).sort(), [...E.LAYERS].sort());
});

// The mallet body uses stepped pitches. The older low pulse glides between pitches.
const malletNotes = ac => ac.oscillators.find(o => o.type === 'sine' && o.frequency.value === 110 && o.frequency.events.every(e => e[0] === 'set')).frequency.events;

test('the Projects mallet leaves varied rests and each wider spacing retains the anchor notes', () => {
  assert.equal(rendered().music.layers.beat.gain.value, 0);
  function score(beatSpacing) {
    const {ac, hold} = rendered({layers: {beat: 1}, beatSpacing});
    return malletNotes(ac).filter(e => e[2] >= hold && e[2] < 5 * hold);
  }
  const [close, wide, widest] = [0, 1, 2].map(score);
  assert.deepEqual(score(undefined), wide);
  assert.deepEqual([close.length, wide.length, widest.length], [36, 22, 9]);
  assert.deepEqual(close.filter(e => wide.some(n => n[2] === e[2])), wide);
  assert.deepEqual(wide.filter(e => widest.some(n => n[2] === e[2])), widest);
  const phases = E.chords.map((chord, index) => {
    const start = (index + 1) * E.HOLD;
    return wide.filter(e => e[2] >= start && e[2] < start + E.HOLD).map(([, pitch, time]) => {
      assert.ok([2, 3, 4].some(m => near(pitch, chord.root * m)));
      return time - start;
    });
  });
  assert.equal(new Set(phases.map(notes => JSON.stringify(notes))).size, 4);
  const gaps = wide.map((e,i) => (wide[(i+1)%wide.length][2] + (i === wide.length-1 ? 4*E.HOLD : 0)) - e[2]);
  assert.ok(gaps.some(gap => gap < 1) && gaps.some(gap => gap > 7));
  assert.ok(gaps.filter(gap => gap > 3).length > gaps.length/2);
});

test('live lookahead schedules the same beat as a single offline render', () => {
  function score(windows) {
    const ac = new Fake(), m = E.create(ac, {layers: {beat: 1}});
    m.start(1, 2 * E.HOLD + 3, .5);
    windows.forEach(time => m.advance(time));
    return malletNotes(ac);
  }
  const windows = Array.from({length: 100}, (_, i) => 1 + (i + 1) * .5);
  assert.deepEqual(score(windows), score([51]));
});

test('the WAV is 16-bit mono with exact headers, and clips what is out of range', async () => {
  const blob = E.wav(new Float32Array([-2, -1, 0, .5, 1, 2]), 22050), data = new DataView(await blob.arrayBuffer());
  const text = (at, n) => String.fromCharCode(...new Uint8Array(data.buffer, at, n));
  assert.equal(blob.type, 'audio/wav');
  assert.equal(text(0, 4), 'RIFF'); assert.equal(text(8, 4), 'WAVE'); assert.equal(text(36, 4), 'data');
  assert.equal(data.getUint16(22, true), 1);
  assert.equal(data.getUint32(24, true), 22050);
  assert.equal(data.getUint32(40, true), 12);
  assert.deepEqual(Array.from({ length: 6 }, (_, i) => data.getInt16(44 + i * 2, true)), [-32768, -32768, 0, 16383, 32767, 32767]);
});

test('a saved mix round-trips all controls, including intentional silence', () => {
  const mix = {...E.preset(true), hold: 8, brightness: 300, beatSpacing: 0, beatLevel: 0, beatTone: 1, sweep: false};
  mix.layers = Object.fromEntries(E.LAYERS.map(name => [name, 0]));
  assert.deepEqual(E.decodeMix(JSON.stringify(mix)), mix);
  assert.deepEqual(E.decodeMix('projects'), E.preset(true));
  for (const raw of [null, 'default', 'null', '{', '{}', JSON.stringify({...mix, hold: 40000}), JSON.stringify({...mix, layers: {}})]) {
    assert.equal(E.decodeMix(raw), null);
  }
});

test('the site player and the engine agree on the loop', async () => {
  const player = await readFile(new URL('../music/music.js', import.meta.url), 'utf8');
  assert.ok(player.includes(`MIX_KEY='${E.MIX_KEY}'`));
  assert.match(player, /const chordCount=4;/);
  assert.equal(E.HOLD, 26);
  assert.equal(E.chords.length, 4);
  // It loads the engine only to make the loop, from the same place the page loads it.
  assert.match(player, /script\.src='\/music\/engine\.js'/);
  const page = await readFile(new URL('../site-music/index.html', import.meta.url), 'utf8');
  assert.match(page, /src="\.\.\/music\/engine\.js"/);
  for (const layer of ['chords', 'drone', 'pulse', 'echo', 'air', 'sweep']) assert.match(page, new RegExp(`data-layer="${layer}"`));
});
