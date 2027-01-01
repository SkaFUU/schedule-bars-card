// Model tests: node test/model.test.js [items.json]
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ctx = { window: {}, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'schedule-bars-card.js'), 'utf8'), ctx);
const M = ctx.window.__SBC_TEST__;
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', name); };
const J = (x) => JSON.parse(JSON.stringify(x));
const item = (id, weekdays, timeslots, tags) => ({ schedule_id: id, entity_id: `switch.schedule_${id}`, weekdays, timeslots, tags: tags || [], enabled: true, name: null });
const on = (e) => ({ service: 'switch.turn_on', entity_id: e, service_data: {} });
const off = (e) => ({ service: 'switch.turn_off', entity_id: e, service_data: {} });

// 1. legacy Scheduler Card format (covering slots)
ok('legacy daily', () => {
  const [p] = M.buildPlans([item('a', ['daily'], [
    { start: '00:00:00', stop: '07:00:00', actions: [off('switch.x')] },
    { start: '07:00:00', stop: '11:00:00', actions: [on('switch.x')] },
    { start: '11:00:00', stop: '00:00:00', actions: [off('switch.x')] },
  ])]);
  assert.strictEqual(p.readonly, null);
  assert.strictEqual(M.detectMode(p.days), 'daily');
  assert.deepStrictEqual(J(p.days[0]), [{ s: 420, e: 660 }]);
  assert.deepStrictEqual(J(p.devices), [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }]);
  const out = M.planToSchedules(p);
  assert.deepStrictEqual(J(out), [{ weekdays: ['daily'], timeslots: [
    { start: '07:00:00', stop: '11:00:00', actions: [on('switch.x')] },
    { start: '11:00:00', stop: '06:59:59', actions: [off('switch.x')] },
  ] }]);
});

// 2. round trip of own format, week mode, bar to midnight
ok('own format roundtrip week', () => {
  const plan = { devices: [{ entity: 'light.l', start: { type: 'brightness', value: 60 }, end: { type: 'off' } }, { entity: 'cover.c', start: { type: 'position', value: '60' }, end: null }],
    days: [0, 1, 2, 3, 4].map(() => [{ s: 360, e: 480 }, { s: 1080, e: 1440 }]).concat([[{ s: 600, e: 1440 }], [{ s: 600, e: 1440 }]]), schedules: [] };
  const out = M.planToSchedules(plan);
  // Mon has 00:00 off because Sunday ends at 24:00, Tue-Fri too (prev day ends 24:00), Sat/Sun too
  const items = out.map((g, i) => item('s' + i, g.weekdays, g.timeslots, ['sbc-abc']));
  const [p] = M.buildPlans(items);
  assert.strictEqual(p.readonly, null);
  assert.strictEqual(M.detectMode(p.days), 'week');
  assert.deepStrictEqual(J(p.days[0]), [{ s: 360, e: 480 }, { s: 1080, e: 1440 }]);
  assert.deepStrictEqual(J(p.days[6]), [{ s: 600, e: 1440 }]);
  assert.ok(p.days.flat().every((b) => !b.custom), 'no custom bars');
  const sl = out[0].timeslots;
  assert.strictEqual(sl[0].start, '00:00:00'); assert.strictEqual(sl[0].stop, '05:59:59');
  assert.strictEqual(sl[0].actions[0].service, 'light.turn_off');
  const bright = sl[1].actions.find((a) => a.entity_id === 'light.l');
  assert.deepStrictEqual(J(bright.service_data), { brightness_pct: 60 });
  const pos = sl[1].actions.find((a) => a.entity_id === 'cover.c');
  assert.deepStrictEqual(J(pos.service_data), { position: 60 });
  assert.strictEqual(sl.find((s) => s.stop === '00:00:00').start, '18:00:00');
});

// 3. adjacent bars produce no end event in between
ok('adjacent bars', () => {
  const plan = { devices: [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }], days: Array.from({ length: 7 }, () => [{ s: 60, e: 120 }, { s: 120, e: 180 }]), schedules: [] };
  const out = M.planToSchedules(plan);
  assert.deepStrictEqual(J(out[0].timeslots).map((s) => s.start + (s.stop ? '-' + s.stop : '')), ['01:00:00-02:00:00', '02:00:00-03:00:00', '03:00:00-00:59:59']);
  const [p] = M.buildPlans([item('x', out[0].weekdays, out[0].timeslots, ['sbc-x'])]);
  assert.ok(p.days.flat().every((b) => !b.custom));
});

// 4. per-day differences -> single mode, days with identical slots grouped
ok('single grouping', () => {
  const days = Array.from({ length: 7 }, () => []);
  days[0] = [{ s: 60, e: 120 }]; days[2] = [{ s: 60, e: 120 }]; days[4] = [{ s: 300, e: 400 }];
  const plan = { devices: [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }], days, schedules: [] };
  const out = M.planToSchedules(plan);
  assert.deepStrictEqual(J(out.map((g) => g.weekdays)), [['mon', 'wed'], ['fri']]);
  const [p] = M.buildPlans(out.map((g, i) => item('g' + i, g.weekdays, g.timeslots, ['sbc-y'])));
  assert.strictEqual(M.detectMode(p.days), 'single');
  assert.deepStrictEqual(J(p.days[2]), [{ s: 60, e: 120 }]);
  assert.deepStrictEqual(J(p.days[1]), []);
});

// 5. readonly cases
ok('readonly sun / conditions', () => {
  const [p] = M.buildPlans([item('s', ['daily'], [{ start: 'sunrise+00:30:00', stop: '10:00:00', actions: [on('switch.x')] }])]);
  assert.strictEqual(p.readonly, 'ro_time');
  const [q] = M.buildPlans([item('c', ['daily'], [{ start: '08:00:00', stop: '10:00:00', conditions: [{ entity_id: 'x', value: 'on', match_type: 'is' }], actions: [on('switch.x')] }])]);
  assert.strictEqual(q.readonly, 'ro_cond');
});

// 6. custom per-bar actions are preserved
ok('custom bar preserved', () => {
  const [p] = M.buildPlans([item('c', ['daily'], [
    { start: '06:00:00', stop: '07:00:00', actions: [on('switch.x')] },
    { start: '07:00:00', actions: [off('switch.x')] },
    { start: '12:00:00', stop: '13:00:00', actions: [on('switch.x')] },
    { start: '13:00:00', actions: [off('switch.x')] },
    { start: '18:00:00', stop: '19:00:00', actions: [{ service: 'script.turn_on', entity_id: 'script.s', service_data: {} }] },
  ], ['sbc-c'])]);
  const custom = p.days[0].filter((b) => b.custom);
  assert.strictEqual(custom.length, 1);
  const out = M.planToSchedules(p);
  const s18 = out[0].timeslots.find((s) => s.start === '18:00:00');
  assert.strictEqual(s18.actions[0].service, 'script.turn_on');
  assert.ok(!out[0].timeslots.find((s) => s.start === '19:00:00'), 'no end event for custom bar without end');
});

// 7. points in time + own actions per bar (e.g. blind 07:00 open, 12:00 to 30 %, 20:00 close)
ok('points and per-bar actions', () => {
  const pos = (v) => ({ service: 'cover.set_cover_position', entity_id: 'cover.r', service_data: { position: v } });
  const close = { service: 'cover.close_cover', entity_id: 'cover.r', service_data: {} };
  const plan = { devices: [{ entity: 'cover.r', start: { type: 'open' }, end: null }], schedules: [],
    days: Array.from({ length: 7 }, () => [{ s: 420, e: 421, pt: true }, { s: 720, e: 721, pt: true, custom: { start: [pos(30)], end: [] } }, { s: 1200, e: 1201, pt: true, custom: { start: [close], end: [] } }]) };
  const out = M.planToSchedules(plan);
  assert.deepStrictEqual(J(out[0].timeslots).map((s) => s.start + '-' + s.stop + ' ' + s.actions[0].service), [
    '07:00:00-07:01:00 cover.open_cover', '12:00:00-12:01:00 cover.set_cover_position', '20:00:00-20:01:00 cover.close_cover']);
  // all slots have a stop and the last one is "off-like": must still be read as points, not as legacy end events
  const [p] = M.buildPlans([item('p', out[0].weekdays, out[0].timeslots, ['sbc-p'])]);
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days[0]).map((b) => [b.s, b.e, !!b.pt, !!b.custom]), [[420, 421, true, false], [720, 721, true, true], [1200, 1201, true, true]]);
  assert.deepStrictEqual(J(p.devices), [{ entity: 'cover.r', start: { type: 'open' }, end: null }]);
  assert.deepStrictEqual(J(M.planToSchedules(p)), J(out), 'stable roundtrip');
  // a point next to a range: range keeps its end event
  const mix = { devices: [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }], schedules: [],
    days: Array.from({ length: 7 }, () => [{ s: 60, e: 120 }, { s: 300, e: 301, pt: true }]) };
  const o2 = M.planToSchedules(mix);
  assert.deepStrictEqual(J(o2[0].timeslots).map((s) => s.start + (s.stop ? '-' + s.stop : '')), ['01:00:00-02:00:00', '02:00:00-04:59:59', '05:00:00-05:01:00']);
  const [q] = M.buildPlans([item('m', o2[0].weekdays, o2[0].timeslots, ['sbc-m'])]);
  assert.deepStrictEqual(J(q.devices), [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }]);
  assert.ok(q.days[0].every((b) => !b.custom));
});

// 8. skip once / bar off / plan paused (scheduler start_date)
ok('skip, off and pause roundtrip', () => {
  const T = '2026-12-28';
  const plan = { devices: [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }], schedules: [], pause: null,
    days: Array.from({ length: 7 }, () => [{ s: 360, e: 420 }, { s: 420, e: 480, from: '2026-12-30' }, { s: 1200, e: 1260, from: '2099-12-31' }]) };
  const out = M.planToSchedules(plan);
  assert.deepStrictEqual(J(out).map((g) => [g.start_date || null, !!g.bar, g.timeslots.map((s) => s.start + (s.stop ? '-' + s.stop : '')).join(',')]), [
    [null, false, '06:00:00-07:00:00,07:00:00'],
    ['2026-12-30', true, '07:00:00-08:00:00,08:00:00-19:59:59'],
    ['2099-12-31', true, '20:00:00-21:00:00,21:00:00-05:59:59'],
  ]);
  const items = out.map((g, i) => Object.assign(item('k' + i, g.weekdays, g.timeslots, g.bar ? ['sbc-k', 'sbc_bar'] : ['sbc-k']), { start_date: g.start_date || null }));
  const [p] = M.buildPlans(items, T);
  assert.strictEqual(p.readonly, null);
  assert.strictEqual(p.pause, null);
  assert.deepStrictEqual(J(p.days[0]), [{ s: 360, e: 420 }, { s: 420, e: 480, from: '2026-12-30' }, { s: 1200, e: 1260, from: '2099-12-31' }]);
  assert.deepStrictEqual(J(p.devices), [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }]);
  // skip expired -> bar is normal again, merged on next save
  const [q] = M.buildPlans(items, '2026-12-30');
  assert.ok(!q.days[0][1].from && q.days[0][2].from === '2099-12-31');
  assert.deepStrictEqual(J(M.planToSchedules(q)).map((g) => g.timeslots.length), [3, 2]);
  // whole plan paused: all schedules get the start date, bar skip earlier than pause is dropped
  const out2 = M.planToSchedules(Object.assign({}, plan, { pause: '2027-01-05' }));
  assert.deepStrictEqual(J(out2).map((g) => g.start_date), ['2027-01-05', '2027-01-05', '2099-12-31']);
  const items2 = out2.map((g, i) => Object.assign(item('m' + i, g.weekdays, g.timeslots, g.bar ? ['sbc-m', 'sbc_bar'] : ['sbc-m']), { start_date: g.start_date }));
  const [r] = M.buildPlans(items2, T);
  assert.strictEqual(r.pause, '2027-01-05');
  assert.deepStrictEqual(J(r.days[0]).map((b) => b.from || ''), ['', '', '2099-12-31']);
});

const slotStr = (g) => g.timeslots.filter((s) => (s.conditions || []).length < 2).map((s) => s.start.slice(0, 8) + (s.stop ? '-' + s.stop : '')).join(',');
const week = (f) => Array.from({ length: 7 }, (_, d) => f(d));
const devX = () => [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }];

// 9. end action as hold slot until the next bar (missed "off" is caught up)
ok('hold: old format is upgraded, roundtrip is stable', () => {
  const [p] = M.buildPlans([item('h', ['daily'], [
    { start: '06:00:00', stop: '07:00:00', actions: [on('switch.x')] }, { start: '07:00:00', actions: [off('switch.x')] },
    { start: '20:00:00', stop: '21:00:00', actions: [on('switch.x')] }, { start: '21:00:00', actions: [off('switch.x')] }], ['sbc-h'])]);
  assert.strictEqual(p.hold, true);
  const out = M.planToSchedules(p);
  assert.strictEqual(slotStr(out[0]), '06:00:00-07:00:00,07:00:00-19:59:59,20:00:00-21:00:00,21:00:00-05:59:59');
  const [q] = M.buildPlans([item('h', out[0].weekdays, out[0].timeslots, ['sbc-h'])]);
  assert.strictEqual(q.readonly, null);
  assert.deepStrictEqual(J([q.days, q.devices]), J([p.days, p.devices]));
  assert.deepStrictEqual(J(M.planToSchedules(q)), J(out));
});

ok('hold: opt-out keeps start-only slots', () => {
  const plan = { devices: devX(), hold: false, schedules: [], days: week(() => [{ s: 60, e: 120 }]) };
  const out = M.planToSchedules(plan);
  assert.strictEqual(slotStr(out[0]), '01:00:00-02:00:00,02:00:00');
  const [p] = M.buildPlans([item('n', out[0].weekdays, out[0].timeslots, ['sbc-n', 'sbc_nohold'])]);
  assert.strictEqual(p.hold, false);
  assert.deepStrictEqual(J(M.planToSchedules(p)), J(out));
});

ok('hold: not daily -> ends at midnight, bar to 24:00, day without bars', () => {
  const plan = { devices: devX(), schedules: [], days: week((d) => (d < 5 ? [{ s: 60, e: 120 }] : d === 5 ? [{ s: 600, e: 1440 }] : [])) };
  const out = M.planToSchedules(plan);
  assert.deepStrictEqual(J(out.map(slotStr)), ['01:00:00-02:00:00,02:00:00-23:59:59', '10:00:00-00:00:00', '00:00:00-23:59:59']);
  const [p] = M.buildPlans(out.map((g, i) => item('w' + i, g.weekdays, g.timeslots, ['sbc-w'])));
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days), J(plan.days));
  // daily, bar at 00:00
  const z = M.planToSchedules({ devices: devX(), schedules: [], days: week(() => [{ s: 0, e: 60 }]) });
  assert.strictEqual(slotStr(z[0]), '00:00:00-01:00:00,01:00:00-23:59:59');
});

ok('hold: never overlaps any bar, also with different days', () => {
  const plan = { devices: devX(), schedules: [], days: week((d) => (d === 2 ? [{ s: 300, e: 360, from: '2026-12-30' }] : []).concat([{ s: 600, e: 660 }])) };
  const out = M.planToSchedules(plan);
  assert.strictEqual(slotStr(out[0]), '10:00:00-11:00:00,11:00:00-04:59:59');
  assert.strictEqual(slotStr(out[1]), '05:00:00-06:00:00,06:00:00-09:59:59');
});

ok('hold: one-shot end actions stay start-only', () => {
  for (const a of [{ entity: 'script.s', end: { type: 'run' } }, { entity: 'scene.s', end: { type: 'activate' } }, { entity: 'button.s', end: { type: 'press' } }]) {
    const out = M.planToSchedules({ devices: [{ entity: a.entity, start: a.end, end: a.end }], schedules: [], days: week(() => [{ s: 60, e: 120 }]) });
    assert.strictEqual(slotStr(out[0]), '01:00:00-02:00:00,02:00:00');
  }
});

// 10. mini rules
const rulePlan = (rule, extra) => Object.assign({ devices: devX(), schedules: [], days: week(() => []), rule: Object.assign({ sensor: 'sensor.t', on: '3', off: '5', from: null, to: null }, rule) }, extra);
const ruleItems = (out) => out.map((g, i) => Object.assign(item('q' + i, g.weekdays, g.timeslots, ['sbc-q', g.role]), { start_date: g.start_date || null }));
const cnd = (g) => { const c = (g.timeslots[0].conditions || [])[0]; return c ? c.match_type + ' ' + c.value : ''; };

ok('rule: heating, all day', () => {
  const out = M.planToSchedules(rulePlan());
  const c = (match_type, value) => ({ conditions: [{ entity_id: 'sensor.t', attribute: 'state', match_type, value }], condition_type: 'and', track_conditions: true });
  assert.deepStrictEqual(J(out), [
    { weekdays: ['daily'], role: 'sbc_rule_off', timeslots: [Object.assign({ start: '00:00:00', stop: '00:00:00' }, c('above', '5'), { actions: [off('switch.x')] })] },
    { weekdays: ['daily'], role: 'sbc_rule_on', timeslots: [Object.assign({ start: '00:00:00', stop: '00:00:00' }, c('below', '3'), { actions: [on('switch.x')] })] },
  ]);
  const [p] = M.buildPlans(ruleItems(out));
  assert.strictEqual(p.readonly, null); assert.ok(!p.incomplete);
  assert.deepStrictEqual(J(p.rule), { sensor: 'sensor.t', on: '3', off: '5', from: null, to: null });
  assert.deepStrictEqual(J(p.devices), devX());
  assert.deepStrictEqual(J(M.planToSchedules(p)), J(out));
});

ok('rule: cooling, negative and decimal values stay text', () => {
  assert.deepStrictEqual(J(M.planToSchedules(rulePlan({ on: '26.5', off: '24' })).map(cnd)), ['below 24', 'above 26.5']);
  assert.deepStrictEqual(J(M.planToSchedules(rulePlan({ on: '-5.0', off: '0' })).map(cnd)), ['above 0', 'below -5']);
  const out = M.planToSchedules(rulePlan({ on: '26.5', off: '24' }));
  assert.ok(out.every((g) => typeof g.timeslots[0].conditions[0].value === 'string'));
  assert.deepStrictEqual(J(M.planToSchedules(M.buildPlans(ruleItems(out))[0])), J(out));
});

ok('rule: time window switches off at its end', () => {
  for (const [from, to, a, b] of [[1320, 360, '22:00:00-06:00:00', '06:00:00-21:59:59'], [480, 1080, '08:00:00-18:00:00', '18:00:00-07:59:59'], [1200, 1440, '20:00:00-00:00:00', '00:00:00-19:59:59'], [0, 360, '00:00:00-06:00:00', '06:00:00-23:59:59']]) {
    const out = M.planToSchedules(rulePlan({ from, to }));
    assert.deepStrictEqual(J(out.map((g) => g.role + ' ' + slotStr(g))), ['sbc_rule_off ' + a, 'sbc_rule_end ' + b, 'sbc_rule_on ' + a]);
    assert.deepStrictEqual(J(out[1].timeslots[0].actions), [off('switch.x')]);
    const [p] = M.buildPlans(ruleItems(out));
    assert.strictEqual(p.readonly, null); assert.ok(!p.incomplete);
    assert.deepStrictEqual([p.rule.from, p.rule.to], [from, to]);
    assert.deepStrictEqual(J(M.planToSchedules(p)), J(out));
  }
});

ok('rule: pause, incomplete and foreign changes', () => {
  const out = M.planToSchedules(rulePlan({ from: 480, to: 1080 }, { pause: '2027-01-05' }));
  assert.ok(out.every((g) => g.start_date === '2027-01-05'));
  const items = ruleItems(out);
  assert.strictEqual(M.buildPlans(items, '2026-12-28')[0].pause, '2027-01-05');
  assert.strictEqual(M.buildPlans(items, '2027-01-05')[0].pause, null);
  for (let i = 0; i < 3; i++) assert.strictEqual(M.buildPlans(items.filter((_, k) => k !== i))[0].incomplete, true);
  const x = J(items); x[2].timeslots[0].conditions[0].match_type = 'above';
  assert.strictEqual(M.buildPlans(x)[0].readonly, 'ro_cond');
});

ok('rule: validation', () => {
  const v = (r, e) => M.validatePlan(rulePlan(r, e));
  assert.strictEqual(v(), null);
  assert.strictEqual(v({ on: '0', off: '1' }), null);
  assert.strictEqual(v({ sensor: '' }), 'err_rule_sensor');
  for (const r of [{ on: '' }, { off: 'abc' }, { on: '5', off: '5.0' }]) assert.strictEqual(v(r), 'err_rule_values');
  for (const r of [{ from: 60, to: 60 }, { from: 0, to: 1440 }, { from: 60 }]) assert.strictEqual(v(r), 'err_rule_time');
  assert.strictEqual(v({}, { devices: [{ entity: 'switch.x', start: { type: 'on' }, end: null }] }), 'err_rule_devices');
  assert.strictEqual(v({}, { devices: [...devX(), { entity: 'script.s', start: { type: 'run' }, end: null }] }), 'err_rule_oneshot');
});

// 11. real data from the user's HA (optional)
ok('switching times at least 2 minutes apart', () => {
  const p = (bars) => M.validatePlan({ days: [bars, [], [], [], [], [], []], devices: [{ entity: 'switch.x', start: { type: 'on' }, end: { type: 'off' } }] });
  assert.strictEqual(p([{ s: 420, e: 421 }]), 'err_gap');
  assert.strictEqual(p([{ s: 420, e: 480 }, { s: 481, e: 500 }]), 'err_gap');
  assert.strictEqual(p([{ s: 420, e: 421, pt: true }, { s: 421, e: 422, pt: true }]), 'err_gap');
  assert.strictEqual(p([{ s: 420, e: 421, pt: true }, { s: 422, e: 480 }, { s: 480, e: 482 }]), null);
});

// 12. tap on a bar: skip the current or next run
ok('nextFrom / stoppedActions', () => {
  const all = [0, 1, 2, 3, 4, 5, 6];
  const tue = (h, m) => new Date(2026, 11, 29, h, m); // Tuesday
  const bar = { s: 600, e: 660 };
  assert.strictEqual(M.nextFrom(all, bar, tue(9, 0)), '2026-12-30'); // later today
  assert.strictEqual(M.nextFrom(all, bar, tue(10, 30)), '2026-12-30'); // running
  assert.strictEqual(M.nextFrom(all, bar, tue(11, 0)), '2026-12-31'); // over: tomorrow is skipped
  assert.strictEqual(M.nextFrom([1], bar, tue(12, 0)), '2027-01-06'); // only Tuesdays
  assert.strictEqual(M.nextFrom([5, 6], bar, tue(9, 0)), '2027-01-03');
  assert.strictEqual(M.nextFrom(all, { s: 600, e: 601, pt: true }, tue(10, 0)), '2026-12-31'); // point has run
  const mk = (x, extra) => Object.assign({ devices: devX(), schedules: [], pause: null, days: week(() => [Object.assign({}, bar, x)]) }, extra);
  const st = (o, n, t) => J(M.stoppedActions(o, n, t)).map((a) => a.service);
  const skip = { from: '2026-12-30' };
  assert.deepStrictEqual(st(mk(), mk(skip), tue(10, 30)), ['switch.turn_off']);
  assert.deepStrictEqual(st(mk(), mk({ from: '2099-12-31' }), tue(10, 30)), ['switch.turn_off']);
  assert.deepStrictEqual(st(mk(), mk(skip), tue(9, 0)), []); // not running
  assert.deepStrictEqual(st(mk(), mk(skip), tue(11, 0)), []);
  assert.deepStrictEqual(st(mk(), mk(), tue(10, 30)), []); // not skipped
  assert.deepStrictEqual(st(mk(skip), mk(skip), tue(10, 30)), []); // was skipped before
  assert.deepStrictEqual(st(mk({}, { pause: '2027-01-05' }), mk(skip), tue(10, 30)), []); // plan was paused
  assert.deepStrictEqual(st(null, mk(skip), tue(10, 30)), []);
  const own = { custom: { start: [on('switch.y')], end: [off('switch.y')] } };
  assert.strictEqual(M.stoppedActions(mk(own), mk(Object.assign({}, skip, own)), tue(10, 30))[0].entity_id, 'switch.y');
});

// 13. start actions depend on a state
const depPlan = (x) => Object.assign({ schedules: [], pause: null, readonly: null, days: week(() => [{ s: 420, e: 660 }, { s: 960, e: 1080 }]),
  devices: [{ entity: 'cover.c', start: { type: 'position', value: 20 }, end: { type: 'close' } }],
  dep: { entity: 'input_select.l', cases: [['Full', 65], ['Medium', 80]].map(([value, p]) => ({ value, devices: [{ entity: 'cover.c', start: { type: 'position', value: p } }] })) } }, x);
const TAG = 'sbc-dep1';
const depItems = (p) => M.planToSchedules(p).map((g, i) => Object.assign(item('d' + i, g.weekdays, J(g.timeslots), [TAG, ...(g.bar ? ['sbc_bar'] : []), ...(g.dep ? ['sbc_dep'] : []), ...(g.night ? [g.night] : [])]), g.start_date ? { start_date: g.start_date } : {}));
const depRead = (items) => { const ps = M.buildPlans(items, '2026-12-29'); assert.strictEqual(ps.length, 1); return ps[0]; };
const depSame = (p, q) => {
  assert.strictEqual(q.readonly, null);
  assert.deepStrictEqual(J(q.days), J(p.days));
  assert.deepStrictEqual(J(q.dep), J(p.dep));
  assert.deepStrictEqual(J(q.devices), J(p.devices));
  assert.deepStrictEqual(J(M.planToSchedules(q)), J(M.planToSchedules(p)));
};
ok('dep: format and roundtrip', () => {
  const p = depPlan();
  assert.strictEqual(M.validatePlan(p), null);
  const out = M.planToSchedules(p);
  assert.deepStrictEqual(J(out.map((g) => [!!g.dep, g.timeslots.length, (g.timeslots[0].conditions || []).map((c) => c.match_type + ' ' + c.value).join('+'), g.timeslots[0].actions[0].service_data.position || 0])),
    [[false, 2, '', 0], [true, 2, 'is Full', 65], [true, 2, 'is Medium', 80], [true, 2, 'not Full+not Medium', 20]]);
  assert.ok(out.slice(1).every((g) => g.timeslots.every((s) => s.track_conditions && s.condition_type === 'and' && !('dep' in s))));
  depSame(p, depRead(depItems(p)));
});
ok('dep: only if, no end, points, midnight', () => {
  const only = { entity: 'person.a', cases: [{ value: 'home', devices: [{ entity: 'cover.c', start: { type: 'open' } }] }] };
  const dv = (end) => [{ entity: 'cover.c', start: null, end }];
  const a = depPlan({ dep: only, devices: dv({ type: 'close' }) });
  assert.strictEqual(M.planToSchedules(a).length, 2);
  depSame(a, depRead(depItems(a)));
  const b = depPlan({ dep: only, devices: dv(null) });
  assert.strictEqual(M.planToSchedules(b).length, 1);
  depSame(b, depRead(depItems(b)));
  const c = depPlan({ devices: dv(null), days: week(() => [{ s: 420, e: 421, pt: true }]) });
  depSame(c, depRead(depItems(c)));
  const d = depPlan({ days: week((i) => (i < 5 ? [{ s: 420, e: 480 }, { s: 480, e: 540 }, { s: 1200, e: 1440 }] : [{ s: 0, e: 600 }])) });
  depSame(d, depRead(depItems(d)));
  const e = depPlan({ days: week(() => [{ s: 420, e: 1440 }]) });
  assert.strictEqual(M.planToSchedules(e)[1].timeslots[0].start, '06:58:00'); // guard before the bar
  depSame(e, depRead(depItems(e)));
});
ok('dep: own bar actions, skipped bar, pause', () => {
  const own = { start: [on('switch.y')], end: [off('switch.y')] };
  const p = depPlan({ days: week(() => [{ s: 420, e: 660 }, { s: 960, e: 1080, custom: own }]) });
  assert.ok(M.planToSchedules(p).filter((g) => g.dep).every((g) => g.timeslots.length === 2 && g.timeslots[1].conditions.length === 2 && !g.timeslots[1].track_conditions)); // bar + guard
  depSame(p, depRead(depItems(p)));
  const q = depPlan({ days: week(() => [{ s: 420, e: 660, from: '2026-12-30' }, { s: 960, e: 1080 }]) });
  assert.strictEqual(M.planToSchedules(q).filter((g) => g.start_date === '2026-12-30').length, 4);
  depSame(q, depRead(depItems(q)));
  const r = depPlan({ pause: '2027-01-05' });
  assert.ok(M.planToSchedules(r).every((g) => g.start_date === '2027-01-05'));
  assert.strictEqual(depRead(depItems(r)).pause, '2027-01-05');
  const st = M.stoppedActions(depPlan(), q, new Date(2026, 11, 29, 8, 0));
  assert.deepStrictEqual(J(st).map((a) => a.service), ['cover.close_cover']);
});
ok('dep: validation, one-shot, foreign conditions', () => {
  assert.strictEqual(M.validatePlan(depPlan({ dep: { entity: '', cases: [] } })), 'err_dep');
  assert.strictEqual(M.validatePlan(depPlan({ dep: { entity: 'person.a', cases: [{ value: 'home', devices: [{ entity: 'cover.c', start: null }] }] } })), 'err_dep');
  assert.strictEqual(M.validatePlan(depPlan({ days: week(() => [{ s: 1, e: 9, custom: { start: [on('switch.y')], end: [] } }]) })), 'err_dep_own');
  const sc = depPlan({ devices: [{ entity: 'script.s', start: null, end: null }], dep: { entity: 'person.a', cases: [{ value: 'home', devices: [{ entity: 'script.s', start: { type: 'run' } }] }] } });
  const o = M.planToSchedules(sc);
  assert.strictEqual(o.length, 1);
  assert.strictEqual(o[0].timeslots[0].track_conditions, false);
  const bad = (fn) => { const it = depItems(depPlan()); fn(it); return depRead(it).readonly; };
  assert.strictEqual(bad((it) => { it[1].timeslots[0].conditions[0].match_type = 'above'; }), 'ro_cond');
  assert.strictEqual(bad((it) => { it[1].timeslots[0].conditions[0].entity_id = 'sensor.z'; }), 'ro_cond');
  assert.strictEqual(bad((it) => { it[3].timeslots[0].condition_type = 'or'; }), 'ro_cond');
  assert.strictEqual(bad((it) => { it[1].tags = [TAG]; }) || 'editable', 'ro_overlap');
});
// 14. end actions depend on a state too
const pos = (value) => ({ type: 'position', value });
const endPlan = (x, flags) => depPlan(Object.assign({ devices: [{ entity: 'cover.c', start: pos(20), end: { type: 'close' } }],
  dep: Object.assign({ entity: 'input_select.l', cases: [['Full', 65, 5], ['Medium', 80, 10]].map(([value, a, b]) => ({ value, devices: [{ entity: 'cover.c', start: pos(a), end: pos(b) }] })) }, flags || { end: true }) }, x));
// only the end depends on the state
const endOnly = (x) => endPlan(Object.assign({ dep: { entity: 'input_select.l', cases: [['Full', 5], ['Medium', 10]].map(([value, b]) => ({ value, devices: [{ entity: 'cover.c', start: null, end: pos(b) }] })), start: false, end: true } }, x));
const isG = (s) => (s.conditions || []).length === 2 && s.conditions[0].match_type === 'is' && s.conditions[1].match_type === 'not';
const depSlots = (p) => M.planToSchedules(p).map((g) => [g.dep ? g.timeslots.find((s) => !isG(s)).conditions.map((c) => c.match_type + ' ' + c.value).join('+') : '', ...g.timeslots.map((s) => (isG(s) ? 'guard ' : '') + s.start.slice(0, 5) + '-' + (s.stop || '') + (isG(s) ? '' : ' ' + (s.actions[0].service_data.position == null ? s.actions[0].service.split('.')[1] : s.actions[0].service_data.position)))]);
ok('dep end: both phases, format and roundtrip', () => {
  const p = endPlan();
  assert.strictEqual(M.validatePlan(p), null);
  const two = (c, a, b) => [c, `07:00-11:00:00 ${a}`, `11:00-15:59:59 ${b}`, `16:00-18:00:00 ${a}`, `18:00-06:59:59 ${b}`];
  assert.deepStrictEqual(J(depSlots(p)), [two('is Full', 65, 5), two('is Medium', 80, 10), two('not Full+not Medium', 20, 'close_cover')]);
  assert.ok(M.planToSchedules(p).every((g) => g.timeslots.every((s) => s.track_conditions && s.conditions.length && !('dep' in s))));
  depSame(p, depRead(depItems(p)));
});
ok('dep end: only the end depends', () => {
  const p = endOnly();
  assert.strictEqual(M.validatePlan(p), null);
  assert.deepStrictEqual(J(depSlots(p)), [['', '07:00-11:00:00 20', '16:00-18:00:00 20'], ...[['is Full', 5], ['is Medium', 10], ['not Full+not Medium', 'close_cover']].map(([c, a]) => [c, `11:00-15:59:59 ${a}`, `18:00-06:59:59 ${a}`])]);
  depSame(p, depRead(depItems(p)));
  // "only if": no action for the other states
  const q = endOnly({ devices: [{ entity: 'cover.c', start: pos(20), end: null }] });
  assert.strictEqual(M.planToSchedules(q).length, 3);
  depSame(q, depRead(depItems(q)));
});
ok('dep end: a value with only a start or only an end action, several devices', () => {
  const row = (entity, start, end) => ({ entity, start, end });
  const p = endPlan({ devices: [row('cover.c', null, null), row('switch.s', null, null)], dep: { entity: 'input_select.l', cases: [
    { value: 'A', devices: [row('cover.c', pos(1), null), row('switch.s', { type: 'on' }, { type: 'off' })] },
    { value: 'B', devices: [row('cover.c', null, pos(2)), row('switch.s', null, null)] }], end: true } });
  const q = depRead(depItems(p));
  assert.strictEqual(q.readonly, null);
  assert.deepStrictEqual(J(M.planToSchedules(q)), J(M.planToSchedules(p)));
  assert.deepStrictEqual(J(q.dep.cases[1].devices), [row('cover.c', null, pos(2))]);
  assert.strictEqual(M.validatePlan(p), null);
});
ok('dep end: single slots get a guard, also in the schedule without condition', () => {
  const one = week(() => [{ s: 420, e: 660 }]);
  assert.deepStrictEqual(J(depSlots(endOnly({ days: one }))[0]), ['', '07:00-11:00:00 20', 'guard 11:00-11:01:00']);
  assert.deepStrictEqual(J(depSlots(endOnly({ days: one }))[1]), ['is Full', 'guard 10:58-10:59:00', '11:00-06:59:59 5']);
  assert.deepStrictEqual(J(depSlots(depPlan({ days: one }))[0]), ['', 'guard 10:58-10:59:00', '11:00-06:59:59 close_cover']);
  assert.deepStrictEqual(J(depSlots(endOnly({ days: week(() => [{ s: 420, e: 1440 }]) }))[1]), ['is Full', '00:00-06:59:59 5', 'guard 07:00-07:01:00']);
  for (const days of [one, week(() => [{ s: 420, e: 1440 }]), week(() => [{ s: 0, e: 600 }]), week((i) => (i < 5 ? [{ s: 420, e: 480 }, { s: 480, e: 540 }, { s: 1200, e: 1440 }] : [{ s: 0, e: 600 }])), week((i) => (i === 2 ? [{ s: 60, e: 120 }] : []))]) {
    for (const hold of [true, false]) for (const mk of [endPlan, endOnly, depPlan]) {
      const p = mk({ days, hold });
      const it = depItems(p);
      if (!hold) for (const x of it) x.tags.push('sbc_nohold');
      const q = depRead(it);
      depSame(p, q);
      assert.ok(M.planToSchedules(p).every((g) => g.timeslots.length > 1 || g.timeslots[0].start === '00:00:00'));
    }
  }
});
ok('dep end: points, own actions, skipped bars, pause', () => {
  const own = { start: [on('switch.y')], end: [off('switch.y')] };
  for (const mk of [endPlan, endOnly]) {
    for (const days of [week(() => [{ s: 420, e: 660 }, { s: 960, e: 1080, custom: own }]), week(() => [{ s: 300, e: 301, pt: true }, { s: 420, e: 660 }]),
      week(() => [{ s: 420, e: 660 }, { s: 960, e: 1080, custom: { start: own.start, end: [] } }]),
      week(() => [{ s: 420, e: 660, from: '2026-12-30' }, { s: 960, e: 1080 }]), week(() => [{ s: 420, e: 660 }, { s: 660, e: 720, from: '2099-12-31' }])]) {
      const p = mk({ days });
      assert.strictEqual(M.validatePlan(p), null);
      depSame(p, depRead(depItems(p)));
    }
    assert.strictEqual(depRead(depItems(mk({ pause: '2027-01-05' }))).pause, '2027-01-05');
  }
  // same start as the plan, but no end action
  const p = endOnly({ days: week(() => [{ s: 420, e: 660 }, { s: 960, e: 1080, custom: { start: [{ service: 'cover.set_cover_position', entity_id: 'cover.c', service_data: { position: 20 } }], end: [] } }]) });
  depSame(p, depRead(depItems(p)));
});
ok('dep end: catching up off and one-shot = state at the end time only', () => {
  const ends = (p) => M.planToSchedules(p).filter((g) => g.dep).flatMap((g) => g.timeslots).filter((s) => !isG(s) && (!s.stop || /59$/.test(s.stop)));
  assert.ok(ends(endPlan()).every((s) => s.stop && s.track_conditions));
  assert.ok(ends(endPlan({ hold: false })).length === 6 && ends(endPlan({ hold: false })).every((s) => !s.stop && !s.track_conditions));
  const row = { entity: 'script.s', start: null, end: { type: 'run' } };
  const p = endPlan({ devices: [{ entity: 'cover.c', start: null, end: null }, { entity: 'script.s', start: null, end: null }] });
  p.dep.cases[0].devices.push(row);
  p.dep.cases[1].devices.push(Object.assign({}, row, { end: null }));
  assert.deepStrictEqual(J(ends(p).map((s) => !!s.track_conditions)), [false, false, true, true]);
  const q = depRead(depItems(p));
  assert.strictEqual(q.readonly, null);
  assert.deepStrictEqual(J(M.planToSchedules(q)), J(M.planToSchedules(p)));
});
ok('dep end: validation, skipping a running bar, foreign changes', () => {
  const none = endPlan();
  for (const k of none.dep.cases) k.devices[0].end = null;
  assert.strictEqual(M.validatePlan(none), 'err_dep');
  assert.strictEqual(M.validatePlan(endOnly({ devices: [{ entity: 'cover.c', start: null, end: null }] })), 'err_no_devices');
  assert.strictEqual(M.validatePlan(endOnly({ days: week(() => [{ s: 420, e: 421, pt: true }]) })), 'err_dep_end');
  assert.strictEqual(M.validatePlan(endOnly({ days: week(() => [{ s: 0, e: 1440 }]) })), 'err_dep_end');
  const skip = week(() => [{ s: 420, e: 660, from: '2026-12-30' }, { s: 960, e: 1080 }]);
  const stop = (state) => J(M.stoppedActions(endPlan(), endPlan({ days: skip }), new Date(2026, 11, 29, 8, 0), state)).map((a) => a.service_data.position == null ? a.service : a.service_data.position);
  assert.deepStrictEqual([stop('full'), stop('Medium'), stop('Other'), stop('unavailable'), stop(undefined)], [[5], [10], ['cover.close_cover'], [], []]);
  const bad = (fn) => { const it = depItems(endOnly()); fn(it); return depRead(it).readonly; };
  assert.strictEqual(bad((it) => { it[0].timeslots.push({ start: '11:00:00', stop: '15:59:59', actions: [off('switch.y')], conditions: [] }); }), 'ro_cond');
  assert.strictEqual(bad((it) => { it[2].timeslots[0].conditions[0].entity_id = 'person.z'; }), 'ro_cond');
});
// schedules for a simulation with the real Scheduler Component
if (process.env.DEP_OUT) {
  const only = depPlan({ devices: [{ entity: 'cover.c', start: null, end: { type: 'close' } }] });
  fs.writeFileSync(process.env.DEP_OUT, JSON.stringify({ all: M.planToSchedules(depPlan()), only: M.planToSchedules(only),
    one: M.planToSchedules(depPlan({ days: week(() => [{ s: 420, e: 660 }]) })), late: M.planToSchedules(depPlan({ days: week(() => [{ s: 420, e: 1440 }]) })),
    rule: M.planToSchedules(rulePlan({ from: 1320, to: 360 })),
    eboth: M.planToSchedules(endPlan()), eonly: M.planToSchedules(endOnly()), enohold: M.planToSchedules(endPlan({ hold: false })),
    eone: M.planToSchedules(endPlan({ days: week(() => [{ s: 420, e: 660 }]) })), eoone: M.planToSchedules(endOnly({ days: week(() => [{ s: 420, e: 660 }]) })),
    elate: M.planToSchedules(endOnly({ days: week(() => [{ s: 420, e: 1440 }]) })), eif: M.planToSchedules(endOnly({ devices: [{ entity: 'cover.c', start: pos(20), end: null }] })) }));
}

const f = process.argv[2];
if (f && fs.existsSync(f)) {
  const items = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
  ok('real data', () => {
    const plans = M.buildPlans(items);
    for (const p of plans) {
      assert.strictEqual(p.readonly, null);
      const out = M.planToSchedules(p);
      const [q] = M.buildPlans(out.map((g, i) => item('r' + i, g.weekdays, g.timeslots, ['sbc-r'])));
      assert.deepStrictEqual(J(q.days), J(p.days), 'days survive roundtrip');
      assert.deepStrictEqual(J(q.devices).map((d) => d.entity).sort(), J(p.devices).map((d) => d.entity).sort());
      console.log('   ', p.key, M.detectMode(p.days), JSON.stringify(p.days[0]), p.devices.map((d) => d.entity.split('.')[1] + ':' + (d.start && d.start.type) + '/' + (d.end && d.end.type)).join(' '));
    }
  });
}
// 12. bars over midnight (e > 1440)
// 2026-12-30 is a Wednesday
const nightItems = (out, today) => out.map((g, i) => Object.assign(item('m' + i, g.weekdays, g.timeslots, ['sbc-m', ...(g.night ? [g.night] : [])]), { start_date: g.start_date || null }));
const nightPlan = (days, extra) => Object.assign({ devices: devX(), schedules: [], days }, extra);

ok('night: daily = one slot over midnight, roundtrip', () => {
  const out = M.planToSchedules(nightPlan(week(() => [{ s: 1260, e: 1800 }])));
  assert.deepStrictEqual(J(out), [{ weekdays: ['daily'], timeslots: [
    { start: '06:00:00', stop: '20:59:59', actions: [off('switch.x')] },
    { start: '21:00:00', stop: '06:00:00', actions: [on('switch.x')] }] }]);
  const [p] = M.buildPlans(nightItems(out));
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days), week(() => [{ s: 1260, e: 1800 }]));
  assert.deepStrictEqual(J(p.devices), devX());
  assert.deepStrictEqual(J(M.planToSchedules(p)), J(out));
});

ok('night: different days = tag, the end action is on the next day, nothing at midnight', () => {
  const days = week((d) => (d < 5 ? [{ s: 1260, e: 1800 }] : []));
  const out = M.planToSchedules(nightPlan(days));
  for (const g of out) {
    assert.ok(g.timeslots.every((s) => s.to === undefined));
    const starts = g.timeslots.filter((s) => s.actions[0].service === 'switch.turn_on');
    assert.ok(starts.every((s) => s.start === '21:00:00' && s.stop === '00:00:00'));
    assert.strictEqual(g.night, starts.length ? 'sbc_to_0600' : undefined);
    assert.ok(g.timeslots.filter((s) => s.actions[0].service === 'switch.turn_off').every((s) => s.start !== '00:00:00' || g.weekdays.includes('sun')));
  }
  const [p] = M.buildPlans(nightItems(out));
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days), days);
  assert.deepStrictEqual(J(M.planToSchedules(p)), J(out));
});

ok('night: Sunday to Monday, other bars, several ends in one plan', () => {
  const days = week((d) => (d === 6 ? [{ s: 1320, e: 1500 }] : d === 0 ? [{ s: 60, e: 120 }, { s: 1380, e: 1740 }] : [{ s: 600, e: 660 }]));
  const [p] = M.buildPlans(nightItems(M.planToSchedules(nightPlan(days))));
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days), days);
  assert.strictEqual(M.validatePlan(p), null);
});

ok('night: only the two bars of an old plan stay two bars', () => {
  const days = week(() => [{ s: 0, e: 360 }, { s: 1260, e: 1440 }]);
  const [p] = M.buildPlans(nightItems(M.planToSchedules(nightPlan(days))));
  assert.deepStrictEqual(J(p.days), days);
});

ok('night: overlap with the next day, switching times too close', () => {
  const v = (days) => M.validatePlan(nightPlan(days));
  assert.strictEqual(v(week(() => [{ s: 1260, e: 1800 }])), null);
  assert.strictEqual(v(week(() => [{ s: 300, e: 400 }, { s: 1260, e: 1800 }])), 'err_night');
  assert.strictEqual(v(week(() => [{ s: 361, e: 400 }, { s: 1260, e: 1800 }])), 'err_gap');
  assert.strictEqual(v(week(() => [{ s: 360, e: 400 }, { s: 1260, e: 1800 }])), null);
});

ok('night: skipping the running and the next run', () => {
  const all = [0, 1, 2, 3, 4, 5, 6];
  const b = { s: 1260, e: 1800 };
  const night = new Date(2026, 11, 30, 3, 0); const day = new Date(2026, 11, 30, 12, 0); const eve = new Date(2026, 11, 30, 22, 0);
  assert.strictEqual(M.nextFrom(all, b, night), '2026-12-30');
  assert.strictEqual(M.nextFrom(all, b, day), '2026-12-31');
  assert.strictEqual(M.nextFrom(all, b, eve), '2026-12-31');
  assert.strictEqual(M.nextFrom([2], b, night), '2026-12-31');
  const mk = (from) => nightPlan(week(() => [Object.assign({ s: 1260, e: 1800 }, from ? { from } : {})]));
  const count = (o, p, now) => M.stoppedActions(o, p, now).length;
  assert.strictEqual(count(mk(), mk('2026-12-30'), night), 1);
  assert.strictEqual(count(mk(), mk('2026-12-31'), eve), 1);
  assert.strictEqual(count(mk(), mk('2026-12-31'), day), 0);
  assert.strictEqual(count(mk('2026-12-30'), mk('2026-12-31'), night), 0);
  // start date of today: only means something until the end of the night
  const items = nightItems(M.planToSchedules(mk())).map((x) => Object.assign(x, { start_date: '2026-12-30', tags: [...x.tags, 'sbc_bar'] }));
  const from = (m) => M.buildPlans(items, '2026-12-30', m)[0].days[0][0].from;
  assert.strictEqual(from(180), '2026-12-30');
  assert.strictEqual(from(360), undefined);
});

ok('night: depends on a state, points next to it', () => {
  const days = week(() => [{ s: 720, e: 721, pt: true }, { s: 1260, e: 1800 }]);
  const out = M.planToSchedules(nightPlan(days));
  const [p] = M.buildPlans(nightItems(out));
  assert.strictEqual(p.readonly, null);
  assert.deepStrictEqual(J(p.days), days);
  for (const ds of [week(() => [{ s: 1260, e: 1800 }]), week((d) => (d < 5 ? [{ s: 1260, e: 1800 }] : []))]) {
    const plan = depPlan({ days: ds });
    const q = depRead(depItems(plan));
    assert.strictEqual(q.readonly, null);
    assert.deepStrictEqual(J(q.days), ds);
  }
});

ok('gap of 2 minutes across midnight', () => {
  const v = (f) => M.validatePlan(nightPlan(week(f)));
  assert.strictEqual(v(() => [{ s: 1, e: 60 }, { s: 1200, e: 1440 }]), 'err_gap');
  assert.strictEqual(v(() => [{ s: 0, e: 1439 }]), 'err_gap');
  assert.strictEqual(v(() => [{ s: 0, e: 60 }, { s: 1439, e: 1440, pt: true }]), 'err_gap');
  assert.strictEqual(v((d) => (d === 6 ? [{ s: 1200, e: 1439 }] : d === 0 ? [{ s: 0, e: 60 }] : [])), 'err_gap');
  assert.strictEqual(v((d) => (d === 6 ? [{ s: 1200, e: 1439 }] : d === 1 ? [{ s: 0, e: 60 }] : [])), null);
  assert.strictEqual(v(() => [{ s: 0, e: 1438 }]), null);
  assert.strictEqual(v(() => [{ s: 2, e: 60 }, { s: 1200, e: 1440 }]), null);
  assert.strictEqual(v(() => [{ s: 0, e: 360 }, { s: 1260, e: 1440 }]), null);
  assert.strictEqual(v(() => [{ s: 0, e: 1440 }]), null);
});

ok('night: start actions after midnight with unequal days', () => {
  // Wednesday 2026-12-30, the bar has started on Tuesday
  const at = (h, m) => new Date(2026, 11, 30, h, m || 0);
  const tue = (x) => week((d) => (d === 1 ? [Object.assign({ s: 1260, e: 1800 }, x)] : []));
  const run = (p, now, state) => J(M.nightStarts(p, now, state)).map((a) => a.service);
  assert.deepStrictEqual(run(nightPlan(tue()), at(3)), ['switch.turn_on']);
  assert.deepStrictEqual(run(nightPlan(tue()), at(5, 59)), ['switch.turn_on']);
  assert.deepStrictEqual(run(nightPlan(tue()), at(6)), []);
  assert.deepStrictEqual(run(nightPlan(tue()), at(22)), []);
  assert.deepStrictEqual(run(nightPlan(tue()), new Date(2026, 11, 29, 22, 0)), []);
  assert.deepStrictEqual(run(nightPlan(tue()), new Date(2026, 11, 31, 3, 0)), []);
  // equal days: the scheduler does it
  assert.deepStrictEqual(run(nightPlan(week(() => [{ s: 1260, e: 1800 }])), at(3)), []);
  // skipped or paused nights, a bar that only ends at midnight
  assert.deepStrictEqual(run(nightPlan(tue({ from: '2026-12-30' })), at(3)), []);
  assert.deepStrictEqual(run(nightPlan(tue({ from: '2026-12-29' })), at(3)), ['switch.turn_on']);
  assert.deepStrictEqual(run(Object.assign(nightPlan(tue()), { pause: '2026-12-30' }), at(3)), []);
  assert.deepStrictEqual(run(nightPlan(tue({ e: 1440 })), at(0)), []);
  // own actions of the bar, actions by state
  assert.strictEqual(M.nightStarts(nightPlan(tue({ custom: { start: [on('switch.own')], end: [off('switch.own')] } })), at(3))[0].entity_id, 'switch.own');
  const dep = depPlan({ days: tue() });
  const first = dep.dep.cases[0];
  const acts = (state) => J(M.nightStarts(dep, at(3), state));
  assert.deepStrictEqual(acts(first.value).map((a) => a.entity_id), first.devices.map((d) => d.entity));
  assert.deepStrictEqual(acts('something else').map((a) => a.entity_id), dep.devices.filter((d) => d.start).map((d) => d.entity));
  assert.deepStrictEqual(acts('unavailable'), []);
  assert.deepStrictEqual(acts(undefined), []);
});

console.log(`${n} tests passed`);
