/*
 * Schedule Bars Card – a week schedule card with draggable bars
 * for the Home Assistant Scheduler Component (nielsfaber/scheduler-component).
 * https://github.com/SkaFUU/schedule-bars-card
 * MIT License – Michael Thallmayer (MT-Automation)
 */
(() => {
  'use strict';

  const VERSION = '0.12.1';
  const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const TAG_PREFIX = 'sbc-';
  // schedules holding single bars with an own start date (skipped once / switched off)
  const BAR_TAG = 'sbc_bar';
  const OFF_DATE = '2099-12-31';
  // End actions are stored as a "hold" slot that lasts until the next bar, so that the scheduler
  // catches up when a device was offline. Such a slot is recognized by its stop time ending with
  // :59 seconds (one second before the next bar). Plans with this tag use start-only slots instead.
  const NOHOLD_TAG = 'sbc_nohold';
  // Mini rules (sensor thresholds) consist of one schedule per role, marked with these tags
  const RULE_ON = 'sbc_rule_on';
  const RULE_OFF = 'sbc_rule_off';
  const RULE_END = 'sbc_rule_end';
  const RULE_TAGS = [RULE_OFF, RULE_END, RULE_ON];
  // start / end actions that depend on the state of an entity: one schedule per state, with conditions
  const DEP_TAG = 'sbc_dep';
  // A bar may end on the next day (e > 1440). If all days are the same, its slot runs over midnight. Otherwise the scheduler cannot
  // do that: the slot ends at midnight and this tag + HHMM tells when the bar really ends (the end action is stored on the next day).
  const NIGHT_TAG = 'sbc_to_';
  // After the end of a schedule with a single time slot the scheduler waits 9 more minutes for unavailable devices,
  // so a start action could run after the end action. A second slot that never does anything prevents this.
  const guardSlot = (start, stop, actions, entity_id, value) => ({
    start, stop, actions, condition_type: 'and', track_conditions: false,
    conditions: ['is', 'not'].map((match_type) => ({ entity_id, attribute: 'state', match_type, value })),
  });
  const isGuard = (slot) => {
    const c = slot.conditions || [];
    return c.length === 2 && slot.condition_type === 'and' && c[0].match_type === 'is' && c[1].match_type === 'not'
      && c[0].entity_id === c[1].entity_id && String(c[0].value) === String(c[1].value);
  };
  const isHold = (slot) => /^\d{1,2}:\d{2}:59$/.test(String((slot && slot.stop) || ''));
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const todayStr = () => ymd(new Date());

  // ------------------------------------------------------------------ i18n
  const I18N = {
    de: {
      days: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
      daily: 'Täglich', workdays: 'Mo–Fr', weekend: 'Sa–So',
      mode_daily: 'Täglich', mode_week: 'Mo–Fr / Sa–So', mode_single: 'Jeder Tag',
      new_plan: 'Neuer Plan', edit_plan: 'Plan bearbeiten', name: 'Name', name_ph: 'z. B. Steckdosen Wohnzimmer',
      devices: 'Geräte & Aktionen', device: 'Gerät', at_start: 'Beim Start', at_end: 'Beim Ende',
      add_device: 'Gerät hinzufügen …', no_match: 'Kein passendes Gerät', save: 'Speichern', cancel: 'Abbrechen', delete_plan: 'Plan löschen',
      delete_bar: 'Balken löschen', copy_day: 'Diesen Tag auf alle Tage kopieren', from: 'Von', to: 'Bis',
      hint: 'Ziehen zum Anlegen · Balken ziehen zum Verschieben · Rand ziehen zum Ändern · Antippen für Details',
      hint_touch: 'Wischen zum Scrollen · kurz halten und ziehen zum Anlegen, Verschieben oder Ändern · Antippen für Details',
      hint_night: 'Über Mitternacht: Balken antippen und bei „Bis“ die Uhrzeit am nächsten Tag eintragen, z. B. 21:00 bis 06:00.',
      to_next: 'Bis (Folgetag)', join: 'Über Mitternacht verbinden',
      err_night: 'Ein Balken über Mitternacht überschneidet sich mit einem Balken am nächsten Tag.',
      none: '—', on: 'Ein', off: 'Aus', open: 'Öffnen', close: 'Schließen', position: 'Position',
      brightness: 'Helligkeit', temperature: 'Temperatur', value: 'Wert', option: 'Option',
      activate: 'Aktivieren', run: 'Ausführen', lock: 'Sperren', unlock: 'Entsperren', press: 'Drücken',
      start: 'Start', end: 'Ende', no_plans: 'Noch keine Pläne. Lege mit „Neuer Plan“ den ersten an.',
      state_now: 'Jetzt', state_target: 'Soll',
      pick_plan: 'Wähle in den Einstellungen der Karte einen Plan aus.', plan_gone: 'Diesen Plan gibt es nicht mehr.',
      err_no_devices: 'Bitte mindestens ein Gerät mit einer Aktion „Beim Start“ wählen.',
      err_no_bars: 'Bitte mindestens einen Balken anlegen.',
      err_time: 'Ungültige Zeit oder Überschneidung mit einem anderen Balken.',
      confirm_delete: 'Plan „{name}“ wirklich löschen?',
      confirm_mode: 'Die Tage sind unterschiedlich. Für die neue Ansicht wird jeweils der erste Tag übernommen. Fortfahren?',
      confirm_empty: 'Der Plan hat keine Balken mehr. Plan löschen?',
      confirm_discard: 'Änderungen verwerfen?',
      kind_range: 'Zeitraum', kind_point: 'Zeitpunkt', at: 'Um', own_actions: 'Eigene Aktionen für diesen Balken',
      own_hint: 'Gilt nur für diesen Balken (an allen Tagen dieser Spalte). Für alle anderen gilt „Geräte & Aktionen“.',
      readonly: 'Dieser Plan kann hier nicht bearbeitet werden ({reason}). Bitte mit der Scheduler Card bearbeiten.',
      ro_time: 'Zeiten mit Sonnenstand', ro_cond: 'Bedingungen', ro_overlap: 'überschneidende Tage',
      saving: 'Speichere …', loading: 'Lade Zeitpläne …',
      not_ready: 'Der Scheduler antwortet gerade nicht. Bitte gleich noch einmal versuchen.',
      no_component: 'Scheduler Component nicht gefunden. Bitte zuerst installieren (HACS → „Scheduler“).',
      paused: 'pausiert', today: 'heute', tomorrow: 'morgen', plan: 'Plan', next: 'nächster Wechsel',
      no_next: 'kein Termin',
      cfg_title: 'Titel', cfg_entities: 'Nur diese Entitäten (leer = alle)', cfg_domains: 'Nur diese Bereiche, z. B. alle Rollläden',
      cfg_tags: 'Tags: nur Pläne mit diesem Tag zeigen, neue Pläne bekommen ihn', cfg_snap: 'Raster beim Ziehen (Minuten)', cfg_show_add: 'Knopf „Neuer Plan“ anzeigen',
      cfg_view: 'Ansicht', view_week: 'Woche', view_compact: 'Kompakt (nur heute)', cfg_plan: 'Nur diesen Plan zeigen',
      cfg_allow_skip: 'Aussetzen erlauben', cfg_show_toggle: 'Ein/Aus-Schalter anzeigen', cfg_show_state: 'Aktuellen Status der Geräte anzeigen', all_plans: 'Alle Pläne',
      skip: 'Aussetzen', skip_today: 'Heute aussetzen', back_on: 'Wieder ab', resume: 'Fortsetzen',
      paused_until: 'ausgesetzt · wieder ab {d}', today_l: 'Heute',
      bar_active: 'Aktiv', bar_once: 'Einmal aussetzen', bar_off: 'Aus', bar_back: 'Ausgesetzt, wieder ab {d}', bar_is_off: 'aus', bar_tap_on: 'wieder aktivieren',
      err_gap: 'Zwischen zwei Schaltzeiten müssen mindestens 2 Minuten liegen.',
      hold: 'Verpasstes Ausschalten nachholen',
      hold_hint: 'War ein Gerät beim Ende nicht erreichbar, wird die Aktion nachgeholt, sobald es wieder da ist. Dafür läuft „Beim Ende“ auch sofort, wenn der Plan außerhalb eines Balkens gespeichert oder eingeschaltet wird.',
      kind_plan: 'Zeitplan', kind_rule: 'Regel', new_rule: 'Neue Regel', edit_rule: 'Regel bearbeiten', delete_rule: 'Regel löschen',
      confirm_delete_rule: 'Regel „{name}“ wirklich löschen?', rule_name_ph: 'z. B. Frostschutz',
      sensor: 'Sensor', add_sensor: 'Sensor wählen …', change: 'Ändern', no_value: 'kein Wert', below: 'unter', above: 'über',
      rule_when: 'Schaltschwellen', rule_on: 'Bei Ein', rule_off: 'Bei Aus',
      rule_window: 'Nur in einem Zeitfenster', rule_window_hint: 'Am Ende des Zeitfensters wird „Bei Aus“ ausgeführt.',
      rule_hint: 'Zwischen den beiden Werten bleibt alles, wie es ist. Beim Speichern und täglich um Mitternacht wird neu geprüft. Wird die Regel ausgeschaltet oder gelöscht, bleiben die Geräte, wie sie gerade sind.',
      rule_incomplete: 'unvollständig, bitte öffnen und neu speichern',
      err_rule_sensor: 'Bitte einen Sensor wählen.',
      err_rule_values: 'Bitte zwei verschiedene Werte für Ein und Aus eingeben.',
      err_rule_time: 'Bitte zwei verschiedene Zeiten für das Zeitfenster eingeben.',
      err_rule_devices: 'Bitte mindestens ein Gerät mit einer Aktion „Bei Ein“ und „Bei Aus“ wählen.',
      dep: '„Beim Start“ abhängig von einem Status', dep_pick: 'Status wählen, z. B. Auswahlliste oder Anwesenheit …', dep_other: 'Sonst (alle anderen Werte)',
      remove: 'Entfernen', dep_short: 'Zum Beispiel je nach Auswahlliste oder Anwesenheit etwas anderes schalten.',
      dep_add: 'Wert hinzufügen …', dep_now: 'jetzt', dep_none: 'keine Aktion',
      dep_hint: 'Die Balken bestimmen, wann geschaltet wird, der Status bestimmt, was. Ändert sich der Status während eines Balkens, wird gleich neu geschaltet. Bei „—“ bleibt das Gerät, wie es ist.',
      dep_end: '„Beim Ende“ abhängig von einem Status',
      dep_end_hint: 'Gilt vom Ende bis zum nächsten Balken: Ändert sich der Status in dieser Zeit, wird gleich neu geschaltet. Ist „Verpasstes Ausschalten nachholen“ aus, zählt nur der Status zur Endzeit. Bei „—“ bleibt das Gerät, wie es ist.',
      err_dep_end: 'Kein Balken löst „Beim Ende“ aus (nur Zeitpunkte, durchgehende Balken oder eigene Aktionen), der Status hätte keine Wirkung.',
      err_dep: 'Bitte einen Status wählen und bei mindestens einem Wert eine Aktion einstellen (für „Beim Start“ und „Beim Ende“, wenn beide davon abhängen).',
      err_dep_own: 'Alle Balken haben eigene Aktionen, der Status hätte keine Wirkung. Bitte „abhängig von“ oder die eigenen Aktionen ausschalten.',
      err_rule_oneshot: 'Skripte, Szenen und Taster können in Regeln nicht verwendet werden.',
    },
    en: {
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      daily: 'Daily', workdays: 'Mon–Fri', weekend: 'Sat–Sun',
      mode_daily: 'Daily', mode_week: 'Mon–Fri / Sat–Sun', mode_single: 'Each day',
      new_plan: 'New plan', edit_plan: 'Edit plan', name: 'Name', name_ph: 'e.g. Living room plugs',
      devices: 'Devices & actions', device: 'Device', at_start: 'At start', at_end: 'At end',
      add_device: 'Add device …', no_match: 'No matching device', save: 'Save', cancel: 'Cancel', delete_plan: 'Delete plan',
      delete_bar: 'Delete bar', copy_day: 'Copy this day to all days', from: 'From', to: 'To',
      hint: 'Drag to create · drag a bar to move · drag an edge to resize · tap for details',
      hint_touch: 'Swipe to scroll · hold and drag to create, move or resize · tap for details',
      hint_night: 'Over midnight: tap a bar and enter the time on the next day at “To”, e.g. 21:00 to 06:00.',
      to_next: 'To (next day)', join: 'Join over midnight',
      err_night: 'A bar over midnight overlaps with a bar on the next day.',
      none: '—', on: 'On', off: 'Off', open: 'Open', close: 'Close', position: 'Position',
      brightness: 'Brightness', temperature: 'Temperature', value: 'Value', option: 'Option',
      activate: 'Activate', run: 'Run', lock: 'Lock', unlock: 'Unlock', press: 'Press',
      start: 'start', end: 'end', no_plans: 'No plans yet. Create the first one with “New plan”.',
      state_now: 'Now', state_target: 'target',
      pick_plan: 'Choose a plan in the settings of this card.', plan_gone: 'This plan no longer exists.',
      err_no_devices: 'Please choose at least one device with an action “At start”.',
      err_no_bars: 'Please create at least one bar.',
      err_time: 'Invalid time or overlap with another bar.',
      confirm_delete: 'Really delete plan “{name}”?',
      confirm_mode: 'The days differ. The new view takes the first day of each group. Continue?',
      confirm_empty: 'The plan has no bars left. Delete the plan?',
      confirm_discard: 'Discard changes?',
      kind_range: 'Time range', kind_point: 'Point in time', at: 'At', own_actions: 'Own actions for this bar',
      own_hint: 'Applies to this bar only (on all days of this column). “Devices & actions” applies to all others.',
      readonly: 'This plan cannot be edited here ({reason}). Please edit it with the Scheduler Card.',
      ro_time: 'sun-based times', ro_cond: 'conditions', ro_overlap: 'overlapping days',
      saving: 'Saving …', loading: 'Loading schedules …',
      not_ready: 'The scheduler is not responding right now. Please try again in a moment.',
      no_component: 'Scheduler Component not found. Please install it first (HACS → “Scheduler”).',
      paused: 'paused', today: 'today', tomorrow: 'tomorrow', plan: 'Plan', next: 'next change',
      no_next: 'nothing scheduled',
      cfg_title: 'Title', cfg_entities: 'Only these entities (empty = all)', cfg_domains: 'Only these domains, e.g. all covers',
      cfg_tags: 'Tags: only show plans with this tag, new plans get it', cfg_snap: 'Snap when dragging (minutes)', cfg_show_add: 'Show “New plan” button',
      cfg_view: 'View', view_week: 'Week', view_compact: 'Compact (today only)', cfg_plan: 'Only show this plan',
      cfg_allow_skip: 'Allow skipping', cfg_show_toggle: 'Show on/off switch', cfg_show_state: 'Show current state of the devices', all_plans: 'All plans',
      skip: 'Skip', skip_today: 'Skip today', back_on: 'Back on', resume: 'Resume',
      paused_until: 'skipped · back on {d}', today_l: 'Today',
      bar_active: 'Active', bar_once: 'Skip once', bar_off: 'Off', bar_back: 'Skipped, back on {d}', bar_is_off: 'off', bar_tap_on: 'activate again',
      err_gap: 'Switching times must be at least 2 minutes apart.',
      hold: 'Catch up on missed end actions',
      hold_hint: 'If a device was unavailable at the end, the action runs as soon as it is back. In return, “At end” also runs right away when the plan is saved or switched on outside of a bar.',
      kind_plan: 'Schedule', kind_rule: 'Rule', new_rule: 'New rule', edit_rule: 'Edit rule', delete_rule: 'Delete rule',
      confirm_delete_rule: 'Really delete rule “{name}”?', rule_name_ph: 'e.g. Frost protection',
      sensor: 'Sensor', add_sensor: 'Choose sensor …', change: 'Change', no_value: 'no value', below: 'below', above: 'above',
      rule_when: 'Thresholds', rule_on: 'When on', rule_off: 'When off',
      rule_window: 'Only in a time window', rule_window_hint: '“When off” runs at the end of the time window.',
      rule_hint: 'Between the two values everything stays as it is. The rule is checked again when it is saved and every day at midnight. If the rule is switched off or deleted, the devices stay as they are.',
      rule_incomplete: 'incomplete, please open and save again',
      err_rule_sensor: 'Please choose a sensor.',
      err_rule_values: 'Please enter two different values for on and off.',
      err_rule_time: 'Please enter two different times for the time window.',
      err_rule_devices: 'Please choose at least one device with an action “When on” and “When off”.',
      dep: '“At start” depends on a state', dep_pick: 'Choose state, e.g. dropdown or presence …', dep_other: 'Otherwise (all other values)',
      remove: 'Remove', dep_short: 'For example a different action per dropdown value or presence.',
      dep_add: 'Add value …', dep_now: 'now', dep_none: 'no action',
      dep_hint: 'The bars decide when, the state decides what. If the state changes during a bar, the matching action runs right away. With “—” the device stays as it is.',
      dep_end: '“At end” depends on a state',
      dep_end_hint: 'Applies from the end until the next bar: if the state changes in this time, the matching action runs right away. If “Catch up on missed end actions” is off, only the state at the end time counts. With “—” the device stays as it is.',
      err_dep_end: 'No bar triggers “At end” (only points in time, adjoining bars or own actions), so the state would have no effect.',
      err_dep: 'Please choose a state and set an action for at least one value (for “At start” and “At end” if both depend on it).',
      err_dep_own: 'All bars have own actions, so the state would have no effect. Please turn off “depends on” or the own actions.',
      err_rule_oneshot: 'Scripts, scenes and buttons cannot be used in rules.',
    },
  };

  // ------------------------------------------------------------------ helpers
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const domainOf = (eid) => (typeof eid === 'string' && eid.includes('.') ? eid.split('.')[0] : '');
  const t2m = (s) => {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(s == null ? '' : s));
    if (!m) return null;
    const v = Number(m[1]) * 60 + Number(m[2]);
    return v <= 1440 ? v : null;
  };
  const m2t = (m) => {
    const v = ((m % 1440) + 1440) % 1440;
    return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}:00`;
  };
  const fmt = (m) => (m === 1440 ? '24:00' : m2t(m).slice(0, 5));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const minuteOf = (d) => d.getHours() * 60 + d.getMinutes();
  /** the run of a bar that starts on day X is skipped if X < from. from = today: only the run since yesterday evening is skipped */
  const isSkipped = (b, now = new Date()) => !!b.from && (b.from > ymd(now) || (b.from === ymd(now) && minuteOf(now) < b.e - 1440));
  /** entity filter: exact ids or patterns like 'cover.*', 'light.kitchen_*' */
  const matchEnt = (patterns, eid) => patterns.some((p) => (String(p).includes('*')
    ? new RegExp('^' + String(p).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(eid)
    : p === eid));
  const filterPatterns = (cfg) => [...asList(cfg.entities), ...asList(cfg.domains).map((d) => `${d}.*`)];
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]).map(String).filter(Boolean);

  // ------------------------------------------------------------------ actions
  const A = (type, service, field, extra) => Object.assign({ type, service, field: field || null }, extra || {});
  const ONOFF = (d) => [A('on', `${d}.turn_on`), A('off', `${d}.turn_off`)];
  const DOMAIN_ACTIONS = {
    light: [A('on', 'light.turn_on'), A('off', 'light.turn_off'),
      A('brightness', 'light.turn_on', 'brightness_pct', { min: 1, max: 100, step: 1, unit: '%', def: 50 })],
    switch: ONOFF('switch'), input_boolean: ONOFF('input_boolean'), fan: ONOFF('fan'),
    siren: ONOFF('siren'), humidifier: ONOFF('humidifier'), media_player: ONOFF('media_player'),
    water_heater: ONOFF('water_heater'), remote: ONOFF('remote'),
    automation: [A('on', 'automation.turn_on'), A('off', 'automation.turn_off'), A('run', 'automation.trigger')],
    cover: [A('open', 'cover.open_cover'), A('close', 'cover.close_cover'),
      A('position', 'cover.set_cover_position', 'position', { min: 0, max: 100, step: 1, unit: '%', def: 60 })],
    valve: [A('open', 'valve.open_valve'), A('close', 'valve.close_valve'),
      A('position', 'valve.set_valve_position', 'position', { min: 0, max: 100, step: 1, unit: '%', def: 50 })],
    climate: [A('temperature', 'climate.set_temperature', 'temperature', { min: 5, max: 35, step: 0.5, unit: '°C', def: 21 }),
      A('on', 'climate.turn_on'), A('off', 'climate.turn_off')],
    scene: [A('activate', 'scene.turn_on')],
    script: [A('run', 'script.turn_on')],
    lock: [A('lock', 'lock.lock'), A('unlock', 'lock.unlock')],
    button: [A('press', 'button.press')],
    input_button: [A('press', 'input_button.press')],
    input_number: [A('value', 'input_number.set_value', 'value', { step: 'any', def: 0 })],
    number: [A('value', 'number.set_value', 'value', { step: 'any', def: 0 })],
    input_select: [A('option', 'input_select.select_option', 'option', { text: true, def: '' })],
    select: [A('option', 'select.select_option', 'option', { text: true, def: '' })],
  };
  const GENERIC = [A('on', 'homeassistant.turn_on'), A('off', 'homeassistant.turn_off')];
  const SUPPORTED = new Set(Object.keys(DOMAIN_ACTIONS));
  const actionsFor = (eid) => DOMAIN_ACTIONS[domainOf(eid)] || GENERIC;
  const OFF_SERVICES = new Set(['turn_off', 'close_cover', 'close_valve']);
  const isOffLike = (acts) => acts.length > 0 && acts.every((a) => OFF_SERVICES.has(String(a.service || '').split('.')[1]));

  // one-shot actions have no state to catch up with and must not run again when a plan is saved
  const ONE_SHOT = new Set(['script.turn_on', 'scene.turn_on', 'button.press', 'input_button.press', 'automation.trigger']);
  const isOneShot = (a) => { const s = String(a.service || ''); return ONE_SHOT.has(s) || s.startsWith('script.') || s.endsWith('.toggle'); };

  const defaultSpec = (eid, which) => {
    const list = actionsFor(eid);
    const def = which === 'start' ? list[0] : list.find((a) => a.type === 'off' || a.type === 'close');
    if (!def) return null;
    return def.field ? { type: def.type, value: def.def } : { type: def.type };
  };

  /** spec -> scheduler action */
  const encode = (eid, spec) => {
    if (spec.type === 'raw') return clone(spec.action);
    const def = actionsFor(eid).find((a) => a.type === spec.type);
    if (!def) return null;
    const data = {};
    if (def.field) {
      let v = spec.value;
      if (!def.text && v !== '' && v != null && !Number.isNaN(Number(v))) v = Number(v);
      data[def.field] = v;
    }
    return { service: def.service, entity_id: eid, service_data: data };
  };

  /** scheduler action -> {eid, spec} */
  const decode = (a) => {
    const eid = typeof a.entity_id === 'string' ? a.entity_id : '';
    const data = a.service_data || {};
    const keys = Object.keys(data);
    if (eid) {
      for (const def of actionsFor(eid)) {
        if (def.service !== a.service) continue;
        if (def.field ? keys.length === 1 && keys[0] === def.field : keys.length === 0) {
          return { eid, spec: def.field ? { type: def.type, value: data[def.field] } : { type: def.type } };
        }
      }
    }
    return { eid, spec: { type: 'raw', action: clone(a) } };
  };

  const canon = (a) => {
    const d = a.service_data || {};
    const sd = {};
    Object.keys(d).sort().forEach((k) => { sd[k] = d[k]; });
    return JSON.stringify([a.service || '', a.entity_id == null ? null : a.entity_id, sd]);
  };
  const canonList = (list) => JSON.stringify((list || []).map(canon).sort());

  // ------------------------------------------------------------------ model
  const expandDays = (weekdays) => {
    const s = new Set();
    for (const w of weekdays || []) {
      if (w === 'daily') DAYS.forEach((d) => s.add(d));
      else if (w === 'workday') DAYS.slice(0, 5).forEach((d) => s.add(d));
      else if (w === 'weekend') DAYS.slice(5).forEach((d) => s.add(d));
      else if (DAYS.includes(w)) s.add(w);
    }
    return [...s].map((d) => DAYS.indexOf(d)).sort((a, b) => a - b);
  };

  // end actions that depend on the state (while reading a plan)
  const DEP_END = [];
  /** which actions of a plan depend on the state: dep = {entity, cases, start: false = only the end, end: true} */
  const depOn = (plan, which) => !!plan.dep && (which === 'start' ? plan.dep.start !== false : !!plan.dep.end);
  /** uniform shape, so that equal settings are equal objects: rows have an end action only if the end depends on the state */
  const normDep = (dep) => {
    const s = dep.start !== false;
    const e = !!dep.end;
    delete dep.start;
    delete dep.end;
    if (!s) dep.start = false;
    if (e) dep.end = true;
    for (const k of dep.cases) {
      k.devices = k.devices.map((d) => Object.assign({ entity: d.entity, start: (s && d.start) || null }, e ? { end: d.end || null } : {}));
    }
    return dep;
  };
  /** action lists -> rows {entity, start, end} */
  const rowsOf = (acts) => {
    const rows = [];
    for (const which of ['start', 'end']) {
      for (const a of acts[which] || []) {
        const r = decode(a);
        let row = r.eid ? rows.find((x) => x.entity === r.eid && !x[which]) : null;
        if (!row) { row = { entity: r.eid, start: null, end: null }; rows.push(row); }
        row[which] = r.spec;
      }
    }
    return rows;
  };

  function planFromItems(group, today, nowM) {
    today = today || todayStr();
    if (nowM == null) nowM = minuteOf(new Date());
    const plan = {
      key: group.key, tag: group.tag,
      name: (group.items.find((i) => i.name) || {}).name || '',
      schedules: group.items.map((i) => ({ id: i.schedule_id, entity_id: i.entity_id, enabled: i.enabled, tags: i.tags || [], item: i })),
      days: DAYS.map(() => []), devices: [], readonly: null, pause: null,
      hold: !group.items.some((i) => (i.tags || []).includes(NOHOLD_TAG)),
    };
    const isDep = (it) => (it.tags || []).includes(DEP_TAG);
    const other = { start: [], end: [] }; // actions for all other states
    const depActs = new Map(); // state -> actions
    const seen = { start: false, end: false };
    const readDep = (s, phase) => {
      const cs = s.conditions || [];
      const eid = (cs[0] || {}).entity_id;
      const is = cs.length === 1 && cs[0].match_type === 'is';
      if (!eid || cs.some((x) => x.entity_id !== eid || (x.attribute && x.attribute !== 'state') || (!is && x.match_type !== 'not'))
        || (cs.length > 1 && s.condition_type !== 'and') || (plan.dep && plan.dep.entity !== eid)) { plan.readonly = 'ro_cond'; return; }
      if (!plan.dep) plan.dep = { entity: eid, cases: [] };
      seen[phase] = true;
      for (const x of cs) {
        const v = String(x.value);
        if (!depActs.has(v)) depActs.set(v, { start: [], end: [] });
        if (is) depActs.get(v)[phase] = s.actions || [];
      }
      if (!is) other[phase] = s.actions || [];
    };
    const isBar = (it) => (it.tags || []).includes(BAR_TAG);
    // whole plan paused: start date of the normal schedules lies in the future
    for (const it of group.items) {
      if (!isBar(it) && it.start_date && it.start_date > today && (!plan.pause || it.start_date > plan.pause)) plan.pause = it.start_date;
    }
    const floor = plan.pause || today;
    // categories: '' = normal bars, otherwise bars with an own (later) start date
    const cats = new Map();
    for (const it of group.items) {
      const from = isBar(it) && it.start_date && it.start_date > floor ? it.start_date : '';
      if (!cats.has(from)) cats.set(from, []);
      cats.get(from).push(it);
    }

    for (const [from, items] of cats) {
      const days = DAYS.map(() => []);
      const dayEnds = DAYS.map(() => new Map());
      for (const it of items) {
        const slots = it.timeslots || [];
        const legacy = !group.tag && slots.length > 0 && slots.every((s) => s.stop);
        const bars = [];
        const ends = [];
        const night = t2m(((it.tags || []).find((x) => x.startsWith(NIGHT_TAG)) || '').slice(NIGHT_TAG.length).replace(/^(\d\d)(\d\d)$/, '$1:$2'));
        for (const s of slots) {
          if (group.tag && isGuard(s)) continue;
          const range = s.stop && !(group.tag && isHold(s)) && !(legacy && isOffLike(s.actions || []));
          if (isDep(it)) readDep(s, range ? 'start' : 'end');
          else if (s.conditions && s.conditions.length) plan.readonly = 'ro_cond';
          const a = t2m(s.start);
          const b = s.stop ? t2m(s.stop) : null;
          if (a == null || (s.stop && b == null)) { plan.readonly = 'ro_time'; continue; }
          const acts = s.actions || [];
          if (range) {
            let e = b;
            if (e === 0) e = 1440;
            if (e === a) { plan.readonly = 'ro_time'; continue; }
            if (e < a) e += 1440;
            else if (e === 1440 && night && night < a) e += night;
            // skipped since yesterday evening and not over yet
            const since = e > 1440 && it.start_date === today && nowM < e - 1440;
            bars.push(Object.assign({ s: a, e, start: isDep(it) ? null : acts }, e - a === 1 ? { pt: true } : {}, isDep(it) ? { dep: true } : {}, since ? { from: today } : {}));
          } else {
            ends.push({ m: a, acts: isDep(it) ? DEP_END : acts });
          }
        }
        for (const d of expandDays(it.weekdays)) {
          for (const x of bars) {
            // every state has its own schedule with the same bars
            if (x.dep && days[d].some((y) => y.dep && y.s === x.s && y.e === x.e)) continue;
            days[d].push(Object.assign({}, x));
          }
          for (const en of ends) {
            const old = dayEnds[d].get(en.m);
            if (old && (old === DEP_END) !== (en.acts === DEP_END)) plan.readonly = 'ro_cond';
            dayEnds[d].set(en.m, en.acts);
          }
        }
      }
      // attach end actions (null = adjacent to next bar, inherits plan default)
      for (let d = 0; d < 7; d++) {
        const bars = days[d].sort((x, y) => x.s - y.s);
        bars.forEach((bar, i) => {
          if (bars[i - 1] && bars[i - 1].e > bar.s) plan.readonly = 'ro_overlap';
          if (bar.pt) { bar.end = null; return; }
          const nd = (d + 1) % 7;
          const found = bar.e < 1440 ? dayEnds[d].get(bar.e) : dayEnds[nd].get(bar.e - 1440);
          const adjacent = bar.e < 1440 ? !!(bars[i + 1] && bars[i + 1].s === bar.e) : days[nd].some((x) => x.s === bar.e - 1440);
          bar.end = found || (adjacent ? null : []);
        });
      }
      for (let d = 0; d < 7; d++) for (const bar of days[d]) plan.days[d].push(from ? Object.assign(bar, { from }) : bar);
    }
    for (let d = 0; d < 7; d++) {
      const bars = plan.days[d].sort((x, y) => x.s - y.s);
      bars.forEach((bar, i) => { if (bars[i - 1] && bars[i - 1].e > bar.s) plan.readonly = 'ro_overlap'; });
    }
    if (nightOverlap(plan.days)) plan.readonly = 'ro_overlap';
    // nothing was skipped if none of these bars starts on yesterday's weekday
    const [y, mo, dd] = today.split('-').map(Number);
    if (!plan.days[(new Date(y, mo - 1, dd).getDay() + 5) % 7].some((b) => b.from === today)) for (const b of plan.days.flat()) if (b.from === today) delete b.from;

    const all = plan.days.flat();
    if (plan.dep) {
      if (!seen.start) plan.dep.start = false;
      if (seen.end) plan.dep.end = true;
      plan.dep.cases = [...depActs].map(([value, acts]) => ({ value, devices: rowsOf(acts) }));
      normDep(plan.dep);
    }
    const depS = depOn(plan, 'start');
    const depE = depOn(plan, 'end');
    // plan-wide default actions = most common start / end action lists
    const common = (key, bars) => {
      const cnt = new Map();
      for (const b of bars) {
        if (b[key] == null) continue;
        const k = canonList(b[key]);
        const c = cnt.get(k) || { n: 0, v: b[key] };
        c.n++;
        cnt.set(k, c);
      }
      let best = null;
      for (const c of cnt.values()) if (!best || c.n > best.n) best = c;
      return best ? best.v : [];
    };
    const prefer = (bars, fn) => (bars.some(fn) ? bars.filter(fn) : bars);
    const ranges = prefer(prefer(all, (b) => !b.pt), (b) => b.dep);
    const cs = depS ? other.start : common('start', depE ? prefer(all, (b) => b.end === DEP_END) : all);
    const ce = depE ? other.end : common('end', ranges);
    const devOf = (eid) => {
      let d = eid ? plan.devices.find((x) => x.entity === eid) : null;
      if (!d) { d = { entity: eid, start: null, end: null }; plan.devices.push(d); }
      return d;
    };
    for (const a of cs) { const r = decode(a); devOf(r.eid).start = r.spec; }
    for (const a of ce) { const r = decode(a); devOf(r.eid).end = r.spec; }
    if (plan.dep) for (const k of plan.dep.cases) for (const x of k.devices) devOf(x.entity);
    const csK = canonList(cs);
    const ceK = canonList(ce);
    for (const b of all) {
      // end as in the plan (null = adjacent to the next bar, no end action)
      const endOk = b.end == null || (depE ? b.end === DEP_END : canonList(b.end) === ceK);
      if (b.dep ? !endOk : b.end === DEP_END && (depS || canonList(b.start) !== csK)) {
        // actions that differ per state or bar were not written by this card
        plan.readonly = 'ro_cond';
      } else if (!b.dep && (depS || canonList(b.start) !== csK || !endOk)) {
        b.custom = { start: b.start, end: b.pt ? [] : b.end == null ? ce : b.end };
      }
      delete b.dep;
      delete b.start;
      delete b.end;
    }
    return plan;
  }

  /** minute until which a bar of the day before lasts, 0 = none */
  const nightEnd = (days, d) => Math.max(0, ...days[(d + 6) % 7].map((b) => b.e - 1440));
  const nightOverlap = (days) => days.some((bars, d) => bars.some((b) => b.s < nightEnd(days, d)));

  const num = (v) => (v == null || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  /** entities whose state is a number */
  const isNumSensor = (st, eid) => ['sensor', 'input_number', 'number'].includes(domainOf(eid)) && !!st
    && (num(st.state) != null || !!(st.attributes && st.attributes.unit_of_measurement));

  const ON_OFF = ['input_boolean', 'binary_sensor', 'switch', 'light', 'fan', 'schedule', 'calendar', 'siren', 'humidifier', 'remote'];
  const DEP_VALUES = Object.assign(Object.fromEntries(ON_OFF.map((d) => [d, ['on', 'off']])), {
    person: ['home', 'not_home'], device_tracker: ['home', 'not_home'], cover: ['open', 'closed'], valve: ['open', 'closed'],
    sun: ['above_horizon', 'below_horizon'], lock: ['locked', 'unlocked'],
  });
  const DEP_DOMAINS = new Set([...Object.keys(DEP_VALUES), 'input_select', 'select', 'sensor', 'climate', 'media_player', 'weather', 'alarm_control_panel', 'vacuum', 'timer', 'group', 'water_heater']);
  /** entities a plan can depend on: states with text, no numbers and no times */
  const isDepEntity = (st, eid) => DEP_DOMAINS.has(domainOf(eid)) && !!st && !isNumSensor(st, eid)
    && !['timestamp', 'date'].includes((st.attributes || {}).device_class) && !eid.startsWith('switch.schedule_');
  /** known states of an entity; complete = there are no others */
  const depValues = (st, eid) => {
    const o = st && st.attributes && st.attributes.options;
    if (Array.isArray(o) && o.length) return { list: o.map(String), complete: true };
    const list = DEP_VALUES[domainOf(eid)] || [];
    return { list, complete: list.length > 0 && !['person', 'device_tracker', 'cover', 'valve', 'lock'].includes(domainOf(eid)) };
  };

  /** mini rule: {sensor, on, off, from, to} – on < off means "on below, off above", otherwise the other way round */
  function ruleFromItems(group, today) {
    today = today || todayStr();
    const plan = {
      key: group.key, tag: group.tag, name: (group.items.find((i) => i.name) || {}).name || '',
      schedules: group.items.map((i) => ({ id: i.schedule_id, entity_id: i.entity_id, enabled: i.enabled, tags: i.tags || [], item: i })),
      days: DAYS.map(() => []), devices: [], readonly: null, pause: null, hold: true,
      rule: { sensor: '', on: '', off: '', from: null, to: null },
    };
    const types = {};
    for (const [which, role] of [['on', RULE_ON], ['off', RULE_OFF]]) {
      const it = group.items.find((i) => (i.tags || []).includes(role));
      if (!it) { plan.incomplete = true; continue; }
      const slots = (it.timeslots || []).filter((x) => !isGuard(x));
      const s = slots[0] || {};
      const c = (s.conditions || [])[0] || {};
      const a = t2m(s.start);
      const b = t2m(s.stop);
      const other = plan.rule.sensor && plan.rule.sensor !== c.entity_id;
      if (slots.length !== 1 || (s.conditions || []).length !== 1 || !['below', 'above'].includes(c.match_type) || num(c.value) == null || a == null || b == null || other) {
        plan.readonly = 'ro_cond';
        continue;
      }
      types[which] = c.match_type;
      plan.rule.sensor = c.entity_id;
      plan.rule[which] = String(num(c.value));
      if (a !== 0 || (b !== 0 && b !== 1440)) { plan.rule.from = a; plan.rule.to = b === 0 ? 1440 : b; }
      for (const act of s.actions || []) {
        const r = decode(act);
        let d = plan.devices.find((x) => x.entity === r.eid && !x[which === 'on' ? 'start' : 'end']);
        if (!d) { d = { entity: r.eid, start: null, end: null }; plan.devices.push(d); }
        d[which === 'on' ? 'start' : 'end'] = r.spec;
      }
    }
    // the end of the time window needs its own schedule
    if (plan.rule.from != null && !group.items.some((i) => (i.tags || []).includes(RULE_END))) plan.incomplete = true;
    // thresholds changed elsewhere so that they no longer fit together
    if (types.on && types.off) {
      const below = num(plan.rule.on) < num(plan.rule.off);
      if (types.on !== (below ? 'below' : 'above') || types.off !== (below ? 'above' : 'below') || num(plan.rule.on) === num(plan.rule.off)) plan.readonly = 'ro_cond';
    }
    for (const it of group.items) if (it.start_date && it.start_date > today && (!plan.pause || it.start_date > plan.pause)) plan.pause = it.start_date;
    return plan;
  }

  /** rule -> schedules; "off" first, so that a failure in between never leaves a rule that can only switch on */
  function ruleToSchedules(plan) {
    const r = plan.rule;
    const below = num(r.on) < num(r.off);
    const acts = (k) => plan.devices.filter((d) => d[k]).map((d) => encode(d.entity, d[k])).filter(Boolean);
    const win = r.from != null && r.to != null;
    const start = win ? m2t(r.from) : '00:00:00';
    const stop = win ? m2t(r.to) : '00:00:00';
    // values as text: the scheduler would cut off the decimals of the sensor for whole numbers
    const slot = (value, match_type, actions) => [{
      start, stop, conditions: [{ entity_id: r.sensor, attribute: 'state', match_type, value: String(num(value)) }],
      condition_type: 'and', track_conditions: true, actions,
    }];
    const out = [{ role: RULE_OFF, timeslots: slot(r.off, below ? 'above' : 'below', acts('end')) }];
    if (win) out.push({ role: RULE_END, timeslots: [{ start: stop, stop: m2t(r.from - 1).replace(/00$/, '59'), actions: acts('end') }] });
    const on = slot(r.on, below ? 'below' : 'above', acts('start'));
    if (win && (r.from - r.to + 1440) % 1440 >= 3) on.push(guardSlot(stop, m2t((r.to + 1) % 1440), acts('start'), r.sensor, String(num(r.on))));
    out.push({ role: RULE_ON, timeslots: on.sort((x, y) => t2m(x.start) - t2m(y.start)) });
    return out.map((g) => Object.assign({ weekdays: ['daily'] }, g, plan.pause ? { start_date: plan.pause } : {}));
  }

  function validateRule(plan) {
    const r = plan.rule;
    if (!r.sensor) return 'err_rule_sensor';
    if (num(r.on) == null || num(r.off) == null || num(r.on) === num(r.off)) return 'err_rule_values';
    if ((r.from == null) !== (r.to == null) || (r.from != null && r.from % 1440 === r.to % 1440)) return 'err_rule_time';
    const acts = (k) => plan.devices.filter((d) => d[k]).map((d) => encode(d.entity, d[k])).filter(Boolean);
    if (!acts('start').length || !acts('end').length) return 'err_rule_devices';
    if ([...acts('start'), ...acts('end')].some(isOneShot)) return 'err_rule_oneshot';
    return null;
  }

  function buildPlans(items, today, nowM) {
    const groups = new Map();
    for (const it of items || []) {
      const tag = (it.tags || []).find((t) => t.startsWith(TAG_PREFIX)) || null;
      const key = tag || `id:${it.schedule_id}`;
      if (!groups.has(key)) groups.set(key, { key, tag, items: [] });
      groups.get(key).items.push(it);
    }
    return [...groups.values()].map((g) => (g.items.some((it) => (it.tags || []).some((x) => RULE_TAGS.includes(x))) ? ruleFromItems : planFromItems)(g, today, nowM));
  }

  const dayKey = (bars) => JSON.stringify(bars.map((b) => [b.s, b.e, b.pt ? 1 : 0, b.custom ? canonList(b.custom.start) + canonList(b.custom.end) : '', b.from || '']));

  function detectMode(days) {
    const k = days.map(dayKey);
    if (k.every((x) => x === k[0])) return 'daily';
    if (k.slice(0, 5).every((x) => x === k[0]) && k[5] === k[6]) return 'week';
    return 'single';
  }
  const GROUPS = {
    daily: [[0, 1, 2, 3, 4, 5, 6]],
    week: [[0, 1, 2, 3, 4], [5, 6]],
    single: [[0], [1], [2], [3], [4], [5], [6]],
  };

  /** plan -> [{weekdays, timeslots, start_date?, bar?}] for scheduler.add / scheduler.edit */
  function planToSchedules(plan) {
    if (plan.rule) return ruleToSchedules(plan);
    // normal bars first, then one category per own start date (skipped / switched off bars)
    const cats = new Map([['', DAYS.map(() => [])]]);
    plan.days.forEach((bars, d) => bars.forEach((b) => {
      const k = b.from || '';
      if (!cats.has(k)) cats.set(k, DAYS.map(() => []));
      cats.get(k)[d].push(b);
    }));
    const out = [];
    for (const k of ['', ...[...cats.keys()].filter(Boolean).sort()]) {
      const sd = k ? (plan.pause && plan.pause > k ? plan.pause : k) : plan.pause;
      for (const g of daysToSchedules(plan, cats.get(k))) {
        if (sd) g.start_date = sd;
        if (k) g.bar = true;
        out.push(g);
      }
    }
    return out;
  }

  function daysToSchedules(plan, days) {
    // hold slots end one second before the next bar of any category
    const starts = plan.days.map((bars) => bars.map((b) => b.s).sort((x, y) => x - y));
    const firstStart = Math.min(...starts.flat());
    const endSlot = ({ m, d }, acts) => {
      const slot = { start: m2t(m), actions: clone(acts) };
      if (plan.hold === false || acts.some(isOneShot)) return slot;
      const next = starts[d].find((x) => x >= m);
      if (next != null && next - m < 2) return slot;
      return { start: slot.start, stop: next == null ? '23:59:59' : m2t(next - 1).replace(/00$/, '59'), actions: slot.actions };
    };
    const startA = rowActions(plan.devices, 'start');
    const endA = rowActions(plan.devices, 'end');
    // slot of a bar: with its actions, or with the phase that depends on the state
    const slotOf = (b, which, x) => {
      const own = b.custom && b.custom[which];
      return Object.assign(x, !own && depOn(plan, which) ? { dep: which } : { acts: own || (which === 'start' ? startA : endA) });
    };

    const perDay = days.map((barsIn, d) => {
      const bars = [...barsIn].sort((x, y) => x.s - y.s);
      const prev = days[(d + 6) % 7];
      const prevLast = prev.reduce((m, b) => (!m || b.e > m.e ? b : m), null);
      const slots = [];
      // end of a bar of the day before: at midnight or later
      if (prevLast && !prevLast.pt && prevLast.e >= 1440 && !bars.some((b) => b.s === prevLast.e - 1440)) slots.push(slotOf(prevLast, 'end', { m: prevLast.e - 1440, d }));
      bars.forEach((b, i) => {
        slots.push(slotOf(b, 'start', { m: b.s, e: b.e }));
        const next = bars[i + 1];
        if (!b.pt && b.e < 1440 && !(next && next.s === b.e)) slots.push(slotOf(b, 'end', { m: b.e, d }));
      });
      return slots.sort((x, y) => x.m - y.m);
    });

    // pick: actions for one state {start, end, conditions}, null = everything that does not depend on the state
    const variant = (pick) => slotsToSchedules(perDay.map((all) => {
      const slots = [];
      for (const x of all) {
        if (!!x.dep !== !!pick) continue;
        const acts = pick ? pick[x.dep] : x.acts;
        if (x.e == null ? !acts.length : pick && !acts.length) continue;
        const slot = x.e == null ? endSlot(x, acts) : Object.assign({ start: m2t(x.m), stop: m2t(Math.min(x.e, 1440)), actions: clone(acts) }, x.e > 1440 ? { to: m2t(x.e) } : {});
        // one-shot actions, and end actions that are not held, only check the state once
        if (pick) Object.assign(slot, { conditions: pick.conditions, condition_type: 'and', track_conditions: !!slot.stop && !acts.some(isOneShot) });
        slots.push(slot);
      }
      if (!plan.dep || slots.length !== 1) return slots;
      const [x] = slots;
      const s = t2m(x.start);
      const c = pick ? pick.conditions[0].value : plan.dep.cases[0].value;
      const guard = (m) => guardSlot(m2t(m), m2t(m + 1), clone(x.actions), plan.dep.entity, c);
      if (x.stop && !isHold(x)) {
        const e = t2m(x.stop) || 1440;
        return e < 1439 ? [x, guard(e)] : s >= 2 ? [guard(s - 2), x] : slots;
      }
      if (s >= 2) return [guard(s - 2), x];
      const e = x.stop ? t2m(x.stop) + 1 : s + 2;
      return e < 1439 ? [x, guard(e)] : slots;
    }), firstStart);
    const out = variant(null);
    if (plan.dep) {
      const cond = (value, match_type) => ({ entity_id: plan.dep.entity, attribute: 'state', match_type, value });
      const add = (rows, conditions) => {
        for (const g of variant({ start: rowActions(rows, 'start'), end: rowActions(rows, 'end'), conditions })) out.push(Object.assign(g, { dep: true }));
      };
      for (const k of plan.dep.cases) add(k.devices, [cond(k.value, 'is')]);
      if (plan.dep.cases.length) add(plan.devices, plan.dep.cases.map((k) => cond(k.value, 'not')));
    }
    return out;
  }

  const rowActions = (rows, which) => rows.filter((d) => d[which]).map((d) => encode(d.entity, d[which])).filter(Boolean);

  /** time slots per weekday -> one schedule per group of equal days */
  function slotsToSchedules(perDay, firstStart) {
    const groups = new Map();
    perDay.forEach((slots, d) => {
      if (!slots.length) return;
      const k = JSON.stringify(slots);
      if (!groups.has(k)) groups.set(k, { days: [], timeslots: slots });
      groups.get(k).days.push(d);
    });
    // the scheduler can only run a slot over midnight if the schedule is active on every day
    for (const g of groups.values()) {
      if (g.days.length < 7 || firstStart === 0) continue;
      for (const x of g.timeslots) {
        if (x.stop === '23:59:59' && x.start !== '00:00:00') x.stop = m2t(firstStart - 1).replace(/00$/, '59');
      }
    }
    return [...groups.values()].map((g) => {
      const out = { weekdays: g.days.length === 7 ? ['daily'] : g.days.map((d) => DAYS[d]), timeslots: g.timeslots };
      for (const x of g.timeslots) {
        if (!x.to) continue;
        if (g.days.length === 7) x.stop = x.to;
        else out.night = NIGHT_TAG + x.to.slice(0, 5).replace(':', '');
        delete x.to;
      }
      return out;
    });
  }

  /** the scheduler is busy for 1 minute after each start and would miss a switching time in this minute */
  function tooClose(bars, d, days) {
    const timesOf = (list) => list.flatMap((b) => (b.pt || b.e > 1440 ? [b.s] : [b.s, b.e]));
    const night = nightEnd(days, d);
    const before = timesOf(days[(d + 6) % 7]).map((m) => m - 1440);
    const times = [...new Set([...(before.length ? [Math.max(...before)] : []), ...timesOf(bars), ...(night ? [night] : [])])].sort((a, b) => a - b);
    return times.some((m, i) => i > 0 && m - times[i - 1] < 2);
  }

  /** start date that skips the current or next run of a bar on the given weekdays */
  function nextFrom(g, b, now) {
    now = now || new Date();
    const nowM = minuteOf(now);
    // running since yesterday evening: only this run is skipped
    if (g.includes((now.getDay() + 5) % 7) && nowM < b.e - 1440) return ymd(now);
    for (let k = 0; k <= 7; k++) {
      const dt = addDays(now, k);
      if (g.includes((dt.getDay() + 6) % 7) && (k > 0 || (b.pt ? b.s : b.e) > nowM)) return ymd(addDays(dt, 1));
    }
    return ymd(addDays(now, 1));
  }

  /** time ranges that are running now: [{ b, d = weekday, day = date on which they have started }] */
  function runningBars(plan, now) {
    const m = minuteOf(now);
    return [0, 1].flatMap((ago) => {
      const day = ymd(addDays(now, -ago));
      const d = (now.getDay() + 6 - ago) % 7;
      const at = m + ago * 1440;
      if (plan.pause && plan.pause > day) return [];
      return plan.days[d].filter((b) => !b.pt && !(b.from && b.from > day) && b.s <= at && at < b.e).map((b) => ({ b, d, day }));
    });
  }

  /** end actions of bars that are running now in the old plan and are skipped / off in the new one */
  function stoppedActions(old, plan, now, state) {
    now = now || new Date();
    if (!old || old.rule || plan.rule) return [];
    let rows = plan.devices;
    if (depOn(plan, 'end')) {
      // without a known state nothing is switched, like in the scheduler
      const v = state == null || ['unavailable', 'unknown'].includes(state) ? null : String(state).toLowerCase();
      const k = plan.dep.cases.find((x) => x.value.toLowerCase() === v);
      rows = v == null ? [] : k ? k.devices : plan.devices;
    }
    const endA = rowActions(rows, 'end');
    return runningBars(old, now)
      .flatMap(({ b, d, day }) => plan.days[d].filter((n) => n.s === b.s && n.e === b.e && n.from && n.from > day))
      .flatMap((n) => clone(n.custom && n.custom.end ? n.custom.end : endA));
  }

  /**
   * end actions that are due when a plan is saved. tries = [{ old, at }]: stored plan and time of every attempt, the last one is
   * the current one. An interrupted attempt may have stored the skipped bar completely, partly or not at all. So the end action is
   * always sent again, at worst it runs twice.
   */
  function dueEnds(tries, plan, state) {
    const { at: now } = tries[tries.length - 1];
    // devices of a bar that is running now are not switched off
    const busy = plan.rule ? [] : runningBars(plan, now)
      .flatMap(({ b }) => (b.custom && b.custom.start ? b.custom.start.map((a) => a.entity_id || (a.service_data || {}).entity_id) : [...plan.devices, ...((plan.dep && plan.dep.cases) || []).flatMap((k) => k.devices)].map((d) => d.entity)));
    const all = tries.flatMap((t) => stoppedActions(t.old, plan, t.at, state));
    return [...new Map(all.map((a) => [JSON.stringify(a), a])).values()].filter((a) => !a.entity_id || !busy.includes(a.entity_id));
  }

  /**
   * start actions of a bar that is running since yesterday, if the scheduler can not run them: with unequal days its slot has
   * ended at midnight. With equal days the scheduler does it itself when a schedule is saved or switched on.
   */
  function nightStarts(plan, now, state) {
    if (plan.rule) return [];
    const day = addDays(now, -1);
    const v = state == null || ['unavailable', 'unknown'].includes(state) ? null : String(state).toLowerCase();
    const met = (c) => v != null && (c.match_type === 'is') === (String(c.value).toLowerCase() === v);
    return planToSchedules(plan)
      .filter((g) => g.night && g.weekdays.includes(DAYS[(day.getDay() + 6) % 7]) && !(g.start_date && g.start_date > ymd(day))
        && minuteOf(now) < t2m(g.night.slice(NIGHT_TAG.length).replace(/^(\d\d)(\d\d)$/, '$1:$2')))
      .flatMap((g) => g.timeslots.filter((x) => x.stop === '00:00:00' && (x.conditions || []).every(met)))
      .flatMap((x) => clone(x.actions));
  }

  function validatePlan(plan) {
    if (plan.rule) return validateRule(plan);
    if (!plan.days.some((b) => b.length)) return 'err_no_bars';
    if (nightOverlap(plan.days)) return 'err_night';
    if (plan.days.some(tooClose)) return 'err_gap';
    const hasStart = plan.devices.some((d) => d.start);
    if (plan.dep && (!plan.dep.entity || ['start', 'end'].some((w) => depOn(plan, w) && !plan.dep.cases.some((k) => rowActions(k.devices, w).length)))) return 'err_dep';
    const allCustom = plan.days.flat().every((b) => b.custom && b.custom.start && b.custom.start.length);
    if (plan.dep && allCustom) return 'err_dep_own';
    if (!hasStart && !depOn(plan, 'start') && !allCustom) return 'err_no_devices';
    if (plan.dep && !planToSchedules(plan).some((g) => g.dep)) return 'err_dep_end';
    return null;
  }

  // ------------------------------------------------------------------ icons
  // paths of the Material Design Icons (Apache 2.0) that Home Assistant uses for the same purpose
  const MDI = {
    close: 'M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z',
    plus: 'M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z',
    pause: 'M14,19H18V5H14M6,19H10V5H6V19Z',
    del: 'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z',
    alert: 'M13,14H11V10H13M13,18H11V16H13M1,21H23L12,2L1,21Z',
    copy: 'M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z',
  };
  const svg = (k) => `<svg class="mi" viewBox="0 0 24 24" aria-hidden="true"><path d="${MDI[k]}"/></svg>`;
  const DOMAIN_ICONS = {
    light: 'lightbulb', switch: 'toggle-switch-variant', input_boolean: 'toggle-switch-outline', fan: 'fan', siren: 'bullhorn', humidifier: 'air-humidifier',
    media_player: 'cast', water_heater: 'water-boiler', remote: 'remote', automation: 'robot', cover: 'window-shutter', valve: 'pipe-valve', climate: 'thermostat',
    scene: 'palette', script: 'script-text', lock: 'lock', button: 'button-pointer', input_button: 'button-pointer', input_number: 'ray-vertex', number: 'ray-vertex',
    input_select: 'form-dropdown', select: 'form-dropdown', sensor: 'eye', binary_sensor: 'radiobox-blank', person: 'account', device_tracker: 'account',
    sun: 'white-balance-sunny', weather: 'weather-partly-cloudy', schedule: 'calendar-clock', calendar: 'calendar', timer: 'timer-outline',
    vacuum: 'robot-vacuum', alarm_control_panel: 'shield', group: 'google-circles-communities',
  };
  const CLASS_ICONS = {
    outlet: 'power-plug', temperature: 'thermometer', humidity: 'water-percent', moisture: 'water-percent', illuminance: 'brightness-5', power: 'flash', energy: 'lightning-bolt',
    battery: 'battery', wind_speed: 'weather-windy', pressure: 'gauge', garage: 'garage', gate: 'gate', awning: 'awning-outline', blind: 'blinds-horizontal', shade: 'roller-shade',
    curtain: 'curtains', door: 'door', window: 'window-closed', motion: 'motion-sensor', occupancy: 'home', water: 'water', gas: 'meter-gas',
  };
  /** icon of an entity: own icon, icon of the entity registry, otherwise by device class or domain */
  const iconOf = (hass, eid) => {
    const st = hass && hass.states[eid];
    const at = (st && st.attributes) || {};
    const reg = (hass && hass.entities && hass.entities[eid]) || {};
    return at.icon || reg.icon || `mdi:${CLASS_ICONS[at.device_class] || DOMAIN_ICONS[domainOf(eid)] || 'bookmark'}`;
  };
  const iconHtml = (hass, eid) => `<ha-icon icon="${esc(iconOf(hass, eid))}"></ha-icon>`;

  // ------------------------------------------------------------------ styles
  const SWITCH_CSS = `
    .sw { position:relative; width:44px; height:24px; flex:none; display:block; }
    .sw input { opacity:0; width:100%; height:100%; margin:0; position:absolute; cursor:pointer; z-index:1; }
    .sw i { position:absolute; inset:0; border-radius:12px; background: color-mix(in srgb, var(--primary-text-color, #212121) 28%, transparent); transition: background .2s; }
    .sw i::after { content:''; position:absolute; left:4px; top:4px; width:16px; height:16px; border-radius:50%; background:#fff; transition: transform .2s; box-shadow: 0 1px 2px rgba(0,0,0,.3); }
    .sw input:checked + i { background: var(--primary-color, #03a9f4); }
    .sw input:checked + i::after { transform: translateX(20px); }
    .sw input:focus-visible + i { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
    .mi { width:24px; height:24px; fill: currentColor; flex:none; display:block; }
  `;
  const CARD_CSS = SWITCH_CSS + `
    :host { display:block; }
    ha-card { padding: 0 16px 12px; --pc: var(--sbc-bar-color, var(--primary-color, #03a9f4)); -webkit-tap-highlight-color: transparent; }
    .hdr { display:flex; align-items:center; gap:8px; min-height: 40px; padding: 16px 0 8px; }
    .hdr h1 { font-family: var(--ha-card-header-font-family, inherit); font-size: var(--ha-card-header-font-size, 24px); font-weight: 400; line-height: 1.3; margin: 0; flex: 1; min-width:0;
      color: var(--ha-card-header-color, var(--primary-text-color)); }
    .plans { padding-top: 4px; }
    .hdr + .plans { padding-top: 0; }
    .btn { font: inherit; font-size: 14px; font-weight: 500; border: none; cursor: pointer; height: 40px; padding: 0 16px; border-radius: 20px; white-space:nowrap;
      display:inline-flex; align-items:center; gap: 6px; color: var(--ha-color-on-primary-normal, var(--primary-color)); background: var(--ha-color-fill-primary-normal-resting, color-mix(in srgb, var(--primary-color) 18%, transparent)); }
    .btn:hover { background: var(--ha-color-fill-primary-normal-hover, color-mix(in srgb, var(--primary-color) 28%, transparent)); }
    .btn:focus-visible, .ic:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }
    .btn .mi { width:20px; height:20px; margin-left: -4px; }
    .axis { display:grid; grid-template-columns: var(--lw) 1fr; font-size: 11px; line-height: 14px; color: var(--secondary-text-color); margin-top: 2px; }
    .axis .ticks { position:relative; height: 14px; }
    .axis .ticks span { position:absolute; transform: translateX(-50%); }
    .axis .ticks span:first-child { transform:none; } .axis .ticks span:last-child { transform: translateX(-100%); }
    .plan { padding: 8px; margin: 0 -8px 4px; border-radius: 12px; cursor: pointer; transition: background .15s; }
    .plan:last-child { margin-bottom: 0; }
    .plan.one { cursor: default; }
    @media (hover: hover) { .plan:not(.one):hover { background: color-mix(in srgb, var(--primary-text-color) 4%, transparent); } }
    .plan.off .tk .b { opacity: .35; }
    .ph { display:flex; align-items:center; gap: 12px; margin-bottom: 8px; }
    .av { flex:none; width:40px; height:40px; border-radius:50%; display:flex; align-items:center; justify-content:center; --mdc-icon-size: 24px;
      color: var(--pc); background: color-mix(in srgb, var(--pc) 20%, transparent); }
    .plan.off .av { color: var(--secondary-text-color); background: color-mix(in srgb, var(--secondary-text-color) 18%, transparent); }
    .pt { flex:1; min-width:0; }
    .pd { font-size: 12px; line-height: 16px; color: var(--secondary-text-color); overflow-wrap: anywhere; }
    .pd b { font-weight: 500; color: var(--primary-text-color); }
    .pn { font-size: 14px; line-height: 20px; font-weight: 500; color: var(--primary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .ps { font-size: 12px; line-height: 16px; color: var(--secondary-text-color); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .tr { display:grid; grid-template-columns: var(--lw) 1fr; align-items:center; margin: 4px 0; }
    .tl { font-size: 12px; color: var(--secondary-text-color); }
    .tk { position:relative; height: 16px; border-radius: 6px; overflow:hidden; --gl: color-mix(in srgb, var(--primary-text-color) 12%, transparent);
      background: linear-gradient(var(--gl) 0 0) 25% 0 / 1px 100% no-repeat, linear-gradient(var(--gl) 0 0) 50% 0 / 1px 100% no-repeat, linear-gradient(var(--gl) 0 0) 75% 0 / 1px 100% no-repeat,
        var(--sbc-track-color, color-mix(in srgb, var(--primary-text-color) 7%, transparent)); }
    .tk .b { position:absolute; top:0; bottom:0; background: var(--pc); border-radius: 6px; }
    .tk .b.c { background: repeating-linear-gradient(45deg, var(--pc) 0 5px, color-mix(in srgb, var(--pc) 75%, white) 5px 10px); }
    .tk .b.p { width: 10px !important; margin-left: -5px; border-radius: 50%; top: 3px; bottom: 3px; }
    .tk .b.n1 { border-top-right-radius: 0; border-bottom-right-radius: 0; }
    .tk .b.n2 { border-top-left-radius: 0; border-bottom-left-radius: 0; }
    .plan.cp .tk { height: 20px; }
    .plan.cp .tk .b.p { top: 5px; bottom: 5px; }
    .tk .b.skipd { opacity: .3; filter: grayscale(1); }
    .plan.sk .tk { height: 24px; border-radius: 8px; }
    .plan.sk .tk .b { border-radius: 8px; }
    .plan.sk .tk .b.n1 { border-radius: 8px 0 0 8px; }
    .plan.sk .tk .b.n2 { border-radius: 0 8px 8px 0; }
    .plan.sk .tk .b.p { width: 14px !important; margin-left: -7px; top: 5px; bottom: 5px; border-radius: 50%; }
    .tk .b:focus-visible { outline: 2px solid var(--primary-text-color); outline-offset: -2px; }
    .plan.busy { opacity: .6; pointer-events: none; }
    .sn { font-size: 12px; line-height: 16px; color: var(--secondary-text-color); margin: 4px 0 0 var(--lw); }
    .ic { flex:none; width:40px; height:40px; border-radius:50%; border:none; background:transparent; display:flex; align-items:center; justify-content:center;
      color: var(--secondary-text-color); cursor:pointer; padding: 0; margin: 0 -6px; }
    .ic:hover { background: color-mix(in srgb, var(--primary-text-color) 8%, transparent); }
    .ic.on { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 20%, transparent); }
    .skm { display:flex; flex-wrap:wrap; align-items:center; gap: 8px 12px; margin: 0 0 8px; padding: 12px; border-radius: 12px;
      border: 1px solid var(--divider-color); cursor: default; }
    .skm label { display:flex; align-items:center; gap:8px; font-size: 14px; color: var(--secondary-text-color); }
    .skm input { font: inherit; font-size: 14px; height: 40px; box-sizing: border-box; color: var(--primary-text-color); background: var(--mdc-text-field-fill-color, var(--input-fill-color, rgba(127,127,127,.12)));
      border: none; border-bottom: 1px solid var(--secondary-text-color); border-radius: 4px 4px 0 0; padding: 0 12px; }
    .tk .now { position:absolute; top:0; bottom:0; width:2px; margin-left:-1px; background: var(--error-color, #db4437); }
    .msg { color: var(--secondary-text-color); font-size: 14px; padding: 8px 0; }
    .rl { display:flex; align-items:baseline; flex-wrap:wrap; gap: 0 12px; margin-left: 52px; font-size: 12px; line-height: 20px; color: var(--secondary-text-color); }
    .rl b { font-size: 20px; line-height: 28px; font-weight: 400; color: var(--primary-text-color); }
    .plan.off .rl { opacity: .5; }
    .ro { color: var(--warning-color, #ffa600); }
    .ro .mi { width:14px; height:14px; display:inline-block; vertical-align: -2px; }
  `;

  // fields look like the ones in the dialogs of Home Assistant: filled, line below, label inside
  const EDITOR_CSS = SWITCH_CSS + `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .bd { position:fixed; inset:0; background: rgba(0,0,0,.5); z-index: 9998; }
    .dlg { position:fixed; z-index: 9999; left:50%; top:50%; transform: translate(-50%,-50%); --st: var(--secondary-text-color, #727272); --pr: var(--primary-color, #03a9f4); --tx: var(--primary-text-color, #212121);
      --dv: var(--divider-color, #e0e0e0); --fill: var(--mdc-text-field-fill-color, var(--input-fill-color, rgba(127,127,127,.12))); --bar: var(--sbc-bar-color, var(--pr)); --surf: var(--ha-dialog-surface-background, var(--card-background-color, var(--ha-card-background, #fff)));
      width: min(720px, calc(100vw - 32px)); max-height: calc(100dvh - 48px); display:flex; flex-direction:column; background: var(--surf); color: var(--tx);
      font-family: var(--ha-font-family-body, var(--paper-font-body1_-_font-family, Roboto, system-ui, sans-serif)); font-size: 14px; line-height: 20px; -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent;
      border-radius: var(--ha-dialog-border-radius, 24px); box-shadow: 0 8px 32px rgba(0,0,0,.4); overflow:hidden; }
    header { display:flex; align-items:center; padding: 10px 16px 6px 12px; gap: 8px; }
    header h2 { flex:1; min-width:0; margin:0; font-size: 20px; line-height: 28px; font-weight: 500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .x, .rm { border:none; background:transparent; cursor:pointer; color: inherit; width:48px; height:48px; border-radius:50%; padding:0; flex:none; display:flex; align-items:center; justify-content:center; }
    .x:hover, .rm:hover { background: color-mix(in srgb, var(--tx) 8%, transparent); }
    .rm { width:40px; height:40px; color: var(--st); }
    .rm .mi { width:20px; height:20px; }
    .body { overflow:auto; padding: 8px 24px 20px; flex:1; scrollbar-width: thin; }
    footer { display:flex; gap:8px; padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); align-items:center; border-top: 1px solid var(--dv); }
    .sp { flex:1; }
    button.b { font: inherit; font-weight: 500; height: 40px; border-radius: 20px; padding: 0 16px; cursor:pointer; border: none; background: transparent; color: var(--ha-color-on-primary-normal, var(--pr));
      display:inline-flex; align-items:center; justify-content:center; gap: 8px; white-space:nowrap; }
    button.b:hover { background: color-mix(in srgb, var(--pr) 12%, transparent); }
    button.b .mi { width:20px; height:20px; margin-left: -4px; }
    button.b.p { background: var(--ha-color-fill-primary-loud-resting, var(--pr)); color: var(--ha-color-on-primary-loud, var(--text-primary-color, #fff)); padding: 0 20px; }
    button.b.p:hover { background: var(--ha-color-fill-primary-loud-hover, color-mix(in srgb, var(--pr) 88%, black)); }
    button.b.p:disabled { opacity:.5; cursor: default; }
    button.b.d { color: var(--error-color, #db4437); }
    button.b.d:hover { background: color-mix(in srgb, var(--error-color, #db4437) 12%, transparent); }
    button:focus-visible { outline: 2px solid var(--pr); outline-offset: 2px; }
    input, select { font: inherit; font-size: 14px; color: var(--tx); background-color: var(--fill); height: 40px; border: none; border-bottom: 1px solid color-mix(in srgb, var(--tx) 45%, transparent);
      border-radius: 4px 4px 0 0; padding: 0 12px; min-width:0; outline: none; margin: 0; }
    input::placeholder { color: var(--st); opacity: 1; }
    input:focus, select:focus { border-bottom: 2px solid var(--pr); }
    select { appearance: none; -webkit-appearance: none; padding-right: 26px; text-overflow: ellipsis; cursor: pointer;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='%23888' d='M7,10L12,15L17,10H7Z'/%3E%3C/svg%3E"); background-repeat: no-repeat; background-position: right 6px center; background-size: 22px; }
    option { background: var(--surf); color: var(--tx); }
    label.f { position:relative; display:block; }
    label.f > span { position:absolute; left:16px; right:12px; top:8px; font-size: 12px; line-height: 16px; color: var(--st); pointer-events:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    label.f:focus-within > span { color: var(--pr); }
    label.f > input { width:100%; height:56px; padding: 22px 16px 6px; font-size: 16px; }
    label.f > em { position:absolute; right:16px; bottom:9px; font-style: normal; color: var(--st); pointer-events:none; }
    label.f.u > input { padding-right: 48px; }
    label.tf { width: 128px; }
    #kind + label.f { margin-top: 16px; }
    label.f + .seg, label.f + #rule { margin-top: 16px; }
    .seg { display:flex; gap: 4px; padding: 4px; border-radius: 12px; background: color-mix(in srgb, var(--tx) 7%, transparent); }
    .seg button { flex:1 1 auto; font: inherit; font-weight: 500; border:none; background:transparent; color: var(--st); height: 32px; padding: 0 12px; border-radius: 8px; cursor:pointer; white-space:nowrap; }
    .seg button:hover { background: color-mix(in srgb, var(--tx) 6%, transparent); }
    .seg button.on { background: var(--ha-color-fill-primary-loud-resting, var(--pr)); color: var(--ha-color-on-primary-loud, var(--text-primary-color, #fff)); }
    .hint { font-size: 12px; line-height: 16px; color: var(--st); margin: 8px 0; }
    .grid { user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; margin-top: 12px; }
    .gh, .gb { display:grid; grid-template-columns: 40px repeat(var(--n), minmax(0,1fr)); gap: 4px; }
    .gb { padding-bottom: 6px; }
    .ch { text-align:center; font-size: 12px; font-weight:500; color: var(--st); padding: 0 0 6px; }
    .ch.td { color: var(--pr); }
    .tc { position:relative; }
    .hl { position:absolute; right:6px; font-size: 11px; line-height: 14px; font-variant-numeric: tabular-nums; color: var(--st); transform: translateY(-50%); }
    .col { position:relative; border-radius: 8px; touch-action: pan-y; cursor: crosshair; --cb: color-mix(in srgb, var(--tx) 4%, transparent); --cl: color-mix(in srgb, var(--tx) 9%, transparent);
      background-color: var(--cb); background-image: repeating-linear-gradient(to bottom, transparent 0, transparent calc(var(--h) - 1px), var(--cl) calc(var(--h) - 1px), var(--cl) var(--h)); }
    .col.td { --cb: color-mix(in srgb, var(--pr) 9%, transparent); }
    .col .bar { position:absolute; left:3px; right:3px; border-radius: 6px; cursor: grab; overflow:hidden; background: var(--bar); color: var(--text-primary-color, #fff);
      font-size: 12px; line-height: 16px; font-weight: 500; font-variant-numeric: tabular-nums; }
    .col .bar.c { background: repeating-linear-gradient(45deg, var(--bar) 0 6px, color-mix(in srgb, var(--bar) 80%, white) 6px 12px); }
    .col .bar.skipd { opacity: .45; filter: grayscale(1); }
    .col .bar.sel { box-shadow: 0 0 0 2px var(--surf), 0 0 0 4px var(--bar); z-index: 1; overflow: visible; }
    .col .bar::before, .col .bar::after { content:''; position:absolute; left:50%; width: 20px; max-width: 40%; transform: translateX(-50%); height:3px; border-radius:2px; background: currentColor; opacity: .55; }
    .col .bar::before { top:2px; } .col .bar::after { bottom:2px; }
    .col .bar span { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; white-space:nowrap; overflow:hidden; pointer-events:none; }
    .col .bar.n1 { border-radius: 6px 6px 0 0; }
    .col .bar.n2 { border-radius: 0 0 6px 6px; }
    .col .bar.sm::before, .col .bar.sm::after, .col .bar.n1::after, .col .bar.n2::before { display:none; }
    .col .bar.pt { height: 18px; left: 3px; right: auto; border-radius: 9px; padding: 0 10px 0 18px; display:flex; align-items:center; }
    .col .bar.pt::before { left: 6px; top: 6px; width: 6px; height: 6px; max-width:none; transform:none; border-radius: 50%; opacity:1; }
    .col .bar.pt::after { display: none; }
    .col .bar.pt span { position:static; }
    .col .now { position:absolute; left:0; right:0; height:2px; background: var(--error-color, #db4437); pointer-events:none; z-index: 2; }
    .panel, .box { margin-top: 12px; padding: 16px; border-radius: 12px; border: 1px solid var(--dv); }
    .panel { display:flex; flex-wrap:wrap; gap: 12px; align-items:center; }
    .panel .note2 { font-size: 12px; color: var(--st); }
    .panel .own, .panel .seg, .panel .devs, .panel .pick { flex: 1 1 100%; }
    .panel .own { padding: 0; }
    .panel .acts { display:flex; flex-wrap:wrap; margin-left: auto; }
    h3 { font-size: 16px; line-height: 24px; font-weight: 500; margin: 24px 0 8px; }
    .own { display:flex; align-items:center; gap: 16px; cursor:pointer; }
    .own > span:first-child { flex:1; min-width:0; }
    .own small { display:block; font-size: 12px; line-height: 16px; color: var(--st); margin-top: 2px; }
    #dep, .hold, .dep + .dep { margin-top: 16px; }
    .devs { display:grid; grid-template-columns: minmax(0,1fr) minmax(0,1.25fr) minmax(0,1.25fr) 40px; gap: 8px 12px; align-items:center; }
    .devs.np { grid-template-columns: minmax(0,1.3fr) minmax(0,2fr) 40px; }
    .devs.n0 { grid-template-columns: minmax(0,1fr) 40px; }
    .devs.cs { grid-template-columns: minmax(0,1fr) minmax(0,1fr); }
    .devs.cs.two { grid-template-columns: minmax(0,1fr) minmax(0,1.25fr) minmax(0,1.25fr); }
    .devs .hd { font-size: 12px; line-height: 16px; color: var(--st); }
    .box > .devs + .pick:not(.first) { margin-top: 12px; }
    .dn { min-width:0; min-height: 40px; display:flex; align-items:center; gap: 12px; }
    .dn ha-icon { flex:none; width:24px; height:24px; --mdc-icon-size: 24px; color: var(--st); }
    .dt { min-width:0; flex:1; }
    .dt div, .dt small { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:block; }
    .dt small { color: var(--st); font-size: 12px; line-height: 16px; }
    .act { display:flex; align-items:center; gap:8px; min-width:0; } .act select { flex:1; } .act input { width: 58px; flex:none; padding: 0 4px 0 8px; } .act input:not([type=number]) { width: 50%; }
    .act small { color: var(--st); margin-left: -4px; }
    .add { width: 100%; }
    .pick { position: relative; }
    .sug { position: absolute; left: 0; right: 0; top: 100%; z-index: 5; max-height: min(288px, 45dvh); overflow: auto; margin-top: 4px; padding: 4px 0; scrollbar-width: thin;
      background: var(--surf); border: 1px solid var(--dv); border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,.3); }
    .sug[hidden] { display: none; }
    .sug .o { display:flex; align-items:center; gap: 16px; min-height: 48px; padding: 4px 16px; cursor: pointer; }
    .sug .o ha-icon { flex:none; width:24px; height:24px; --mdc-icon-size: 24px; color: var(--st); }
    .sug .o:hover { background: color-mix(in srgb, var(--tx) 7%, transparent); }
    .sug .o.none { color: var(--st); cursor: default; }
    .err { position:relative; margin: 0 24px 12px; padding: 10px 16px; border-radius: 8px; color: var(--tx); overflow-wrap: anywhere; }
    .err::before { content:''; position:absolute; inset:0; border-radius: inherit; background: var(--error-color, #db4437); opacity: .16; pointer-events:none; }
    .err:empty { display:none; }
    .rsen { display:flex; align-items:center; gap: 12px; }
    .rsen .dn { flex: 1; }
    .rsen b { font-weight: 500; white-space: nowrap; }
    .rth { display:flex; flex-wrap:wrap; gap: 12px; }
    #rule .rth label.u { flex: 1 1 140px; }
    #rule .own { margin-top: 16px; }
    #rule .own + .rth { margin-top: 12px; }
    .dcase { margin-top: 12px; padding: 8px 16px 12px; border: 1px solid var(--dv); border-radius: 12px; }
    .dcase.cur { border-color: var(--pr); }
    .dch { display:flex; align-items:center; gap: 8px; min-height: 40px; margin-right: -8px; }
    .dch b { flex:1; min-width:0; font-weight: 500; overflow-wrap: anywhere; }
    .dch small { font-size: 12px; line-height: 20px; padding: 0 8px; border-radius: 10px; color: var(--pr); background: color-mix(in srgb, var(--pr) 18%, transparent); }
    .dadd { display:flex; align-items:center; gap: 8px; margin-top: 12px; }
    .dadd select, .dadd input { flex:1; }
    #dep > .rsen, #dep > .pick { margin-top: 12px; }
    @media (max-width: 600px) {
      .dlg { width:100vw; height:100dvh; max-height:none; border-radius:0; padding-top: env(safe-area-inset-top, 0px); }
      header { padding-left: 4px; }
      .body { padding: 8px 16px 20px; }
      .err { margin: 0 16px 12px; }
      footer { padding-left: 8px; padding-right: 16px; }
      .seg button { padding: 0 8px; }
      label.tf { flex: 1 1 100px; width: auto; }
      .box, .panel { padding: 12px; }
      .panel .acts { margin-left: -8px; }
      .devs, .devs.np, .devs.n0 { grid-template-columns: minmax(0,1fr) 40px; grid-auto-flow: row dense; gap: 8px; }
      .devs .hd { display:none; }
      .devs .act { grid-column: 1 / 3; }
      .devs .act + .rm { grid-column: 2; grid-row: auto; }
      .devs .dn { grid-column: 1 / 2; }
      .devs .dn ~ .dn { margin-top: 8px; }
      .devs .act::before { content: attr(data-l); font-size: 12px; color: var(--st); width: 72px; flex:none; }
      .devs.cs, .devs.cs.two { grid-template-columns: minmax(0,1fr); }
      .devs.cs .act, .devs.cs .dn { grid-column: 1; }
      .devs.cs:not(.two) .act::before { content: none; }
    }
  `;

  // ------------------------------------------------------------------ editor dialog
  class SbcEditor {
    constructor(card, plan, isNew) {
      this.card = card;
      this.isNew = isNew;
      this.plan = clone(Object.assign({}, plan, { schedules: plan.schedules.map((s) => ({ id: s.id, entity_id: s.entity_id, tags: s.tags })) }));
      this.fillDep();
      this.orig = this.state();
      this.mode = detectMode(this.plan.days);
      this.sel = null;
      this.snap = Number(card._config.snap) || 15;
      this.host = document.createElement('div');
      this.host.setAttribute('data-sbc-editor', '');
      this.root = this.host.attachShadow({ mode: 'open' });
      // inherit HA theme variables from the card
      const cs = getComputedStyle(card);
      ['--primary-color', '--primary-text-color', '--secondary-text-color', '--card-background-color', '--ha-card-background',
        '--divider-color', '--error-color', '--text-primary-color', '--input-fill-color', '--mdc-text-field-fill-color', '--sbc-bar-color',
        '--ha-dialog-surface-background', '--ha-dialog-border-radius', '--ha-font-family-body', '--ha-color-on-primary-normal', '--ha-color-on-primary-loud',
        '--ha-color-fill-primary-loud-resting', '--ha-color-fill-primary-loud-hover']
        .forEach((v) => { const val = cs.getPropertyValue(v); if (val) this.host.style.setProperty(v, val.trim()); });
      this.host.style.colorScheme = card._dark() ? 'dark' : 'light';
      document.body.appendChild(this.host);
      this._onKey = (e) => { if (e.key === 'Escape') this.tryClose(); };
      window.addEventListener('keydown', this._onKey);
      this.render();
    }

    t(k, vars) { return this.card.t(k, vars); }
    get hass() { return this.card._hass; }
    ename(eid) { const s = this.hass && this.hass.states[eid]; return (s && s.attributes.friendly_name) || eid || ''; }

    /** row with icon, name and entity id */
    devHtml(eid, name, id = true) {
      return `<div class="dn">${eid ? iconHtml(this.hass, eid) : ''}<div class="dt"><div>${esc(name || this.ename(eid))}</div>${id ? `<small>${esc(eid)}</small>` : ''}</div></div>`;
    }
    rowName(d) { return d.entity ? this.ename(d.entity) : this.specLabel('', d.start || d.end || { type: 'raw', action: {} }); }
    /** setting with title, description and a switch */
    switchHtml(id, on, title, text, cls = '') {
      return `<label class="own ${cls}"><span>${esc(this.t(title))}${text ? `<small>${esc(this.t(text))}</small>` : ''}</span><span class="sw"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><i></i></span></label>`;
    }

    state() { return JSON.stringify({ n: this.plan.name, d: this.plan.days, v: this.plan.devices, h: this.plan.hold !== false, r: this.plan.rule || null, p: this.plan.dep || null }); }
    dirty() { return this.state() !== this.orig; }
    tryClose() { if (!this.dirty() || window.confirm(this.t('confirm_discard'))) this.close(); }
    close() {
      window.removeEventListener('keydown', this._onKey);
      this.host.remove();
      this.card._editor = null;
    }

    hourH() { return clamp(Math.round((window.innerHeight * 0.5) / 24), 14, 26); }
    groups() { return GROUPS[this.mode]; }
    colBars(ci) { return this.plan.days[this.groups()[ci][0]]; }
    /** columns that contain the day after (1) or the day before (-1) a day of this column */
    colsNext(ci, step) { return [...new Set(this.groups()[ci].map((d) => this.groups().findIndex((g) => g.includes((d + step + 7) % 7))))]; }
    /** bars of the day before that last until this column: [{ c = column, b, i }], the shortest one on top */
    nightBars(ci) {
      return this.colsNext(ci, -1).flatMap((c) => this.colBars(c).map((b, i) => ({ c, b, i }))).filter((x) => x.b.e > 1440).sort((x, y) => y.b.e - x.b.e);
    }
    /** earliest start and latest end (> 1440 = next day) of a bar between the others */
    limits(ci, b) {
      const bars = this.colBars(ci);
      const i = bars.indexOf(b);
      const first = (c) => { const x = this.colBars(c).find((y) => y !== b); return x ? x.s : 1440; };
      return {
        lo: bars[i - 1] ? bars[i - 1].e : Math.max(0, ...this.nightBars(ci).filter((x) => x.b !== b).map((x) => x.b.e - 1440)),
        hi: bars[i + 1] ? bars[i + 1].s : 1440 + Math.min(...this.colsNext(ci, 1).map(first)),
      };
    }
    /** pairs of bars that end and start at midnight and could be one bar: [{ d, b, x = bar of the next day }] */
    midnightPairs(bar) {
      const own = (b) => (b.custom ? canonList(b.custom.start) + canonList(b.custom.end) : '') + (b.from || '');
      const pairs = this.plan.days.flatMap((bars, d) => bars.filter((b) => !b.pt && b.e === 1440)
        .flatMap((b) => this.plan.days[(d + 1) % 7].filter((x) => !x.pt && x.s === 0 && x.e <= b.s - 2 && own(x) === own(b)).map((x) => ({ d, b, x }))));
      const hit = pairs.find((p) => p.b === bar || p.x === bar);
      return hit ? pairs.filter((p) => p.b.s === hit.b.s && p.x.e === hit.x.e && own(p.b) === own(hit.b)) : [];
    }
    commitCol(ci) {
      const g = this.groups()[ci];
      const bars = this.plan.days[g[0]].sort((a, b) => a.s - b.s);
      for (const d of g.slice(1)) this.plan.days[d] = clone(bars);
    }
    colLabel(g) {
      const T = this.t('days');
      if (g.length === 7) return this.t('daily');
      if (g.length === 5) return this.t('workdays');
      if (g.length === 2) return this.t('weekend');
      return T[g[0]];
    }

    render() {
      const t = (k) => esc(this.t(k));
      const rule = this.plan.rule;
      this.root.innerHTML = `
        <style>${EDITOR_CSS}</style>
        <div class="bd"></div>
        <div class="dlg" role="dialog" aria-modal="true">
          <header><button class="x" id="x" aria-label="${t('cancel')}">${svg('close')}</button><h2>${t(rule ? (this.isNew ? 'new_rule' : 'edit_rule') : (this.isNew ? 'new_plan' : 'edit_plan'))}</h2></header>
          <div class="body">
            ${this.isNew ? `<div class="seg" id="kind">${['plan', 'rule'].map((k) => `<button data-k="${k}" class="${(k === 'rule') === !!rule ? 'on' : ''}">${t('kind_' + k)}</button>`).join('')}</div>` : ''}
            <label class="f"><span>${t('name')}</span><input id="name" autocomplete="off" placeholder="${t(rule ? 'rule_name_ph' : 'name_ph')}" value="${esc(this.plan.name)}"></label>
            ${rule ? '<div id="rule"></div>' : `<div class="seg" id="mode">
              ${['daily', 'week', 'single'].map((m) => `<button data-m="${m}" class="${this.mode === m ? 'on' : ''}">${t('mode_' + m)}</button>`).join('')}
            </div>
            <div id="grid"></div>
            <div class="hint">${t(window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 'hint_touch' : 'hint')}<br>${t('hint_night')}</div>
            <div id="panel"></div>`}
            <h3>${t('devices')}</h3>
            <div id="devices"></div>
            ${rule ? '' : '<div id="dep"></div>'}
            ${rule ? `<div class="hint">${t('rule_hint')}</div>` : this.switchHtml('hold', this.plan.hold !== false, 'hold', 'hold_hint', 'hold')}
          </div>
          <div class="err" id="err" role="alert"></div>
          <footer>
            ${this.isNew ? '' : `<button class="b d" id="del">${t(rule ? 'delete_rule' : 'delete_plan')}</button>`}
            <span class="sp"></span>
            <button class="b" id="cancel">${t('cancel')}</button>
            <button class="b p" id="save">${t('save')}</button>
          </footer>
        </div>`;
      const $ = (id) => this.root.getElementById(id);
      $('x').onclick = () => this.tryClose();
      $('cancel').onclick = () => this.tryClose();
      $('save').onclick = () => this.save();
      if ($('del')) $('del').onclick = () => this.del();
      $('name').oninput = (e) => { this.plan.name = e.target.value; };
      // an old error message disappears with the next input (capture: before the field's own handler)
      for (const ev of ['input', 'change']) this.root.querySelector('.body').addEventListener(ev, () => this.showErr(null), true);
      if ($('kind')) $('kind').onclick = (e) => { const b = e.target.closest('button'); if (b) this.setKind(b.dataset.k); };
      if (rule) {
        this.renderRule();
        this.renderDevices();
        return;
      }
      $('hold').onchange = (e) => { this.plan.hold = e.target.checked; };
      $('mode').onclick = (e) => { const b = e.target.closest('button'); if (b) this.setMode(b.dataset.m); };
      $('grid').addEventListener('pointerdown', (e) => this.onDown(e));
      $('grid').addEventListener('contextmenu', (e) => e.preventDefault());
      // while a touch drag is active, stop the page from scrolling
      $('grid').addEventListener('touchmove', (e) => { if (this._touchDrag && e.cancelable) e.preventDefault(); }, { passive: false });
      this.renderGrid();
      this.renderPanel();
      this.renderDevices();
    }

    /** new plan: switch between time schedule and rule, entered values are kept */
    setKind(k) {
      if ((k === 'rule') === !!this.plan.rule) return;
      this.clearDep();
      if (k === 'rule') this.plan.rule = this._rule || { sensor: '', on: '', off: '', from: null, to: null };
      else { this._rule = this.plan.rule; this.plan.rule = null; }
      this.render();
    }

    renderRule() {
      const el = this.root.getElementById('rule');
      const t = (k) => esc(this.t(k));
      const r = this.plan.rule;
      const st = r.sensor && this.hass.states[r.sensor];
      const unit = esc((st && st.attributes.unit_of_measurement) || '');
      const win = r.from != null || r.to != null;
      const tv = (m) => (m == null ? '' : m2t(m).slice(0, 5));
      el.innerHTML = `
        <h3>${t('sensor')}</h3>
        ${r.sensor ? `<div class="rsen">${this.devHtml(r.sensor)}
          <b>${esc(this.card._sensorText(r.sensor))}</b><button class="b" id="rchg">${t('change')}</button></div>` : this.pickerHtml('rsens', 'add_sensor')}
        <h3>${t('rule_when')}</h3>
        <div class="rth">
          ${['on', 'off'].map((k) => `<label class="f u"><span id="rl${k}"></span><input type="number" step="any" id="r${k}" value="${esc(r[k])}"><em>${unit}</em></label>`).join('')}
        </div>
        ${this.switchHtml('rwin', win, 'rule_window', 'rule_window_hint')}
        ${win ? `<div class="rth"><label class="f tf"><span>${t('from')}</span><input type="time" id="rfrom" value="${tv(r.from)}"></label><label class="f tf"><span>${t('to')}</span><input type="time" id="rto" value="${tv(r.to)}"></label></div>` : ''}`;
      const $ = (id) => this.root.getElementById(id);
      // the direction follows from the two values
      const labels = () => {
        const a = num(r.on);
        const b = num(r.off);
        const w = (below) => (a == null || b == null || a === b ? '' : ` ${this.t(below ? 'below' : 'above')}`);
        $('rlon').textContent = this.t('on') + w(a < b);
        $('rloff').textContent = this.t('off') + w(a > b);
      };
      labels();
      for (const k of ['on', 'off']) $(`r${k}`).oninput = (e) => { r[k] = e.target.value; labels(); };
      $('rwin').onchange = (e) => { r.from = e.target.checked ? 1320 : null; r.to = e.target.checked ? 360 : null; this.renderRule(); };
      if (win) {
        $('rfrom').onchange = (e) => { r.from = t2m(e.target.value); };
        $('rto').onchange = (e) => { const m = t2m(e.target.value); r.to = m === 0 ? 1440 : m; };
      }
      if (r.sensor) $('rchg').onclick = () => { r.sensor = ''; this.renderRule(); };
      else this.attachPicker('rsens', new Set(), (v) => { r.sensor = v; this.renderRule(); }, (eid) => isNumSensor(this.hass.states[eid], eid));
    }

    setMode(m) {
      if (m === this.mode) return;
      const target = GROUPS[m];
      const differs = target.some((g) => g.some((d) => dayKey(this.plan.days[d]) !== dayKey(this.plan.days[g[0]])));
      if (differs && !window.confirm(this.t('confirm_mode'))) return;
      for (const g of target) for (const d of g.slice(1)) this.plan.days[d] = clone(this.plan.days[g[0]]);
      this.mode = m;
      this.sel = null;
      this.root.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
      this.renderGrid();
      this.renderPanel();
    }

    renderGrid() {
      const H = this.hourH();
      const gs = this.groups();
      const now = new Date();
      const today = (now.getDay() + 6) % 7;
      const nowM = now.getHours() * 60 + now.getMinutes();
      const hours = [];
      for (let h = 1; h < 24; h++) if (H >= 18 || h % 2 === 0) hours.push(`<div class="hl" style="top:${h * H}px">${String(h).padStart(2, '0')}:00</div>`);
      this.root.getElementById('grid').innerHTML = `
        <div class="grid" style="--h:${H}px;--n:${gs.length}">
          <div class="gh"><div></div>${gs.map((g) => `<div class="ch${gs.length > 1 && g.includes(today) ? ' td' : ''}">${esc(this.colLabel(g))}</div>`).join('')}</div>
          <div class="gb">
            <div class="tc" style="height:${24 * H}px">${hours.join('')}</div>
            ${gs.map((g, ci) => `<div class="col${gs.length > 1 && g.includes(today) ? ' td' : ''}" data-col="${ci}" style="height:${24 * H}px">${this.colHtml(ci)}${g.includes(today) ? `<div class="now" style="top:${(nowM / 60) * H}px"></div>` : ''}</div>`).join('')}
          </div>
        </div>`;
    }

    colHtml(ci) {
      const H = this.hourH();
      const nights = this.nightBars(ci).map(({ c, b, i }) => {
        const h = ((b.e - 1440) / 60) * H;
        const cls = `${b.custom ? ' c' : ''}${b.from ? ' skipd' : ''}${this.sel && this.sel.bar === b ? ' sel' : ''}`;
        return `<div class="bar n2${cls}${h < 30 ? ' sm' : ''}" data-i="${i}" data-c="${c}" style="top:0;height:${h}px">${h >= 16 ? `<span>–${fmt(b.e)}</span>` : ''}</div>`;
      }).join('');
      const today = todayStr();
      return nights + this.colBars(ci).map((b, i) => {
        const sel = this.sel && this.sel.ci === ci && this.sel.bar === b;
        const cls = `${b.custom ? ' c' : ''}${b.from && b.from > today ? ' skipd' : ''}${sel ? ' sel' : ''}${b.e > 1440 ? ' n1' : ''}`;
        if (b.pt) return `<div class="bar pt${cls}" data-i="${i}" style="top:${(b.s / 60) * H - 9}px"><span>${fmt(b.s)}</span></div>`;
        const h = ((Math.min(b.e, 1440) - b.s) / 60) * H;
        return `<div class="bar${cls}${h < 30 ? ' sm' : ''}" data-i="${i}" style="top:${(b.s / 60) * H}px;height:${h}px">${h >= 16 ? `<span>${this.mode === 'single' && window.innerWidth < 600 ? fmt(b.s) : `${fmt(b.s)}–${fmt(b.e)}`}</span>` : ''}</div>`;
      }).join('');
    }

    /** a bar over midnight is visible in several columns */
    refreshCols() {
      this.root.querySelectorAll('.col').forEach((col) => {
        const now = col.querySelector('.now');
        col.innerHTML = this.colHtml(Number(col.dataset.col));
        if (now) col.appendChild(now);
      });
    }

    // touch: a swipe scrolls; hold ~300 ms to drag (create/move/resize); a short tap selects or creates
    onDown(e) {
      const col = e.target.closest('.col');
      if (!col || e.button > 0) return;
      if (e.pointerType !== 'touch') { e.preventDefault(); this.startOp(e, e.target); return; }
      const tgt = e.target;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let done = false;
      const end = () => {
        done = true;
        clearTimeout(tm);
        window.removeEventListener('pointermove', pm);
        window.removeEventListener('pointerup', pu);
        window.removeEventListener('pointercancel', end);
      };
      const pm = (ev) => { if (ev.pointerId === e.pointerId && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) end(); };
      const pu = (ev) => {
        if (ev.pointerId !== e.pointerId || done) return;
        end();
        const up = this.startOp(e, tgt);
        if (up) up();
      };
      const tm = setTimeout(() => {
        if (done) return;
        end();
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (err) { /* ignore */ } }
        this._touchDrag = true;
        this.startOp(e, tgt);
      }, 300);
      window.addEventListener('pointermove', pm);
      window.addEventListener('pointerup', pu);
      window.addEventListener('pointercancel', end);
    }

    startOp(e, tgt) {
      const col = tgt.closest('.col');
      const barEl = tgt.closest('.bar');
      // the piece after midnight belongs to the column of the day before
      const night = !!barEl && barEl.dataset.c != null;
      const ci = Number(night ? barEl.dataset.c : col.dataset.col);
      const bars = this.colBars(ci);
      const H = this.hourH();
      const snap = this.snap;
      const rect = col.getBoundingClientRect();
      const rawMin = (y) => ((y - rect.top) / H) * 60;
      const snapMin = (y) => clamp(Math.round(rawMin(y) / snap) * snap, 0, 1440);
      let op;
      if (barEl) {
        const b = bars[Number(barEl.dataset.i)];
        const br = barEl.getBoundingClientRect();
        const off = e.clientY - br.top;
        const edge = Math.min(10, br.height / 3);
        op = { kind: b.pt ? 'mv' : off < edge && !night ? 'rs' : off > br.height - edge && (night || b.e <= 1440) ? 're' : 'mv', bar: b, orig: { s: b.s, e: b.e }, y0: e.clientY, moved: false };
      } else {
        const m0 = clamp(Math.floor(rawMin(e.clientY) / snap) * snap, 0, 1440 - snap);
        let lo = Math.max(0, ...this.nightBars(ci).map((x) => x.b.e - 1440));
        let hi = 1440;
        if (m0 < lo) return;
        for (const b of bars) {
          if (b.e <= m0) lo = Math.max(lo, b.e);
          else if (b.s > m0) hi = Math.min(hi, b.s);
          else return; // inside a bar (rounding)
        }
        if (hi - m0 < snap) return;
        const nb = { s: m0, e: m0 + snap };
        bars.push(nb);
        bars.sort((a, b) => a.s - b.s);
        op = { kind: 'new', bar: nb, anchor: m0, lo, hi, y0: e.clientY, moved: false };
      }
      try { col.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone (tap) */ }
      const move = (ev) => {
        if (Math.abs(ev.clientY - op.y0) > 3) op.moved = true;
        if (!op.moved) return;
        const b = op.bar;
        // a bar only gets over midnight with the time fields, then it can be moved and resized there too
        const lim = op.kind === 'new' ? op : this.limits(ci, b);
        const lo = lim.lo;
        const hi = op.orig && op.orig.e > 1440 ? lim.hi : Math.min(lim.hi, 1440);
        const m = snapMin(ev.clientY);
        if (op.kind === 'mv') {
          const dur = op.orig.e - op.orig.s;
          const d = Math.round((((ev.clientY - op.y0) / H) * 60) / snap) * snap;
          b.s = clamp(op.orig.s + d, lo, Math.min(hi - dur, b.pt ? 1439 : 1440 - Math.min(snap, dur)));
          b.e = b.s + dur;
        } else if (op.kind === 'rs') {
          b.s = clamp(m, Math.max(lo, b.e - 1440 + snap), Math.min(b.e, 1440) - snap);
        } else if (op.kind === 're') {
          b.e = night ? clamp(1440 + m, 1440, Math.min(hi, b.s + 1440 - snap)) : clamp(m, b.s + snap, hi);
        } else if (m > op.anchor) {
          b.s = op.anchor;
          b.e = clamp(m, op.anchor + snap, hi);
        } else {
          b.s = clamp(m, lo, op.anchor);
          b.e = Math.min(op.anchor + snap, hi);
        }
        this.refreshCols();
      };
      const up = () => {
        this._touchDrag = false;
        col.removeEventListener('pointermove', move);
        col.removeEventListener('pointerup', up);
        col.removeEventListener('pointercancel', up);
        if (op.kind === 'new' && !op.moved) op.bar.e = Math.min(op.anchor + 60, op.hi);
        if (!op.moved && op.kind !== 'new' && this.sel && this.sel.bar === op.bar) this.sel = null;
        else this.sel = { ci, bar: op.bar };
        this.commitCol(ci);
        this.renderGrid();
        this.renderPanel();
        // tap on a bar: bring its details into view
        const pn = this.sel && !op.moved && op.kind !== 'new' && this.root.querySelector('.panel');
        if (pn) requestAnimationFrame(() => pn.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      };
      col.addEventListener('pointermove', move);
      col.addEventListener('pointerup', up);
      col.addEventListener('pointercancel', up);
      return up;
    }

    renderPanel() {
      const el = this.root.getElementById('panel');
      const s = this.sel;
      if (!s || !this.colBars(s.ci).includes(s.bar)) { this.sel = null; el.innerHTML = ''; return; }
      const b = s.bar;
      const t = (k) => esc(this.t(k));
      const pairs = this.midnightPairs(b);
      const rows = b.custom ? this.customRows(b) : [];
      const rowHtml = rows.map((d, i) => `
        ${this.devHtml(d.entity, this.rowName(d))}
        ${this.actCell(d, i, 'start')}
        ${b.pt ? '' : this.actCell(d, i, 'end')}
        <button class="rm" data-rm="${i}" title="${esc(this.t('remove'))}" aria-label="${esc(this.t('remove'))}">${svg('close')}</button>`).join('');
      el.innerHTML = `<div class="panel">
          <div class="seg sm" id="pkind"><button data-k="r" class="${b.pt ? '' : 'on'}">${t('kind_range')}</button><button data-k="p" class="${b.pt ? 'on' : ''}">${t('kind_point')}</button></div>
          ${b.pt
            ? `<label class="f tf"><span>${t('at')}</span><input type="time" id="ps" step="300" value="${fmt(b.s)}"></label>`
            : `<label class="f tf"><span>${t('from')}</span><input type="time" id="ps" step="300" value="${fmt(b.s)}"></label>
               <label class="f tf"><span>${t(b.e > 1440 ? 'to_next' : 'to')}</span><input type="time" id="pe" step="300" value="${m2t(b.e).slice(0, 5)}"></label>`}
          ${pairs.length ? `<button class="b" id="pjoin">${t('join')}</button>` : ''}
          <div class="acts">${this.mode !== 'daily' ? `<button class="b" id="pcopy">${svg('copy')}${t('copy_day')}</button>` : ''}
          <button class="b d" id="pdel">${svg('del')}${t('delete_bar')}</button></div>
          ${this.card._config.allow_skip || b.from ? `<div class="seg sm" id="pskip">${[['on', 'bar_active'], ['once', 'bar_once'], ['off', 'bar_off']].map(([x, k]) => `<button data-x="${x}" class="${(!b.from ? 'on' : b.from >= OFF_DATE ? 'off' : 'once') === x ? 'on' : ''}">${t(k)}</button>`).join('')}</div>
            ${b.from && b.from < OFF_DATE ? `<span class="note2">${esc(this.t('bar_back', { d: this.card.fmtDate(b.from) }))}</span>` : ''}` : ''}
          ${this.switchHtml('pown', !!b.custom, 'own_actions', b.custom ? 'own_hint' : '')}
          ${b.custom ? `<div class="devs${b.pt ? ' np' : ''}" id="pdevs">${rowHtml}</div>
            ${this.pickerHtml('padd')}` : ''}
        </div>`;
      const $ = (id) => this.root.getElementById(id);
      const onTime = () => {
        const ns = t2m($('ps').value);
        let ne = b.pt ? (ns == null ? null : ns + 1) : t2m($('pe').value);
        // an end before the start is on the next day
        if (ns != null && ne != null && ne < ns) ne += 1440;
        const { lo, hi } = this.limits(s.ci, b);
        if (ns == null || ne == null || ns === ne || ns < lo || ne > hi) { this.showErr('err_time'); this.renderPanel(); return; }
        this.showErr(null);
        const relabel = ne > 1440 !== b.e > 1440 || ne === 1440 || b.e === 1440;
        b.s = ns; b.e = ne;
        this.commitCol(s.ci);
        this.renderGrid();
        if (relabel) this.renderPanel();
      };
      if ($('pjoin')) $('pjoin').onclick = () => {
        for (const { d, b: x, x: y } of pairs) {
          x.e = 1440 + y.e;
          const next = this.plan.days[(d + 1) % 7];
          next.splice(next.indexOf(y), 1);
        }
        // without the second part other days may be equal now
        this.mode = detectMode(this.plan.days);
        this.root.querySelectorAll('#mode button').forEach((x) => x.classList.toggle('on', x.dataset.m === this.mode));
        const ci = this.groups().findIndex((g) => g.includes(pairs[0].d));
        this.sel = { ci, bar: this.colBars(ci).find((x) => x.s === pairs[0].b.s) };
        this.renderGrid();
        this.renderPanel();
      };
      $('ps').onchange = onTime;
      if ($('pe')) $('pe').onchange = onTime;
      $('pkind').onclick = (e) => {
        const k = e.target.closest('button') && e.target.closest('button').dataset.k;
        if (!k || (k === 'p') === !!b.pt) return;
        if (k === 'p') {
          b.pt = true;
          b.e = b.s + 1;
          if (b.custom) b.custom.end = [];
        } else {
          const ne = Math.min(b.s + 60, this.limits(s.ci, b).hi, 1440);
          if (ne - b.s < 2) { this.showErr('err_time'); return; }
          delete b.pt;
          b.e = ne;
        }
        this.showErr(null);
        this.commitCol(s.ci);
        this.renderGrid();
        this.renderPanel();
      };
      if ($('pskip')) $('pskip').onclick = (e) => {
        const x = e.target.closest('button') && e.target.closest('button').dataset.x;
        if (!x) return;
        if (x === 'on') delete b.from;
        else b.from = x === 'off' ? OFF_DATE : nextFrom(this.groups()[s.ci], b);
        this.commitCol(s.ci);
        this.renderGrid();
        this.renderPanel();
      };
      $('pown').onchange = () => {
        if ($('pown').checked) {
          this.setCustom(b, clone(this.plan.devices).map((d) => Object.assign(d, { start: d.start || this.firstCase(d, 'start'), end: d.end || this.firstCase(d, 'end') })));
        }
        else { delete b.custom; this.commitCol(s.ci); }
        this.renderGrid();
        this.renderPanel();
      };
      if (b.custom) {
        const box = $('pdevs');
        box.querySelectorAll('select[data-s]').forEach((sel) => {
          sel.onchange = () => {
            const [i, which] = sel.dataset.s.split(':');
            const dev = rows[Number(i)];
            if (!sel.value) dev[which] = null;
            else if (sel.value !== 'raw') {
              const def = actionsFor(dev.entity).find((a) => a.type === sel.value);
              dev[which] = def.field ? { type: def.type, value: def.def } : { type: def.type };
            }
            this.setCustom(b, rows);
            this.renderPanel();
          };
        });
        box.querySelectorAll('input[data-v]').forEach((inp) => {
          inp.onchange = () => {
            const [i, which] = inp.dataset.v.split(':');
            rows[Number(i)][which].value = inp.value;
            this.setCustom(b, rows);
          };
        });
        box.querySelectorAll('[data-rm]').forEach((btn) => {
          btn.onclick = () => { rows.splice(Number(btn.dataset.rm), 1); this.setCustom(b, rows); this.renderPanel(); };
        });
        this.attachPicker('padd', new Set(rows.map((d) => d.entity)), (v) => {
          rows.push({ entity: v, start: defaultSpec(v, 'start'), end: defaultSpec(v, 'end') });
          this.setCustom(b, rows);
          this.renderPanel();
        });
      }
      $('pdel').onclick = () => {
        const bars = this.colBars(s.ci);
        bars.splice(bars.indexOf(b), 1);
        this.commitCol(s.ci);
        this.sel = null;
        this.renderGrid();
        this.renderPanel();
      };
      if ($('pcopy')) $('pcopy').onclick = () => {
        const src = clone(this.colBars(s.ci));
        for (let d = 0; d < 7; d++) this.plan.days[d] = clone(src);
        this.sel = null;
        this.renderGrid();
        this.renderPanel();
      };
    }

    /** custom action lists of a bar -> editable rows {entity, start, end} */
    customRows(b) {
      const rows = [];
      const put = (list, which) => (list || []).forEach((a) => {
        const r = decode(a);
        let row = r.eid ? rows.find((x) => x.entity === r.eid && !x[which]) : null;
        if (!row) { row = { entity: r.eid, start: null, end: null }; rows.push(row); }
        row[which] = r.spec;
      });
      put(b.custom.start, 'start');
      put(b.custom.end, 'end');
      return rows;
    }

    setCustom(b, rows) {
      const enc = (which) => rows.filter((d) => d[which]).map((d) => encode(d.entity, d[which])).filter(Boolean);
      b.custom = { start: enc('start'), end: b.pt ? [] : enc('end') };
      this.commitCol(this.sel.ci);
    }

    specLabel(eid, spec) {
      if (spec.type === 'raw') return spec.action.service || '?';
      return this.t(spec.type);
    }

    actLabel(which) { return this.plan.rule ? (which === 'start' ? 'rule_on' : 'rule_off') : (which === 'start' ? 'at_start' : 'at_end'); }

    actCell(dev, idx, which) {
      const spec = dev[which];
      const list = actionsFor(dev.entity);
      const opts = [`<option value="">${esc(this.t('none'))}</option>`];
      if (spec && spec.type === 'raw') opts.push(`<option value="raw" selected>${esc(this.specLabel(dev.entity, spec))}</option>`);
      if (dev.entity) for (const a of list) opts.push(`<option value="${a.type}"${spec && spec.type === a.type ? ' selected' : ''}>${esc(this.t(a.type))}</option>`);
      const def = spec && list.find((a) => a.type === spec.type);
      let val = '';
      if (def && def.field) {
        val = def.text
          ? `<input data-v="${idx}:${which}" value="${esc(spec.value)}">`
          : `<input type="number" data-v="${idx}:${which}" value="${esc(spec.value)}" ${def.min != null ? `min="${def.min}"` : ''} ${def.max != null ? `max="${def.max}"` : ''} step="${def.step || 'any'}">${def.unit ? `<small>${esc(def.unit)}</small>` : ''}`;
      }
      return `<div class="act" data-l="${esc(this.t(this.actLabel(which)))}"><select data-s="${idx}:${which}">${opts.join('')}</select>${val}</div>`;
    }

    renderDevices() {
      const el = this.root.getElementById('devices');
      const t = (k) => esc(this.t(k));
      const devs = this.plan.devices;
      // actions that depend on the state are set per state below
      const cols = ['start', 'end'].filter((w) => this.plan.rule || !depOn(this.plan, w));
      const rows = devs.map((d, i) => `
        ${this.devHtml(d.entity, this.rowName(d))}
        ${cols.map((w) => this.actCell(d, i, w)).join('')}
        <button class="rm" data-rm="${i}" title="${esc(this.t('remove'))}" aria-label="${esc(this.t('remove'))}">${svg('close')}</button>`).join('');
      const states = (this.hass && this.hass.states) || {};
      const used = new Set(devs.map((d) => d.entity));
      el.innerHTML = `
        <div class="${devs.length ? 'box' : ''}"><div class="devs${[' n0', ' np', ''][cols.length]}">
          ${devs.length && cols.length ? `<div class="hd">${t('device')}</div>${cols.map((w) => `<div class="hd">${t(this.actLabel(w))}</div>`).join('')}<div class="hd"></div>` : ''}
          ${rows}
        </div>
        ${this.pickerHtml('add')}</div>`;
      this.wireActs(el, (i) => devs[Number(i)], () => this.renderDevices());
      el.querySelectorAll('[data-rm]').forEach((b) => {
        b.onclick = () => {
          const [x] = devs.splice(Number(b.dataset.rm), 1);
          if (this.plan.dep) for (const k of this.plan.dep.cases) k.devices = k.devices.filter((d) => d.entity !== x.entity);
          this.renderDevices();
        };
      });
      this.attachPicker('add', used, (v) => {
        const row = { entity: v, start: defaultSpec(v, 'start'), end: defaultSpec(v, 'end') };
        const dep = !this.plan.rule && this.plan.dep;
        if (dep && dep.entity) {
          for (const k of dep.cases) k.devices.push(clone(row));
          normDep(dep);
          for (const w of ['start', 'end']) if (depOn(this.plan, w)) row[w] = null;
        }
        devs.push(row);
        this.renderDevices();
      }, (eid) => this.allowed(eid) && !(this.plan.rule && actionsFor(eid).every(isOneShot)));
      if (!this.plan.rule) this.renderDep();
    }

    /** selects and value fields of the action cells; get(idx) returns the row {entity, start, end} */
    wireActs(el, get, redraw) {
      el.querySelectorAll('select[data-s]').forEach((s) => {
        s.onchange = () => {
          const [i, which] = s.dataset.s.split(':');
          const dev = get(i);
          if (!s.value) dev[which] = null;
          else if (s.value !== 'raw') {
            const def = actionsFor(dev.entity).find((a) => a.type === s.value);
            dev[which] = def.field ? { type: def.type, value: def.def } : { type: def.type };
          }
          redraw();
        };
      });
      el.querySelectorAll('input[data-v]').forEach((inp) => {
        inp.onchange = () => {
          const [i, which] = inp.dataset.v.split(':');
          get(i)[which].value = inp.value;
        };
      });
    }

    /** one row per device in every state; states without any action are not stored, show them again */
    fillDep() {
      const dep = this.plan.dep;
      if (!dep || !dep.entity) return;
      const v = depValues(this.hass.states[dep.entity], dep.entity);
      if (v.complete && !this.plan.devices.some((d) => ['start', 'end'].some((w) => depOn(this.plan, w) && d[w]))) {
        for (const x of v.list) if (!dep.cases.some((k) => k.value === x)) dep.cases.push({ value: x, devices: [] });
      }
      dep.cases.sort((a, b) => (v.list.indexOf(a.value) + 1 || 1e3) - (v.list.indexOf(b.value) + 1 || 1e3));
      for (const k of dep.cases) for (const d of this.plan.devices) if (!k.devices.some((x) => x.entity === d.entity)) k.devices.push({ entity: d.entity });
      normDep(dep);
    }

    setDepEntity(eid) {
      const st = this.hass.states[eid];
      const v = depValues(st, eid);
      const cur = st && !['unavailable', 'unknown'].includes(st.state) ? [st.state] : [];
      const values = v.list.length && v.list.length <= 8 ? v.list : cur;
      this.plan.dep.entity = eid;
      this.plan.dep.cases = values.map((value) => ({ value, devices: this.plan.devices.map((d) => ({ entity: d.entity })) }));
      for (const w of ['start', 'end']) if (depOn(this.plan, w)) this.toCases(w);
      normDep(this.plan.dep);
      this.renderDevices();
    }

    /** the actions entered so far are the starting point for every state */
    toCases(which) {
      for (const d of this.plan.devices) {
        const spec = d[which] || (which === 'start' && d.entity ? defaultSpec(d.entity, 'start') : null);
        for (const x of this.plan.dep.cases.flatMap((k) => k.devices)) if (x.entity === d.entity) x[which] = clone(spec);
        d[which] = null;
      }
    }

    firstCase(d, which) {
      const x = this.plan.dep && this.plan.dep.cases.flatMap((k) => k.devices).find((y) => y.entity === d.entity && y[which]);
      return x ? clone(x[which]) : null;
    }

    /** start or end action: depends on the state, or back to one action for all states (take the first one) */
    setDep(which, on) {
      if (!this.plan.dep) this.plan.dep = { entity: '', cases: [], start: false };
      const dep = this.plan.dep;
      if (on === depOn(this.plan, which)) return;
      dep[which] = on;
      if (dep.entity && on) this.toCases(which);
      if (!on) for (const d of this.plan.devices) d[which] = d[which] || this.firstCase(d, which);
      if (depOn(this.plan, 'start') || depOn(this.plan, 'end')) normDep(dep);
      else this.plan.dep = null;
    }

    clearDep() { for (const w of ['start', 'end']) if (depOn(this.plan, w)) this.setDep(w, false); }

    renderDep() {
      const el = this.root.getElementById('dep');
      const t = (k) => esc(this.t(k));
      const dep = this.plan.dep;
      const st = dep && dep.entity ? this.hass.states[dep.entity] : null;
      const known = dep && dep.entity ? depValues(st, dep.entity) : { list: [] };
      const listed = (v) => dep.cases.some((k) => k.value.toLowerCase() === v.toLowerCase());
      const devs = this.plan.devices;
      const cols = ['start', 'end'].filter((w) => depOn(this.plan, w));
      const head = cols.length < 2 ? '' : `<div class="hd">${t('device')}</div>${cols.map((w) => `<div class="hd">${t(this.actLabel(w))}</div>`).join('')}`;
      const blocks = [];
      if (dep && dep.entity) {
        dep.cases.forEach((k, ci) => blocks.push({ id: `c${ci}`, ci, title: this.card._stateText(dep.entity, k.value), cur: !!st && st.state.toLowerCase() === k.value.toLowerCase(),
          row: (di) => k.devices.find((x) => x.entity === devs[di].entity) || { entity: devs[di].entity } }));
        if (!known.complete || known.list.some((v) => !listed(v)) || devs.some((d) => cols.some((w) => d[w]))) {
          blocks.push({ id: 'o', title: this.t('dep_other'), cur: !!st && !['unavailable', 'unknown'].includes(st.state) && !listed(st.state), row: (di) => devs[di] });
        }
      }
      const rest = known.list.filter((v) => dep && !listed(v));
      const draft = st && !rest.includes(st.state) && !listed(st.state) && !['unavailable', 'unknown'].includes(st.state) ? st.state : '';
      el.innerHTML = `${this.switchHtml('depon', cols.includes('start'), 'dep', cols.includes('start') ? 'dep_hint' : dep ? '' : 'dep_short', 'dep')}
        ${this.switchHtml('depend', cols.includes('end'), 'dep_end', cols.includes('end') ? 'dep_end_hint' : '', 'dep')}
        ${!dep ? '' : !dep.entity ? this.pickerHtml('depent', 'dep_pick') : `
        <div class="rsen">${this.devHtml(dep.entity)}
          <b>${esc(st ? this.card._stateText(dep.entity, st.state) : this.t('no_value'))}</b><button class="b" id="depchg">${t('change')}</button></div>
        ${blocks.map((b) => `<div class="dcase${b.cur ? ' cur' : ''}"><div class="dch"><b>${esc(b.title)}</b>${b.cur ? `<small>${t('dep_now')}</small>` : ''}${b.ci == null ? '' : `<button class="rm" data-cx="${b.ci}" title="${esc(this.t('remove'))}" aria-label="${esc(this.t('remove'))}">${svg('close')}</button>`}</div>
          <div class="devs cs${head ? ' two' : ''}">${head}${devs.map((d, di) => (d.entity ? `${this.devHtml(d.entity, '', false)}${cols.map((w) => this.actCell(b.row(di), `${b.id}_${di}`, w)).join('')}` : '')).join('')}</div></div>`).join('')}
        ${rest.length ? `<div class="dadd"><select id="depsel"><option value="">${t('dep_add')}</option>${rest.map((v) => `<option value="${esc(v)}">${esc(this.card._stateText(dep.entity, v))}</option>`).join('')}</select></div>` : ''}
        ${known.complete ? '' : `<div class="dadd"><input id="depval" placeholder="${t('dep_add')}" value="${esc(draft)}"><button class="rm" id="depplus" aria-label="${t('dep_add')}">${svg('plus')}</button></div>`}`}`;
      const $ = (id) => this.root.getElementById(id);
      for (const [id, w] of [['depon', 'start'], ['depend', 'end']]) $(id).onchange = (e) => { this.setDep(w, e.target.checked); this.renderDevices(); };
      if (!dep) return;
      if (!dep.entity) {
        this.attachPicker('depent', new Set(), (v) => this.setDepEntity(v), (eid) => isDepEntity(this.hass.states[eid], eid));
        return;
      }
      $('depchg').onclick = () => { this.clearDep(); for (const w of cols) this.setDep(w, true); this.renderDevices(); };
      const add = (v) => {
        const value = String(v || '').trim();
        if (!value || listed(value)) return;
        const first = (d, w) => (d[w] ? clone(d[w]) : d.entity ? defaultSpec(d.entity, w) : null);
        dep.cases.push({ value, devices: devs.map((d) => ({ entity: d.entity, start: first(d, 'start'), end: first(d, 'end') })) });
        normDep(dep);
        this.renderDep();
      };
      if ($('depsel')) $('depsel').onchange = (e) => add(e.target.value);
      if ($('depplus')) $('depplus').onclick = () => add($('depval').value);
      el.querySelectorAll('[data-cx]').forEach((b) => { b.onclick = () => { dep.cases.splice(Number(b.dataset.cx), 1); this.renderDep(); }; });
      this.wireActs(el, (i) => { const [b, di] = i.split('_'); return blocks.find((x) => x.id === b).row(Number(di)); }, () => this.renderDep());
    }

    pickerHtml(id, ph) {
      return `<div class="pick"><input class="add" id="${id}" placeholder="${esc(this.t(ph || 'add_device'))}" autocomplete="off"><div class="sug" hidden></div></div>`;
    }

    // own suggestion list (datalist does not work in the mobile apps)
    attachPicker(id, used, onPick, filter) {
      const inp = this.root.getElementById(id);
      const box = inp.nextElementSibling;
      const states = (this.hass && this.hass.states) || {};
      const all = Object.keys(states)
        .filter((eid) => !used.has(eid) && (filter ? filter(eid) : this.allowed(eid)))
        .sort((a, b) => this.ename(a).localeCompare(this.ename(b)));
      const pick = (v) => { box.hidden = true; inp.value = ''; this.showErr(null); onPick(v); };
      const show = () => {
        const q = inp.value.trim().toLowerCase();
        const list = all.filter((e) => !q || e.toLowerCase().includes(q) || this.ename(e).toLowerCase().includes(q)).slice(0, 100);
        box.innerHTML = list.map((e) => `<div class="o" data-e="${esc(e)}">${iconHtml(this.hass, e)}<div class="dt"><div>${esc(this.ename(e))}</div><small>${esc(e)}</small></div></div>`).join('')
          || `<div class="o none">${esc(this.t('no_match'))}</div>`;
        const opening = box.hidden;
        box.hidden = false;
        box.scrollTop = 0;
        // scroll the dialog so the whole list is visible (only when it opens, not while typing)
        if (opening) requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
      };
      // touch: first tap only opens the list, a second tap opens the keyboard for searching
      const touch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      let wasOpen = false;
      let refocus = false;
      if (touch) inp.inputMode = 'none';
      inp.onpointerdown = () => { wasOpen = !box.hidden; };
      inp.onfocus = show;
      inp.onclick = () => {
        if (touch && wasOpen && inp.inputMode === 'none') {
          inp.inputMode = 'text';
          refocus = true; inp.blur(); inp.focus(); refocus = false;
        }
        show();
      };
      inp.oninput = () => { const v = inp.value.trim(); if (all.includes(v)) pick(v); else show(); };
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') { const o = box.querySelector('[data-e]'); if (o) pick(o.dataset.e); }
        else if (e.key === 'Escape') { box.hidden = true; e.stopPropagation(); }
      };
      inp.onblur = () => {
        if (refocus) return;
        setTimeout(() => {
          if (this.root.activeElement === inp) return;
          box.hidden = true;
          if (touch) inp.inputMode = 'none';
        }, 150);
      };
      box.onpointerdown = (e) => e.preventDefault(); // keep focus on the input
      box.onclick = (e) => { const o = e.target.closest('[data-e]'); if (o) pick(o.dataset.e); };
    }

    allowed(eid) {
      const f = filterPatterns(this.card._config);
      return f.length ? matchEnt(f, eid) : SUPPORTED.has(domainOf(eid));
    }

    showErr(k) { this.root.getElementById('err').textContent = k ? this.t(k) : ''; }

    async save() {
      const btn = this.root.getElementById('save');
      if (!this.plan.rule && !this.plan.days.some((b) => b.length)) {
        if (this.isNew) { this.showErr('err_no_bars'); return; }
        if (window.confirm(this.t('confirm_empty'))) await this.del(true);
        return;
      }
      const err = validatePlan(this.plan);
      if (err) { this.showErr(err); return; }
      btn.disabled = true;
      btn.textContent = this.t('saving');
      try {
        await this.card.savePlan(this.plan);
        this.close();
      } catch (e) {
        btn.disabled = false;
        btn.textContent = this.t('save');
        this.root.getElementById('err').textContent = this.card._errText(e);
      }
    }

    async del(skipConfirm) {
      const name = this.plan.name || this.t('plan');
      if (!skipConfirm && !window.confirm(this.t(this.plan.rule ? 'confirm_delete_rule' : 'confirm_delete', { name }))) return;
      try {
        await this.card.deletePlan(this.plan);
        this.close();
      } catch (e) {
        this.root.getElementById('err').textContent = this.card._errText(e);
      }
    }
  }

  // ------------------------------------------------------------------ card
  const BaseEl = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

  class ScheduleBarsCard extends BaseEl {
    static getStubConfig() { return { title: 'Zeitpläne' }; }
    static getConfigElement() { return document.createElement('schedule-bars-card-editor'); }

    setConfig(config) {
      this._config = Object.assign({ snap: 15, show_add: true, show_toggle: true, view: 'week' }, config || {});
      if (!this.shadowRoot) {
        this.attachShadow({ mode: 'open' });
        this.shadowRoot.addEventListener('pointerdown', () => this._pressed());
        this.shadowRoot.addEventListener('focusout', () => setTimeout(() => { if (this._pending) this._renderSoon(); }));
      }
      if (this._hass) this._render();
    }

    /** a rebuild between press and release would swallow the click, so it waits */
    _pressed() {
      if (this._press) return;
      this._press = true;
      const done = () => {
        window.removeEventListener('pointerup', done, true);
        window.removeEventListener('pointercancel', done, true);
        setTimeout(() => { this._press = false; if (this._pending) this._renderSoon(); }, 50);
      };
      window.addEventListener('pointerup', done, true);
      window.addEventListener('pointercancel', done, true);
    }
    _renderSoon() {
      // do not rebuild while a date is being picked in the skip menu
      const act = this._skipOpen && this.shadowRoot && this.shadowRoot.activeElement;
      this._pending = !!this._press || !!(act && act.type === 'date');
      if (!this._pending) this._render();
    }
    /** readable text for every error of a call to Home Assistant */
    _errText(e) {
      const x = (e && typeof e === 'object' && e.error) || e; // lost while a call is running: { success: false, error: { code: 3 } }
      const code = x && typeof x === 'object' ? x.code : x;
      // 1, 3 = no connection; the others = the scheduler or its services are not there (yet)
      if ([1, 3, 'unknown_command', 'not_found', 'service_not_found'].includes(code)) return this.t('not_ready');
      return typeof x === 'string' && x ? x : (x && x.message) || (typeof code === 'string' && code) || this.t('not_ready');
    }
    _alert(e) { window.alert(this._errText(e)); }

    _dark() { const h = this._hass; return !!(h && h.themes && h.themes.darkMode); }
    lang() { return String((this._config && this._config.language) || (this._hass && ((this._hass.locale && this._hass.locale.language) || this._hass.language)) || 'en').slice(0, 2); }

    /** 'YYYY-MM-DD' -> 'morgen' / 'Di 30.12.' */
    fmtDate(s) {
      const [y, m, d] = String(s).split('-').map(Number);
      const dt = new Date(y, m - 1, d);
      if (s === todayStr()) return this.t('today');
      if (ymd(dt) === ymd(addDays(new Date(), 1))) return this.t('tomorrow');
      try { return dt.toLocaleDateString(this.lang(), { weekday: 'short', day: 'numeric', month: 'numeric' }); } catch (e) { return s; }
    }

    t(k, vars) {
      const lang = this.lang();
      const dict = I18N[lang] || I18N.en;
      let s = dict[k] != null ? dict[k] : I18N.en[k] != null ? I18N.en[k] : k;
      if (vars && typeof s === 'string') for (const [n, v] of Object.entries(vars)) s = s.replace(`{${n}}`, v);
      return s;
    }

    set hass(h) {
      const first = !this._hass;
      this._hass = h;
      if (first) { this._load(); this._subscribe(); return; }
      // new day: skipped bars and plans may be active again
      if (this._day && this._day !== todayStr()) { this._day = todayStr(); this._load(); }
      if (this._pending || this._sig() !== this._lastSig) this._renderSoon();
    }

    /** shown again (e.g. view changed): the plans may have changed in the meantime */
    connectedCallback() { if (this._hass && (!this._unsub || this._tries)) this._reconnect(); }
    disconnectedCallback() {
      clearTimeout(this._retryT);
      this._retryT = null;
      if (this._conn) { this._conn.removeEventListener('ready', this._onReady); this._conn = null; }
      if (this._unsub) { this._unsub.then((u) => u && u()).catch(() => {}); this._unsub = null; }
    }

    getCardSize() { return 2 + (this._plans ? this._plans.length * 2 : 1); }

    _sig() {
      if (!this._plans || !this._hass) return '';
      return this._filtered().map((p) => p.schedules.map((s) => (this._hass.states[s.entity_id] || {}).state).join(',') + (p.rule || p.dep ? `;${(this._hass.states[p.rule ? p.rule.sensor : p.dep.entity] || {}).state}` : '') + ';' + this._devStates(p).map((d) => `${d.name}:${d.state}`).join()).join('|') + '#' + Math.floor(Date.now() / 60000);
    }

    _subscribe() {
      if (!this._hass || !this._hass.connection) return;
      this._subOk = false;
      // resubscribe: false, because after a restart of Home Assistant the scheduler may not be ready when the connection is
      const sub = this._hass.connection.subscribeMessage(() => {
        clearTimeout(this._reloadT);
        this._reloadT = setTimeout(() => this._load(), 400);
      }, { type: 'scheduler_updated' }, { resubscribe: false }).then((u) => {
        if (this._unsub !== sub) { u(); return null; } // replaced or removed in the meantime
        this._subOk = true;
        return u;
      }).catch(() => {
        if (this._unsub === sub) { this._unsub = null; this._retry(); }
        return null;
      });
      this._unsub = sub;
      // connection was lost (e.g. phone in standby): changes in this time were missed
      if (!this._conn && this._hass.connection.addEventListener) {
        this._conn = this._hass.connection;
        // the server has dropped the old subscription together with the connection
        this._onReady = () => { this._unsub = null; this._tries = 0; this._reconnect(); };
        this._conn.addEventListener('ready', this._onReady);
      }
    }

    _reconnect() {
      if (!this._unsub) this._subscribe();
      this._load();
    }

    /** the scheduler does not answer (e.g. Home Assistant is starting): try again until it does */
    _retry() {
      if (this._retryT) return;
      this._tries = (this._tries || 0) + 1;
      this._retryT = setTimeout(() => {
        this._retryT = null;
        if (this.isConnected) this._reconnect();
      }, [5, 5, 5, 10, 20, 40][this._tries - 1] * 1000 || 60000);
    }

    async _load() {
      try {
        const items = await this._hass.callWS({ type: 'scheduler' });
        this._error = null;
        this._plans = buildPlans(items);
        this._day = todayStr();
        if (this._subOk) { clearTimeout(this._retryT); this._retryT = null; this._tries = 0; }
      } catch (e) {
        // plans that are already shown stay visible
        if (!this._plans) this._error = e && e.code === 'unknown_command' ? this.t('no_component') : this._errText(e);
        this._retry();
      }
      this._renderSoon();
    }

    /** the plan as it is stored now: another card or device may have changed it since it was loaded */
    async _fresh(key) {
      const items = await this._hass.callWS({ type: 'scheduler' });
      this._error = null;
      this._plans = buildPlans(items);
      this._day = todayStr();
      return this._plans.find((p) => p.key === key) || null;
    }

    _filtered() {
      const f = filterPatterns(this._config);
      const tags = asList(this._config.tags);
      let plans = this._plans || [];
      if (this._config.plan) return plans.filter((p) => p.tag === this._config.plan);
      if (tags.length) plans = plans.filter((p) => p.schedules.some((s) => (s.tags || []).some((x) => tags.includes(x))));
      if (f.length) {
        plans = plans.filter((p) => p.devices.some((d) => d.entity && matchEnt(f, d.entity)) ||
          p.days.flat().some((b) => b.custom && [...(b.custom.start || []), ...(b.custom.end || [])].some((a) => typeof a.entity_id === 'string' && matchEnt(f, a.entity_id))));
      }
      return plans.slice().sort((a, b) => (a.rule ? 1 : 0) - (b.rule ? 1 : 0) || this._planName(a).localeCompare(this._planName(b)));
    }

    get _canEdit() { return true; }
    _emptyText() { return 'no_plans'; }

    _ename(eid) { const s = this._hass.states[eid]; return (s && s.attributes.friendly_name) || eid; }
    /** entity whose icon stands for the plan: first device, for rules the sensor */
    _iconEntity(p) {
      const d = p.rule ? null : p.devices.find((x) => x.entity);
      const a = p.days.flat().flatMap((b) => (b.custom && b.custom.start) || []).find((x) => typeof x.entity_id === 'string');
      return (p.rule && p.rule.sensor) || (d && d.entity) || (a && a.entity_id) || 'schedule.plan';
    }
    _planName(p) {
      if (p.name) return p.name;
      const names = p.devices.filter((d) => d.entity).map((d) => this._ename(d.entity));
      return names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ' …' : '') : this.t('plan');
    }
    _num(v) { try { return v.toLocaleString(this.lang(), { maximumFractionDigits: 2 }); } catch (e) { return String(v); } }
    /** current value of a sensor with unit */
    _sensorText(eid) {
      const st = this._hass.states[eid];
      const v = st ? num(st.state) : null;
      return v == null ? this.t('no_value') : `${this._num(v)} ${st.attributes.unit_of_measurement || ''}`.trim();
    }
    /** state as shown in Home Assistant */
    _stateText(eid, v) {
      const st = this._hass.states[eid];
      if (st && this._hass.formatEntityState) { try { return this._hass.formatEntityState(st, v) || v; } catch (e) { /* show raw state */ } }
      return ['on', 'off'].includes(v) ? this.t(v) : v;
    }
    /** current state of a device: 'Ein', 'Offen, 60 %', 'Heizen, Soll 21 °C'; '' if it has none (scene, script, button) */
    _devText(eid) {
      const st = this._hass.states[eid];
      if (!st || ['scene', 'script', 'button', 'input_button', 'notify'].includes(eid.split('.')[0])) return '';
      const a = st.attributes || {};
      if (['unavailable', 'unknown'].includes(st.state)) return this._hass.formatEntityState ? this._stateText(eid, st.state) : this.t('no_value');
      const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
      let extra = null;
      switch (eid.split('.')[0]) {
        case 'cover': case 'valve': if (isNum(a.current_position)) extra = `${this._num(a.current_position)} %`; break;
        case 'light': if (st.state === 'on' && isNum(a.brightness)) extra = `${Math.max(1, Math.round((a.brightness / 255) * 100))} %`; break;
        case 'fan': if (st.state === 'on' && isNum(a.percentage)) extra = `${this._num(a.percentage)} %`; break;
        case 'climate': case 'water_heater': {
          const target = isNum(a.temperature) ? this._num(a.temperature)
            : isNum(a.target_temp_low) && isNum(a.target_temp_high) ? `${this._num(a.target_temp_low)}–${this._num(a.target_temp_high)}` : null;
          if (st.state !== 'off' && target) extra = `${this.t('state_target')} ${target} ${((this._hass.config || {}).unit_system || {}).temperature || '°C'}`;
          break;
        }
        default:
      }
      return this._stateText(eid, st.state) + (extra ? `, ${extra}` : '');
    }
    /** devices of a plan (also those of bars with own actions) with their current state */
    _devStates(p) {
      const own = p.days.flat().flatMap((b) => (b.custom ? [...(b.custom.start || []), ...(b.custom.end || [])] : [])).map((x) => x.entity_id);
      const ids = [...new Set([...p.devices.map((d) => d.entity), ...own].filter((x) => x && typeof x === 'string'))];
      const list = ids.map((eid) => ({ name: this._ename(eid), state: this._config.show_state === false ? '' : this._devText(eid) }));
      // the only device is already the title
      if (list.length === 1 && this._planName(p) === list[0].name) return list[0].state ? [{ name: this.t('state_now'), state: list[0].state }] : [];
      return list;
    }
    /** 'Füllstand: Voll → Position 65 %', with an end action that depends on the state 'Füllstand: Voll → Start: Position 65 % · Ende: Schließen' */
    _depText(p) {
      const st = this._hass.states[p.dep.entity];
      const name = this._ename(p.dep.entity);
      if (!st || ['unavailable', 'unknown'].includes(st.state)) return `${name}: ${this.t('no_value')}`;
      const k = p.dep.cases.find((x) => x.value.toLowerCase() === st.state.toLowerCase());
      const text = (which) => [...new Set((k ? k.devices : p.devices).filter((d) => d[which]).map((d) => {
        const spec = d[which];
        if (spec.type === 'raw') return spec.action.service || '?';
        const def = actionsFor(d.entity).find((a) => a.type === spec.type);
        return this.t(spec.type) + (def && def.field ? ` ${spec.value}${def.unit ? ' ' + def.unit : ''}` : '');
      }))].join(', ') || this.t('dep_none');
      const label = (which) => { const x = this.t(which); return x[0].toUpperCase() + x.slice(1); };
      return `${name}: ${this._stateText(p.dep.entity, st.state)} → ${depOn(p, 'end') ? ['start', 'end'].filter((w) => depOn(p, w)).map((w) => `${label(w)}: ${text(w)}`).join(' · ') : text('start')}`;
    }
    /** 'Ein unter 3 °C · Aus über 5 °C · 22:00–06:00' */
    _ruleText(r) {
      const st = this._hass.states[r.sensor];
      const unit = (st && st.attributes.unit_of_measurement) || '';
      const below = num(r.on) < num(r.off);
      const part = (k, b) => `${this.t(k)} ${this.t(b ? 'below' : 'above')} ${this._num(num(r[k]))} ${unit}`.trim();
      return [part('on', below), part('off', !below), ...(r.from != null ? [`${fmt(r.from)}–${fmt(r.to)}`] : [])].join(' · ');
    }
    /** 'triggered' = the first minute after an action; 'unknown', 'unavailable', 'completed' (e.g. after a restart) do not tell, then the stored value counts */
    _isOn(s) {
      const v = (this._hass.states[s.entity_id] || {}).state;
      return v === 'on' || v === 'triggered' || (v !== 'off' && !!s.enabled);
    }
    _enabled(p) { return p.schedules.some((s) => this._isOn(s)); }

    _next(p) {
      let best = null;
      for (const s of p.schedules) {
        if (!this._isOn(s)) continue;
        const it = s.item;
        if (it && it.start_date && it.start_date >= OFF_DATE) continue;
        if (!it || !it.next_entries || !it.next_entries.length || !it.timestamps) continue;
        // in the first minute after an action the list still starts with this action
        const all = it.next_entries.filter((i) => !isGuard((it.timeslots || [])[i] || {}));
        const later = all.find((i) => new Date(it.timestamps[i]) > new Date());
        const idx = later != null ? later : all[0];
        if (idx == null) continue;
        const ts = new Date(it.timestamps[idx]);
        if (Number.isNaN(ts.getTime())) continue;
        const slots = it.timeslots || [];
        const legacy = !p.tag && slots.every((x) => x.stop);
        const slot = slots[idx] || {};
        const isStart = !!slot.stop && !(p.tag && isHold(slot)) && !(legacy && isOffLike(slot.actions || []));
        if (!best || ts < best.ts) best = { ts, isStart };
      }
      if (!best) return this.t('no_next');
      const now = new Date();
      const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const diff = Math.round((new Date(best.ts.getFullYear(), best.ts.getMonth(), best.ts.getDate()) - d0) / 86400000);
      const day = diff === 0 ? this.t('today') : diff === 1 ? this.t('tomorrow') : this.t('days')[(best.ts.getDay() + 6) % 7];
      const hm = `${String(best.ts.getHours()).padStart(2, '0')}:${String(best.ts.getMinutes()).padStart(2, '0')}`;
      return `${this.t(best.isStart ? 'start' : 'end')} ${day} ${hm}`;
    }

    _render() {
      if (!this.shadowRoot || !this._hass) return;
      this._lastSig = this._sig();
      const t = (k) => esc(this.t(k));
      const title = this._config.title;
      const now = new Date();
      const today = (now.getDay() + 6) % 7;
      const nowPct = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
      const T = this.t('days');
      const lw = this.t('workdays').length > 5 ? '58px' : '48px';
      const axis = `<div class="axis"><span></span><div class="ticks">${[0, 6, 12, 18, 24].map((h) => `<span style="left:${(h / 24) * 100}%">${h}</span>`).join('')}</div></div>`;
      let body;
      if (this._error) body = `<div class="msg">${esc(this._error)}</div>`;
      else if (!this._plans) body = `<div class="msg">${t('loading')}</div>`;
      else {
        const plans = this._filtered();
        const compact = this._config.view === 'compact';
        const c = this._config;
        const todayS = todayStr();
        body = plans.length ? plans.map((p) => {
          const mode = detectMode(p.days);
          const en = this._enabled(p);
          const paused = !!(p.pause && p.pause > todayS);
          const canSkip = c.allow_skip && !p.readonly && !p.incomplete && en;
          const tap = canSkip && !paused && !p.rule;
          const time = (b) => (b.pt ? fmt(b.s) : `${fmt(b.s)}–${fmt(b.e)}`);
          const barNote = (b) => `${time(b)} ${b.from >= OFF_DATE ? this.t('bar_is_off') : this.t('paused_until', { d: this.fmtDate(b.from) })}`;
          const barTip = (b) => (isSkipped(b, now) ? `${barNote(b)} – ${this.t('bar_tap_on')}` : `${time(b)} – ${this.t('bar_once')}`);
          const notes = p.rule ? [] : [...new Set((compact ? [...p.days[(today + 6) % 7].filter((b) => b.e > 1440), ...p.days[today]] : p.days.flat()).filter((b) => isSkipped(b, now)).map(barNote))];
          // night = piece after midnight of a bar that has started on the day before
          const piece = (b, i, day, night) => `<div${tap ? ` role="button" tabindex="0" data-b="${i}" data-d="${day}" title="${esc(barTip(b))}" aria-label="${esc(barTip(b))}" aria-pressed="${isSkipped(b, now)}"` : ''} class="b${b.custom ? ' c' : ''}${b.pt ? ' p' : ''}${night ? ' n2' : b.e > 1440 ? ' n1' : ''}${night ? (isSkipped(b, now) ? ' skipd' : '') : b.from && b.from > todayS ? ' skipd' : ''}" style="left:${night ? 0 : (b.s / 1440) * 100}%;width:${((night ? b.e - 1440 : Math.min(b.e, 1440) - b.s) / 1440) * 100}%"></div>`;
          const track = (label, g, isToday) => {
            const nights = new Map();
            for (const d of g) { const y = (d + 6) % 7; p.days[y].forEach((b, i) => { if (b.e > 1440) nights.set(JSON.stringify(b), { b, i, y }); }); }
            return `<div class="tr"><span class="tl">${esc(label)}</span><div class="tk" data-d="${g[0]}">${p.days[g[0]].map((b, i) => piece(b, i, g[0], false)).join('')}${[...nights.values()].sort((x, y) => y.b.e - x.b.e).map((x) => piece(x.b, x.i, x.y, true)).join('')}${isToday ? `<div class="now" style="left:${nowPct}%"></div>` : ''}</div></div>`;
          };
          const rows = p.rule
            ? (p.incomplete || p.readonly ? '' : `<div class="rl"><b>${esc(this._sensorText(p.rule.sensor))}</b><span>${esc(this._ruleText(p.rule))}</span></div>`)
            : compact
            ? track(this.t('today_l'), [today], true)
            : GROUPS[mode].map((g) => track(g.length === 7 ? this.t('daily') : g.length === 5 ? this.t('workdays') : g.length === 2 ? this.t('weekend') : T[g[0]], g, g.includes(today))).join('');
          const devs = this._devStates(p).map((d) => (d.name && d.state ? `${esc(d.name)}: <b>${esc(d.state)}</b>` : esc(d.name))).join(' · ');
          const status = p.readonly
            ? `<span class="ro">${svg('alert')} ${esc(this.t(p.readonly))}</span>`
            : p.incomplete ? `<span class="ro">${svg('alert')} ${t('rule_incomplete')}</span>`
            : !en ? t('paused') : paused ? esc(this.t('paused_until', { d: this.fmtDate(p.pause) })) : esc(p.rule ? this._ename(p.rule.sensor) : this._next(p));
          const menu = canSkip && this._skipOpen === p.key ? `<div class="skm">
              <button class="btn" data-sa="today">${t('skip_today')}</button>
              <label>${t('back_on')} <input type="date" data-sa="until" min="${ymd(addDays(now, 1))}" value="${esc(p.pause || '')}"></label>
              ${paused ? `<button class="btn" data-sa="resume">${t('resume')}</button>` : ''}
            </div>` : '';
          return `<div class="plan${this._canEdit ? '' : ' one'}${en && !paused ? '' : ' off'}${compact ? ' cp' : ''}${tap ? ' sk' : ''}${this._busyKey === p.key ? ' busy' : ''}" data-k="${esc(p.key)}">
              <div class="ph">
                <div class="av">${iconHtml(this._hass, this._iconEntity(p))}</div>
                <div class="pt"><div class="pn">${esc(this._planName(p))}</div><div class="ps">${status}</div>${devs ? `<div class="pd">${devs}</div>` : ''}</div>
                ${canSkip ? `<button class="ic${paused ? ' on' : ''}" data-sk="${esc(p.key)}" title="${t('skip')}" aria-label="${t('skip')}">${svg('pause')}</button>` : ''}
                ${c.show_toggle !== false ? `<label class="tg sw" title="${t(en ? 'on' : 'off')}"><input type="checkbox" data-tg="${esc(p.key)}" aria-label="${esc(this._planName(p))}" ${en ? 'checked' : ''}><i></i></label>` : ''}
              </div>
              ${menu}
              ${rows}
              ${p.rule ? '' : axis}
              ${p.dep && !p.readonly ? `<div class="sn dp">${esc(this._depText(p))}</div>` : ''}
              ${notes.length ? `<div class="sn">${notes.slice(0, 3).map(esc).join('<br>')}${notes.length > 3 ? ' …' : ''}</div>` : ''}
            </div>`;
        }).join('') : `<div class="msg">${t(this._emptyText())}</div>`;
      }
      this.shadowRoot.innerHTML = `
        <style>${CARD_CSS}</style>
        <ha-card style="--lw:${lw};color-scheme:${this._dark() ? 'dark' : 'light'}">
          ${title || this._config.show_add ? `<div class="hdr"><h1>${esc(title || '')}</h1>${this._config.show_add && !this._error ? `<button class="btn" id="new">${svg('plus')}${t('new_plan')}</button>` : ''}</div>` : ''}
          <div class="plans">${body}</div>
        </ha-card>`;
      const root = this.shadowRoot;
      const nb = root.getElementById('new');
      if (nb) nb.onclick = () => this.openEditor(null);
      root.querySelectorAll('input[data-tg]').forEach((cb) => {
        cb.onclick = (e) => e.stopPropagation();
        cb.onchange = () => this._toggle(cb.dataset.tg, cb.checked);
      });
      root.querySelectorAll('[data-sk]').forEach((b) => {
        b.onclick = (e) => { e.stopPropagation(); this._skipOpen = this._skipOpen === b.dataset.sk ? null : b.dataset.sk; this._render(); };
      });
      root.querySelectorAll('.skm').forEach((m) => {
        const key = m.closest('.plan').dataset.k;
        m.onclick = (e) => {
          e.stopPropagation();
          const a = e.target.closest('button[data-sa]');
          if (a) this._pause(key, a.dataset.sa === 'today' ? ymd(addDays(new Date(), 1)) : null);
        };
        const inp = m.querySelector('input[data-sa]');
        inp.onchange = () => { if (inp.value && inp.value > todayStr()) this._pause(key, inp.value); };
      });
      root.querySelectorAll('.plan').forEach((el) => {
        el.onclick = (e) => {
          if (e.target.closest('.tg') || e.target.closest('.skm') || e.target.closest('.ic')) return;
          const p = (this._plans || []).find((x) => x.key === el.dataset.k);
          const hit = el.classList.contains('sk') ? this._barAt(e) : null;
          if (hit) this._toggleBar(el.dataset.k, hit.day, hit.idx);
          else if (p && this._canEdit) this._edit(p.key);
        };
        el.onkeydown = (e) => {
          if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.dataset || e.target.dataset.b == null) return;
          e.preventDefault();
          this._toggleBar(el.dataset.k, Number(e.target.dataset.d), Number(e.target.dataset.b));
        };
      });
    }

    /** bar under a tap in the overview, small bars get a wider touch area */
    _barAt(e) {
      const tk = e.target.closest('.tk');
      if (!tk) return null;
      let best = null;
      tk.querySelectorAll('.b').forEach((b) => {
        const r = b.getBoundingClientRect();
        const pad = Math.max(4, (28 - r.width) / 2);
        const dist = Math.max(r.left - e.clientX, e.clientX - r.right, 0);
        if (dist <= pad && (!best || dist < best.dist)) best = { dist, idx: Number(b.dataset.b), day: Number(b.dataset.d) };
      });
      return best;
    }

    async _edit(key) {
      if (this._editor || this._opening) return;
      this._opening = true;
      try {
        const p = await this._fresh(key);
        this._render();
        if (p) this.openEditor(p);
      } catch (e) {
        this._alert(e);
      }
      this._opening = false;
    }

    /** tap on a bar in the overview: skip it once / active again, on all days of its row */
    async _toggleBar(key, day, idx) {
      const p = (this._plans || []).find((x) => x.key === key);
      if (!p || p.readonly || this._busyKey) return;
      const bar = p.days[day][idx];
      if (!bar) return;
      const row = (x) => GROUPS[detectMode(x.days)].find((y) => y.includes(day));
      const from0 = (b) => (isSkipped(b) ? b.from : '');
      this._busyKey = key;
      this._render();
      try {
        const now = await this._fresh(key);
        const i = now && !now.readonly && row(now).join() === row(p).join() ? now.days[day].findIndex((b) => b.s === bar.s && b.e === bar.e && !!b.pt === !!bar.pt && from0(b) === from0(bar)) : -1;
        // the tapped bar was changed elsewhere: only show the new plan
        if (i >= 0) {
          const plan = clone(now);
          const g = row(now);
          const from = from0(bar) ? null : nextFrom(g, bar);
          for (const d of g) {
            const b = plan.days[d][i];
            if (from) b.from = from; else delete b.from;
          }
          await this.savePlan(plan);
        }
      } catch (e) {
        this._alert(e);
      }
      this._busyKey = null;
      this._render();
    }

    async _toggle(key, on) {
      try {
        // skipping a bar elsewhere may have added a schedule to the plan
        const p = await this._fresh(key);
        if (p) {
          await this._hass.callService('switch', on ? 'turn_on' : 'turn_off', { entity_id: p.schedules.map((s) => s.entity_id) });
          if (on && !p.readonly) await this._run(nightStarts(p, new Date(), this._depState(p)));
        } else this._render();
      } catch (e) {
        this._alert(e);
        this._render();
      }
    }

    /** pause a whole plan until a date (scheduler start_date), null = resume */
    async _pause(key, date) {
      const p = (this._plans || []).find((x) => x.key === key);
      if (!p || p.readonly) return;
      this._skipOpen = null;
      try {
        const now = await this._fresh(key);
        if (now && !now.readonly) await this.savePlan(Object.assign({}, now, { pause: date }));
        else this._render();
      } catch (e) {
        this._alert(e);
        this._render();
      }
    }

    openEditor(plan) {
      if (this._editor) return;
      if (plan && plan.readonly) {
        window.alert(this.t('readonly', { reason: this.t(plan.readonly) }));
        return;
      }
      const isNew = !plan;
      // new plan: devices of the card config are already filled in (e.g. a card for one pump)
      const pre = asList(this._config.entities).filter((e) => !e.includes('*') && this._hass.states[e]).slice(0, 5)
        .map((e) => ({ entity: e, start: defaultSpec(e, 'start'), end: defaultSpec(e, 'end') }));
      const p = plan || { key: null, tag: null, name: '', schedules: [], days: DAYS.map(() => []), devices: pre, readonly: null, pause: null };
      this._editor = new SbcEditor(this, p, isNew);
    }

    _depState(plan) { return plan.dep && (this._hass.states[plan.dep.entity] || {}).state; }

    async _run(actions) {
      for (const a of actions) {
        const [dom, srv] = a.service.split('.');
        await this._hass.callService(dom, srv, Object.assign({}, a.service_data, a.entity_id ? { entity_id: a.entity_id } : {}));
      }
    }

    /** schedules of a plan as they are stored now: an earlier attempt may have been interrupted halfway */
    async _stored(plan) {
      const tag = plan.tag || (plan.before && plan.before.tag);
      const ids = plan.schedules.map((s) => s.id);
      const items = await this._hass.callWS({ type: 'scheduler' });
      const schedules = buildPlans(items).flatMap((p) => p.schedules).filter((s) => ids.includes(s.id) || (tag && s.tags.includes(tag)));
      // state before the first attempt, a second attempt would only see the half saved or deleted plan
      if (!plan.before) {
        plan.before = {
          tag: plan.tag || `${TAG_PREFIX}${Math.random().toString(36).slice(2, 8)}`,
          off: schedules.length > 0 && !schedules.some((s) => this._isOn(s)),
          tries: [],
        };
      }
      const plans = buildPlans(items);
      return { schedules, old: plans.find((p) => p.key === plan.before.tag) || plans.find((p) => p.key === plan.key) || null };
    }

    /** can be called again with the same plan if it was interrupted (e.g. connection lost) */
    async savePlan(plan) {
      const { schedules: existing, old: stored } = await this._stored(plan);
      const { tag, off: wasOff, tries } = plan.before;
      tries.push({ old: stored, at: new Date() });
      const stop = wasOff ? [] : dueEnds(tries, plan, this._depState(plan));
      const groups = planToSchedules(plan);
      const name = (plan.name || '').trim() || null;
      const used = new Set();
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        const old = plan.rule ? existing.find((s) => (s.tags || []).includes(g.role)) : existing[i];
        if (old) used.add(old);
        // a new schedule gets the user's own tags of the plan, otherwise a card with a tag filter would miss it
        const tags = [...new Set([...(old ? old.tags || [] : plan.schedules.flatMap((s) => s.tags || [])).filter((x) => !x.startsWith(TAG_PREFIX) && x !== BAR_TAG && x !== NOHOLD_TAG && x !== DEP_TAG && !x.startsWith(NIGHT_TAG) && !RULE_TAGS.includes(x)), ...asList(this._config.tags), tag, ...(g.role ? [g.role] : []), ...(g.bar ? [BAR_TAG] : []), ...(g.night ? [g.night] : []), ...(g.dep ? [DEP_TAG] : []), ...(plan.hold === false ? [NOHOLD_TAG] : [])])];
        const data = { name, tags, repeat_type: 'repeat', weekdays: g.weekdays, timeslots: g.timeslots, start_date: g.start_date || null };
        if (old) await this._hass.callService('scheduler', 'edit', Object.assign({ entity_id: old.entity_id }, data));
        else await this._hass.callService('scheduler', 'add', data);
      }
      for (const old of existing.filter((s) => !used.has(s))) {
        await this._hass.callService('scheduler', 'remove', { entity_id: old.entity_id });
      }
      // a running bar was skipped: its end would never come, so end it now
      await this._run(stop);
      if (!wasOff) await this._run(nightStarts(plan, new Date(), this._depState(plan)));
      // schedules added to a switched off plan start switched on
      if (wasOff) {
        const now = await this._fresh(tag);
        const added = (now ? now.schedules : []).filter((s) => s.entity_id && this._isOn(s)).map((s) => s.entity_id);
        if (added.length) await this._hass.callService('switch', 'turn_off', { entity_id: added });
      }
      await this._load();
    }

    async deletePlan(plan) {
      const { schedules } = await this._stored(plan);
      for (const s of schedules) await this._hass.callService('scheduler', 'remove', { entity_id: s.entity_id });
      await this._load();
    }
  }

  /** shows one plan to switch and skip it, creating and editing stays in the big card */
  class ScheduleBarsPlanCard extends ScheduleBarsCard {
    static getStubConfig() { return { plan: '' }; }
    static getConfigElement() { return document.createElement('schedule-bars-plan-card-editor'); }

    get _canEdit() { return false; }
    setConfig(config) {
      const c = config || {};
      super.setConfig({
        type: c.type, title: c.title, plan: c.plan, language: c.language, view: c.view === 'week' ? 'week' : 'compact',
        show_add: false, show_toggle: c.show_toggle !== false, show_state: c.show_state !== false, allow_skip: c.allow_skip === true,
      });
    }
    getCardSize() { return 2; }
    _filtered() { return this._config.plan ? super._filtered() : []; }
    _emptyText() { return this._config.plan ? 'plan_gone' : 'pick_plan'; }
  }

  // ------------------------------------------------------------------ visual card editor
  const DOMAIN_LABELS = {
    light: 'Light', switch: 'Switch', cover: 'Cover', climate: 'Climate', fan: 'Fan', valve: 'Valve', input_boolean: 'Input boolean',
    scene: 'Scene', script: 'Script', automation: 'Automation', lock: 'Lock', media_player: 'Media player', humidifier: 'Humidifier',
    water_heater: 'Water heater', siren: 'Siren', remote: 'Remote', button: 'Button', input_button: 'Input button',
    number: 'Number', input_number: 'Input number', select: 'Select', input_select: 'Input select',
  };

  class SbcConfigEditor extends BaseEl {
    setConfig(config) {
      // our own (cleaned) config coming back: keep the form's raw values (e.g. a new empty tag field)
      if (this._sent && JSON.stringify(config) === this._sent) return;
      this._raw = null;
      this._config = Object.assign({}, config || {});
      this._render();
    }
    set hass(h) {
      const first = !this._hass;
      this._hass = h;
      if (first) this._loadPlans();
      this._render();
    }
    t(k) { return ScheduleBarsCard.prototype.t.call(Object.assign(Object.create(ScheduleBarsCard.prototype), { _config: this._config, _hass: this._hass }), k); }

    /** existing plans for the "only this plan" choice */
    async _loadPlans() {
      try {
        const plans = buildPlans(await this._hass.callWS({ type: 'scheduler' })).filter((p) => p.tag);
        const card = Object.assign(Object.create(ScheduleBarsCard.prototype), { _config: this._config, _hass: this._hass });
        this._planOpts = plans.map((p) => ({ value: p.tag, label: card._planName(p) })).sort((a, b) => a.label.localeCompare(b.label));
      } catch (e) { this._planOpts = []; }
      this._render();
    }

    _schema() {
      const domains = Object.keys(DOMAIN_ACTIONS).filter((d) => DOMAIN_LABELS[d]);
      const names = (this._hass && this._hass.localize) ? this._hass.localize : null;
      const plans = [{ value: '', label: this.t('all_plans') }, ...(this._planOpts || [])];
      if (this._config.plan && !plans.some((o) => o.value === this._config.plan)) plans.push({ value: this._config.plan, label: this._config.plan });
      return [
        { name: 'title', selector: { text: {} } },
        { name: 'view', selector: { select: { mode: 'dropdown', options: ['week', 'compact'].map((v) => ({ value: v, label: this.t(`view_${v}`) })) } } },
        { name: 'plan', selector: { select: { mode: 'dropdown', options: plans } } },
        { name: 'entities', selector: { entity: { multiple: true } } },
        { name: 'domains', selector: { select: { multiple: true, mode: 'dropdown', options: domains.map((d) => ({ value: d, label: (names && names(`component.${d}.title`)) || DOMAIN_LABELS[d] })) } } },
        { name: 'tags', selector: { text: { multiple: true } } },
        { type: 'grid', name: '', schema: [
          { name: 'snap', selector: { select: { mode: 'dropdown', options: [5, 10, 15, 30, 60].map((v) => ({ value: String(v), label: `${v}` })) } } },
          { name: 'show_add', selector: { boolean: {} } },
          { name: 'allow_skip', selector: { boolean: {} } },
          { name: 'show_toggle', selector: { boolean: {} } },
          { name: 'show_state', selector: { boolean: {} } },
        ] },
      ];
    }

    _label(name) { return this.t(`cfg_${name}`); }

    /** remove defaults, only changed options are stored */
    _clean(v) {
      for (const k of ['entities', 'domains', 'tags']) {
        v[k] = asList(v[k]).filter((x) => x.trim());
        if (!v[k].length) delete v[k];
      }
      if (!v.title) delete v.title;
      if (v.snap != null) v.snap = Number(v.snap);
      if (v.snap === 15) delete v.snap;
      if (v.show_add !== false) delete v.show_add;
      if (v.show_toggle !== false) delete v.show_toggle;
      if (v.allow_skip !== true) delete v.allow_skip;
      if (v.show_state !== false) delete v.show_state;
      if (v.view !== 'compact') delete v.view;
      if (!v.plan) delete v.plan;
      return v;
    }

    _render() {
      if (!this._hass || !this._config) return;
      if (!this._form) {
        this._form = document.createElement('ha-form');
        this._form.computeLabel = (s) => this._label(s.name);
        this._form.addEventListener('value-changed', (e) => {
          e.stopPropagation();
          this._raw = Object.assign({}, e.detail.value);
          this._form.data = this._raw;
          const v = this._clean(Object.assign({}, e.detail.value));
          const order = ['type', 'title', 'view', 'plan', 'entities', 'domains', 'tags', 'snap', 'show_add', 'allow_skip', 'show_toggle', 'show_state'];
          const o = {};
          for (const k of order) if (k in v) o[k] = v[k];
          for (const k of Object.keys(v)) if (!(k in o)) o[k] = v[k];
          this._config = o;
          this._sent = JSON.stringify(o);
          this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: o }, bubbles: true, composed: true }));
        });
        this.appendChild(this._form);
      }
      const c = this._config;
      this._form.hass = this._hass;
      this._form.schema = this._schema();
      if (this._raw) return;
      this._form.data = this._data(c);
    }

    _data(c) {
      return Object.assign({}, c, {
        entities: asList(c.entities), domains: asList(c.domains), tags: asList(c.tags),
        snap: String(c.snap || 15), show_add: c.show_add !== false,
        view: c.view === 'compact' ? 'compact' : 'week', plan: c.plan || '', allow_skip: c.allow_skip === true, show_toggle: c.show_toggle !== false, show_state: c.show_state !== false,
      });
    }
  }

  class SbcPlanConfigEditor extends SbcConfigEditor {
    _label(name) { return name === 'plan' ? this.t('plan') : super._label(name); }
    _schema() {
      const all = super._schema();
      const f = (n) => all.find((s) => s.name === n);
      const options = f('plan').selector.select.options.filter((o) => o.value);
      return [
        { name: 'plan', selector: { select: { mode: 'dropdown', options } } }, f('view'), f('title'),
        { name: 'show_toggle', selector: { boolean: {} } },
        { name: 'allow_skip', selector: { boolean: {} } },
        { name: 'show_state', selector: { boolean: {} } },
      ];
    }
    _data(c) {
      return Object.assign({}, c, { plan: c.plan || '', view: c.view === 'week' ? 'week' : 'compact', show_toggle: c.show_toggle !== false, allow_skip: c.allow_skip === true, show_state: c.show_state !== false });
    }
    _clean(v) {
      if (!v.plan) delete v.plan;
      if (!v.title) delete v.title;
      if (v.view !== 'week') delete v.view;
      if (v.show_toggle !== false) delete v.show_toggle;
      if (v.allow_skip !== true) delete v.allow_skip;
      if (v.show_state !== false) delete v.show_state;
      return v;
    }
  }

  // ------------------------------------------------------------------ registration
  if (typeof window !== 'undefined') {
    window.__SBC_TEST__ = { matchEnt, buildPlans, planToSchedules, detectMode, encode, decode, validatePlan, nextFrom, stoppedActions, nightStarts, t2m, m2t, DAYS };
  }
  if (typeof customElements !== 'undefined' && !customElements.get('schedule-bars-card')) {
    customElements.define('schedule-bars-card', ScheduleBarsCard);
    customElements.define('schedule-bars-card-editor', SbcConfigEditor);
    customElements.define('schedule-bars-plan-card', ScheduleBarsPlanCard);
    customElements.define('schedule-bars-plan-card-editor', SbcPlanConfigEditor);
    window.customCards = window.customCards || [];
    window.customCards.push({
      type: 'schedule-bars-card',
      name: 'Schedule Bars Card',
      description: 'Week schedule with draggable bars for the Scheduler Component',
      preview: false,
      documentationURL: 'https://github.com/SkaFUU/schedule-bars-card',
    });
    window.customCards.push({
      type: 'schedule-bars-plan-card',
      name: 'Schedule Bars Plan Card',
      description: 'Shows one plan to switch and skip it, without creating or editing',
      preview: false,
      documentationURL: 'https://github.com/SkaFUU/schedule-bars-card',
    });
    // eslint-disable-next-line no-console
    console.info(`%c SCHEDULE-BARS-CARD %c ${VERSION} `, 'color:#fff;background:#03a9f4;font-weight:600', 'color:#03a9f4;background:#fff');
  }
})();
