import test from 'node:test';
import assert from 'node:assert/strict';
import { installTimeline } from '../../web/soil3d/output3d-timeline.mjs';

const field = (values, basis = 'node', unit = 'mm') => ({ values, basis, unit });
const stateAt = time => ({
  id: `day${time}`, label: `Day ${time}`, time, water: 99 - time,
  u: [time * .001, -time * .002, 0], max: Math.hypot(time, time * 2),
  fields: {
    u: field([Math.hypot(time, time * 2)]), uy: field([-time * 2]),
    p: field([time * 10], 'node', 'kPa'),
    plastic: field([time], 'element', 'strain'),
  },
  plastic: [[0, [0, 0, 0], time, true]], residual: 1e-10,
});
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

// A delayed tick fires once, just like an interval callback after a busy render.
// This checks that elapsed wall time cannot skip an integer simulation day.
function withPlayer(run) {
  const ids = ['timeSlider', 'timePlay', 'timeLabel', 'timeSpeed', 'timeLoop',
    'timeReset', 'timePrev', 'timeNext', 'timeTicks', 'timeNote', 'timeline', 'timeFrameLabel'];
  const controls = Object.fromEntries(ids.map(id => [id, {
    value: '', textContent: '', className: '', hidden: false, disabled: false, checked: false,
    attributes: {}, listeners: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    removeAttribute(name) { delete this.attributes[name]; },
    addEventListener(name, callback) { (this.listeners[name] ??= []).push(callback); },
  }]));
  controls.timeSpeed.value = '1';
  let now = 0, sequence = 0, index = 6, smooth = true, player;
  const timers = new Map(), shown = [], accepted = [0, .25, 1, 3, 7, 15, 30].map(stateAt);
  let dataset = { kind: 'coupled', states: accepted };
  const globals = {
    document: { getElementById: id => controls[id] ?? null },
    performance: { now: () => now },
    setInterval: callback => { const id = ++sequence; timers.set(id, callback); return id; },
    clearInterval: id => timers.delete(id),
  };
  const descriptors = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  try {
    const displayed = () => player.frame ?? dataset.states[index];
    player = installTimeline({
      getDataset: () => dataset, getIndex: () => index, canSmooth: () => smooth,
      onFrame: next => { index = next; const s = displayed(); shown.push({ day: s.time, state: s }); },
    });
    player.reset();
    const event = (id, name) => {
      const control = controls[id];
      if (control.disabled) return;
      const e = { target: control };
      control[`on${name}`]?.(e);
      for (const listener of control.listeners[name] ?? []) listener(e);
    };
    run({
      player, controls, timers, shown, accepted, displayed,
      click: id => event(id, 'click'),
      seek(day) { controls.timeSlider.value = String(day); event('timeSlider', 'input'); },
      select(day) { index = accepted.findIndex(s => s.time === day); assert.ok(index >= 0); player.selectStage(index); },
      tick(ms = 50) { now += ms; for (const [id, callback] of [...timers]) if (timers.has(id)) callback(); },
      smooth(value) { smooth = value; player.enforce(); },
      dataset(value) { dataset = value; index = value.states.length - 1; player.reset(); },
    });
  } finally {
    player?.clear();
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
}

test('player opens on day 1 and advances the rendered result with the clock', () => withPlayer(h => {
  assert.equal(h.player.day, 1);
  assert.equal(h.displayed(), h.accepted.find(s => s.time === 1));
  assert.equal(h.controls.timeline.hidden, false);
  assert.equal(Number(h.controls.timeSlider.value), 1);
  assert.equal(h.player.playing, false);
  h.click('timePlay');
  h.tick(200);
  near(h.player.day, 1.2);
  near(h.displayed().time, h.player.day);
  near(h.displayed().u[0], h.player.day * .001);
  near(h.displayed().fields.p.values[0], h.player.day * 10);
  assert.equal(h.displayed().preview, true);
  near(h.shown.at(-1).day, h.player.day);
  near(Number(h.controls.timeSlider.value), h.player.day);
}));

test('pause freezes the frame and resume continues without duplicate timers', () => withPlayer(h => {
  h.click('timePlay');
  h.tick(350);
  const paused = h.player.day, frame = h.displayed();
  h.click('timePlay');
  assert.equal(h.player.playing, false);
  assert.equal(h.timers.size, 0);
  h.tick(5000);
  assert.equal(h.player.day, paused);
  assert.equal(h.displayed(), frame);
  h.click('timePlay');
  assert.equal(h.timers.size, 1);
  h.tick(200);
  near(h.player.day, paused + .2);
  for (let i = 0; i < 3; i++) {
    h.click('timePlay');
    assert.equal(h.timers.size, 0);
    h.click('timePlay');
    assert.equal(h.timers.size, 1);
  }
}));

test('play renders every day 1 through 30, stops at 30, and replays from 1', () => withPlayer(h => {
  h.controls.timeSpeed.value = '4';
  h.click('timePlay');
  for (let i = 0; i < 40 && h.player.playing; i++) h.tick(2750);
  assert.equal(h.player.playing, false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.player.day, 30);
  assert.equal(h.displayed(), h.accepted.at(-1));
  const integerDays = [...new Set(h.shown.map(x => x.day).filter(Number.isInteger))];
  assert.deepEqual(integerDays, Array.from({ length: 30 }, (_, i) => i + 1));
  for (let i = 1; i < h.shown.length; i++) assert.ok(h.shown[i].day >= h.shown[i - 1].day);
  for (const { day, state } of h.shown) near(state.u[0], day * .001);
  h.tick(1000);
  assert.equal(h.player.day, 30);
  h.click('timePlay');
  assert.equal(h.player.day, 1);
  assert.equal(h.displayed().time, 1);
  assert.equal(h.timers.size, 1);
}));

test('scrubbing or selecting a stage makes the next Play start from day 1', () => withPlayer(h => {
  h.click('timePlay');
  h.tick(500);
  h.click('timePlay');
  h.seek(12.5);
  assert.equal(h.player.day, 12.5);
  assert.equal(h.displayed().time, 12.5);
  assert.equal(h.player.playing, false);
  h.click('timePlay');
  assert.equal(h.player.day, 1);
  h.tick(200);
  h.select(15);
  assert.equal(h.player.day, 15);
  assert.equal(h.player.frame, null);
  assert.equal(h.timers.size, 0);
  h.click('timePlay');
  assert.equal(h.player.day, 1);
  assert.equal(h.timers.size, 1);
}));

test('previous and next navigate integer days including unsaved days', () => withPlayer(h => {
  h.click('timeNext');
  assert.equal(h.player.day, 2);
  assert.equal(h.displayed().time, 2);
  assert.equal(h.displayed().preview, true);
  h.click('timeNext');
  assert.equal(h.player.day, 3);
  h.click('timePrev');
  assert.equal(h.player.day, 2);
  h.seek(12.4);
  h.click('timePrev');
  assert.equal(h.player.day, 12);
  h.click('timeNext');
  assert.equal(h.player.day, 13);
  h.seek(29.6);
  h.click('timeNext');
  assert.equal(h.player.day, 30);
  h.click('timeNext');
  assert.equal(h.player.day, 30);
  h.click('timeReset');
  h.click('timePrev');
  assert.equal(h.player.day, 1);
  assert.equal(h.player.playing, false);
}));

test('loop leaves day 30 displayed until a later tick restarts day 1', () => withPlayer(h => {
  h.controls.timeLoop.checked = true;
  h.controls.timeSpeed.value = '4';
  h.click('timePlay');
  for (let i = 0; i < 40 && h.player.day < 30; i++) h.tick(2000);
  assert.equal(h.player.day, 30);
  assert.equal(h.shown.at(-1).day, 30);
  assert.equal(h.displayed(), h.accepted.at(-1));
  assert.equal(h.player.playing, true);
  assert.equal(h.timers.size, 1);
  // The endpoint may be held for several timer callbacks before restarting.
  // It must restart eventually, with day 30 already presented as its own frame.
  for (let i = 0; i < 20 && h.player.day === 30; i++) h.tick(50);
  assert.equal(h.player.day, 1);
  assert.equal(h.shown.at(-1).day, 1);
  assert.equal(h.player.playing, true);
}));

test('unsupported fields stop playback at an accepted state and recover without checkpoint skipping', () => withPlayer(h => {
  h.click('timePlay');
  h.tick(500);
  assert.equal(h.displayed().preview, true);
  h.smooth(false);
  assert.equal(h.player.playing, false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.player.frame, null);
  assert.equal(h.displayed().time, 1);
  for (const id of ['timePlay', 'timeSlider', 'timePrev', 'timeNext']) assert.equal(h.controls[id].disabled, true, id);
  assert.ok(h.controls.timeNote.textContent.trim().length > 0);
  h.click('timePlay');
  assert.equal(h.player.playing, false);
  h.smooth(true);
  for (const id of ['timePlay', 'timeSlider', 'timeNext']) assert.equal(h.controls[id].disabled, false, id);
  assert.equal(h.controls.timePrev.disabled, true, 'day 1 is the lower navigation boundary');
  h.click('timePlay');
  h.tick(200);
  near(h.player.day, 1.2);
  assert.equal(h.displayed().preview, true);
  assert.equal(h.controls.timePrev.disabled, false);
}));

test('non-time datasets hide and stop the player; returning to coupled starts at day 1', () => withPlayer(h => {
  h.click('timePlay');
  h.tick(200);
  h.dataset({ kind: 'phase', states: [{ ...stateAt(0), time: undefined }, { ...stateAt(1), time: undefined }] });
  assert.equal(h.controls.timeline.hidden, true);
  assert.equal(h.player.playing, false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.player.frame, null);
  h.dataset({ kind: 'coupled', states: h.accepted });
  assert.equal(h.controls.timeline.hidden, false);
  assert.equal(h.player.day, 1);
  assert.equal(h.displayed().time, 1);
  assert.equal(h.controls.timePlay.disabled, false);
}));
