<img src="https://raw.githubusercontent.com/SkaFUU/schedule-bars-card/main/docs/logo.png" alt="Schedule Bars Card" width="120" align="right">

# Schedule Bars Card

A Home Assistant dashboard card for creating and editing time schedules by **dragging bars in a week grid** – like the editor of the built-in schedule helper, but it switches your devices directly. No helper + automation needed, and it works for **non-admin users**.

It is a frontend for the [Scheduler Component](https://github.com/nielsfaber/scheduler-component), which runs the schedules in the background.

![Overview](docs/overview.png)

## Features

- **Drag to create**, drag a bar to move it, drag an edge to change start/end (15 min snap, configurable)
- Tap a bar for exact times
- **Bars over midnight**: one bar from 21:00 to 06:00 – it starts and ends once, and if you switch the device off by hand before midnight, it stays off
- Views: **daily** (one row for all days), **Mon–Fri / Sat–Sun**, or **each day** separately
- **Several devices per plan**, each with its own action at start and at end:
  lights on / off / brightness, switches, covers open / close / **position**, climate temperature, valves, scenes, scripts, locks, buttons, input/number values, selects …
- **Point in time** instead of a range: e.g. “07:00 blind open, 12:30 blind to 30 %, 20:00 blind close”
- **Own actions per bar**, overriding the plan's device table
- **Depends on a state**: the bar decides when, a dropdown, presence, switch … decides what – at the start, at the end or both, e.g. “house mode Home → blind to 80 %, Away → 30 %”, or simply “only if someone is home”
- **Mini rules**: switch by a sensor instead of the time, e.g. “on below 3 °C, off above 5 °C”, optionally only in a time window
- Enable / pause a plan with one toggle, shows the next change
- **Skip** (optional): skip a plan today or until a date, or **tap a bar** to skip only this bar once (it turns grey), tap again to undo
- **Compact view**: only today's row, for one plan or a few devices – small cards next to other cards
- Shows the **current state** of the devices of each plan: on / off, blinds and valves with position, lights with brightness, heating with target temperature (can be hidden)
- **Plan card**: a second card for a single plan, to see, switch and skip it anywhere on your dashboards
- **Catches up on missed end actions**: if a device was offline at the end time, it is switched as soon as it is back (can be turned off per plan)
- Manual switching keeps working – the schedule only acts at the times you set
- Works for non-admin users (the Scheduler Component services have no admin check)
- Light and dark theme, mobile layout, German and English
- Reads plans made with the Scheduler Card (simple on/off plans); plans with other conditions or sun-based times are shown read-only

| Editor | Points in time | Own actions per bar | Depends on a state | Mini rule | Mobile |
|---|---|---|---|---|---|
| ![Editor](docs/editor.png) | ![Points](docs/points.png) | ![Bar actions](docs/bar-actions.png) | ![Depends on a state](docs/depends.png) | ![Mini rule](docs/rule.png) | ![Mobile](docs/mobile-dark.png) |

## Installation

1. Install the **Scheduler Component** (HACS → search “Scheduler”) and restart Home Assistant.
2. Install this card via HACS:
   HACS → ⋮ → **Custom repositories** → `https://github.com/SkaFUU/schedule-bars-card`, type **Dashboard** → install.
   <details><summary>Manual installation</summary>

   Copy `schedule-bars-card.js` to `/config/www/` and add `/local/schedule-bars-card.js` as a dashboard resource (type *JavaScript module*).
   </details>
3. Add the card to a dashboard:

```yaml
type: custom:schedule-bars-card
title: Schedules
```

## Options

All options can be set in the visual card editor.

| Option | Default | Description |
|---|---|---|
| `title` | – | Card title |
| `entities` | all | Only show plans that switch one of these entities, and only offer these entities when adding devices. Wildcards allowed, e.g. `cover.*` |
| `domains` | all | Same as `entities`, by domain, e.g. `cover` = all blinds |
| `tags` | – | Only show plans with one of these tags; new plans from this card get the tags |
| `snap` | `15` | Snap of the bars in minutes |
| `show_add` | `true` | Show the “New plan” button |
| `view` | `week` | `compact` = only today's row per plan |
| `plan` | – | Only show this plan (its `sbc-…` tag, selectable in the card editor) |
| `allow_skip` | `false` | Allow skipping: ⏸ per plan (“Skip today / Back on (date) / Resume”), tap a bar in the overview to skip it once, and “Active / Skip once / Off” per bar in the editor. To open the editor, tap the plan name |
| `show_toggle` | `true` | Show the on/off toggle per plan |
| `show_state` | `true` | Show the current state of the devices; `false` = only their names |
| `language` | HA language | `de` or `en` |

Bar colour can be themed with `--sbc-bar-color`.

Compact card for one plan, with skipping:

```yaml
type: custom:schedule-bars-card
title: Garden pump
view: compact
plan: sbc-abc123
allow_skip: true
```

## Card for one plan

The **Schedule Bars Plan Card** shows a single plan. You can turn it on and off there and, if allowed, skip it. Creating and editing is only possible in the Schedule Bars Card.

```yaml
type: custom:schedule-bars-plan-card
plan: sbc-abc123
```

| Option | Default | Description |
|---|---|---|
| `plan` | – | The plan (its `sbc-…` tag, selectable in the card editor). Plans made with the Scheduler Card have no such tag until they are saved once in the Schedule Bars Card |
| `view` | `compact` | `compact` = only today's row, `week` = all days |
| `title` | – | Card title |
| `show_toggle` | `true` | Show the on/off toggle |
| `show_state` | `true` | Show the current state of the devices; `false` = only their names |
| `allow_skip` | `false` | Allow skipping the plan (⏸) or a bar (tap it) |
| `language` | HA language | `de` or `en` |

With `show_toggle: false` and without `allow_skip` the card is view only.

Tip: to manage all plans in one place in the sidebar, create a dashboard (Settings → Dashboards → Add dashboard, “Show in sidebar”) and add the Schedule Bars Card there. Then put single plans on your other dashboards with the Plan Card.

## Several cards

Several cards on one dashboard, each with its own plans:

```yaml
type: custom:schedule-bars-card
title: Blinds
entities:
  - cover.*
---
type: custom:schedule-bars-card
title: Garden
tags: garden
entities:
  - switch.garden_pump
  - valve.*
```

## Bars over midnight

Tap a bar and enter a time at **To** that is before **From**, e.g. 21:00 to 06:00. The bar then ends on the next day. It belongs to the day on which it starts: in the view Mon–Fri / Sat–Sun, a bar on Mon–Fri lasts until Saturday morning.

- The editor and the overview show it in two pieces, one until 24:00 and one from 0:00. Both belong to the same bar. In the editor you can drag the lower edge of the second piece.
- Two bars that end and start at midnight (21:00–24:00 and 0:00–06:00) stay two bars, and the second one switches on again at 0:00. Tap one of them in the editor and press **Join over midnight** to make them one bar.
- If a bar is skipped after midnight while it is running, only this night is skipped.
- If you save, resume or switch on a plan in the card, or undo skipping a bar, while such a bar is running, its start actions run right away – after midnight too.

Limits:

- If not all days have the same bars, the Scheduler Component can only follow such a bar until midnight: a device that comes back after midnight is not switched on any more, and a changed state (see below) is not followed until the end of the bar. The end of the bar always works.
- If a bar over midnight is skipped, its end action still runs at the end of the skipped night.

## Actions that depend on a state

In the plan editor, turn on **“At start” depends on a state**, **“At end” depends on a state** or both, and choose an entity whose state is a text (dropdown, person, switch, binary sensor, …; numeric sensors: see mini rules). Then set an action for each state. Both use the same entity; the one that is off has the same action for all states.

- The bars still decide **when**. The state decides **what** happens at the start and/or end of a bar.
- If the state changes during a bar, the matching start action runs right away.
- The end action applies until the next bar: if the state changes in this time, the matching end action runs right away. If **Catch up on missed end actions** is off, only the state at the end time counts.
- “—” means: nothing is switched, the device stays as it is. For “only if …”, set an action for one state only.
- **Otherwise** applies to all states that are not listed.
- Bars with own actions do not depend on the state.

Limits:

- If the state is unavailable or unknown at the start or end, nothing is switched until it is back. When it comes back, the matching action runs (again). Without catching up, an end action is skipped in this case.
- A device that is offline at the start or end gets the action for the state at the time it is back. But if it goes offline later and the state changes in the meantime, the change is not caught up.
- If a bar is skipped or turned off, state changes from its start until the next bar are not followed. If it is running at that moment, the end action for the current state runs once.
- Scripts, scenes and buttons run only once at the start or end time, not when the state changes.

## Mini rules

**New plan** → **Rule**: choose a numeric sensor, a value for on and a value for off, and the devices.

- The direction follows from the two values: on 3 / off 5 = on below 3, off above 5 (heating, frost protection); on 26 / off 24 = on above 26, off below 24 (cooling, fan).
- Between the two values nothing changes, so the device does not switch back and forth.
- With **Only in a time window** the rule only works between these times; at the end of the window the off action always runs.
- The rule switches when the sensor crosses a value. It is also checked when it is saved or enabled, when the sensor comes back, and daily at midnight (with a time window: at its start).
- Manual switching stays until the next crossing or check.

Limits – do not use a rule as the only protection for anything safety-relevant:

- If the sensor is unavailable, nothing is switched; the device stays as it is.
- If the device is offline while a value is crossed, or restarts in the wrong state, this is only corrected at the next crossing or check.
- When a rule is switched off or deleted, the devices stay as they are.

## How plans are stored

Each plan is stored as one or more Scheduler Component schedules sharing a tag `sbc-…` (one schedule per group of days with the same bars). A bar becomes a time slot that runs the start actions; the end actions run in a separate slot. A point in time is stored as a 1‑minute slot.

The end slot lasts until one second before the next bar (e.g. `11:00:00`–`06:59:59`). While a slot is active, the Scheduler Component waits for unavailable devices and runs the action once they are back, so a missed “off” is caught up. If not all days have the same bars, the end slot lasts until midnight at most. A bar over midnight is one slot over midnight if all days are the same. Otherwise its slot ends at midnight, the end slot is stored on the next day, and an extra tag `sbc_to_HHMM` holds the end time of the bar. The other side of this: “At end” also runs right away when a plan is saved, resumed or switched on outside of a bar. Turn off **Catch up on missed end actions** in the plan editor (tag `sbc_nohold`) to avoid that; the end action then only runs at the end time.

- Before a plan is skipped or opened in the editor, its current version is loaded. If someone else changes the same plan while your editor is open, the last one to save wins.
- Plans created before 0.5.0 are converted the next time they are saved.
- Scripts, scenes, buttons and automation triggers are never caught up, they only run at the end time.
- A device that comes back in the wrong state *after* the action has already run is not corrected.

Skipping uses the `start_date` of the schedules: a skipped plan gets the date it starts again. A bar that is skipped once or turned off is stored in its own schedule (extra tag `sbc_bar`) with its own start date (`2099-12-31` = off). Once that date has passed, the card merges the bar back into the plan on the next save. If a plan has a bar that ends at 24:00, its end action still runs at 00:00 on the day the plan starts again, even though the bar before it was skipped.

If a bar is skipped or turned off while it is running, the card runs its end actions right away. A device that is offline at that moment is not caught up. Undoing this while the bar's time is still running starts it again. Like every save, skipping also re-runs the actions of the time slot that is active in the rest of the plan.

A mini rule is stored as two daily schedules with a tracked sensor condition (extra tags `sbc_rule_on` and `sbc_rule_off`), plus a third one for the off action at the end of a time window (`sbc_rule_end`).

If actions depend on a state, each state with actions has its own schedule with a tracked condition (extra tag `sbc_dep`), “otherwise” has one that excludes all listed states. Start or end actions that do not depend on the state are in a schedule without condition.

After the end of a schedule with only one time slot, the Scheduler Component waits 9 more minutes for unavailable devices. To keep an action from running late, after the next one is due, the card adds a second slot of 1 minute with a condition that is never true (state is *and* is not the same value). This also applies to mini rules with a time window; rules created before 0.8.0 get it the next time they are saved.

Note: as in the Scheduler Component, actions run when a slot starts. When a plan is saved or enabled during a slot, the actions of that slot run again; after a Home Assistant restart only if the slot started while Home Assistant was down.

## Deutsch

Karte für Home Assistant: Zeitpläne per **Balken ziehen** im Wochenraster anlegen, Geräte direkt schalten (Licht, Steckdose, Rollladen auf Position, Heizung …), Zeitraum oder Zeitpunkt, eigene Aktionen pro Balken. Ein Balken kann über Mitternacht gehen, z. B. 21:00 bis 06:00: Balken antippen und bei „Bis“ die Uhrzeit am nächsten Tag eintragen. Ansicht täglich, Mo–Fr / Sa–So oder jeder Tag einzeln. Verpasstes Ausschalten wird nachgeholt, sobald ein Gerät wieder erreichbar ist (pro Plan abschaltbar). Auf Wunsch hängt die Aktion beim Start, beim Ende oder beides von einem Status ab (Auswahlliste, Anwesenheit, Schalter …), z. B. „Voll → 65 %, Mittel → 80 %“ oder „nur wenn jemand zu Hause ist“. Mini-Regeln schalten nach einem Sensorwert statt nach der Uhrzeit, z. B. „unter 3 °C ein, über 5 °C aus“, auf Wunsch nur in einem Zeitfenster. Optional aussetzen (heute / bis Datum, einzelner Balken durch Antippen einmal, im Editor auch dauerhaft) und kompakte Ansicht nur mit heute. Funktioniert auch für Benutzer ohne Admin-Rechte. Benötigt die [Scheduler Component](https://github.com/nielsfaber/scheduler-component).

## Development

No build step – `schedule-bars-card.js` is the whole card.

```
node test/model.test.js          # model tests
node test/ui-check.mjs           # headless browser test (Chrome/Edge) against test/preview.html
```

`test/preview.html` runs the card with a fake Home Assistant and demo data.

## License

MIT © Michael Thallmayer (MT-Automation)
