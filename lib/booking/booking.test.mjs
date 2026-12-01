import test from 'node:test';
import assert from 'node:assert/strict';
import { offsetMinutes, zonedToUtc, localDay, computeSlots, isSlotAvailable, blockOf, groupByGuestDay, isValidTimeZone } from './engine.ts';
import { buildCalendar, fold, icsEscape } from './ics.ts';
import { parseBusy } from './busy.ts';

const MIN = 60_000;
const rules = { duration_min: 30, buffer_before_min: 0, buffer_after_min: 0, min_notice_min: 0, max_days_ahead: 60, slot_step_min: 30, max_per_day: null };
const weekly = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '14:00', end: '16:00' }));
const base = { rules, weekly, overrides: [], busy: [], ownerTz: 'Asia/Karachi', now: Date.UTC(2026, 11, 1), fromDay: '2026-12-07', toDay: '2026-12-07' }; // Mon

test('offsets and validity', () => {
  assert.equal(offsetMinutes(Date.UTC(2026, 11, 1), 'Asia/Karachi'), 300);
  assert.equal(offsetMinutes(Date.UTC(2026, 11, 1), 'America/New_York'), -300);
  assert.equal(offsetMinutes(Date.UTC(2026, 6, 1), 'America/New_York'), -240);
  assert.ok(isValidTimeZone('Australia/Melbourne'));
  assert.ok(!isValidTimeZone('Mars/Base'));
});

test('zonedToUtc, including the hour daylight saving skips', () => {
  assert.equal(zonedToUtc('2026-12-07', '14:00', 'Asia/Karachi'), Date.UTC(2026, 11, 7, 9));
  assert.equal(zonedToUtc('2026-03-08', '02:30', 'America/New_York'), null);
  assert.equal(zonedToUtc('2026-03-08', '03:00', 'America/New_York'), Date.UTC(2026, 2, 8, 7));
  assert.equal(localDay(Date.UTC(2026, 11, 7, 20), 'Asia/Karachi'), '2026-12-08');
});

test('basic slots follow weekly hours', () => {
  const s = computeSlots(base);
  assert.equal(s.length, 4);
  assert.equal(s[0], Date.UTC(2026, 11, 7, 9));
  assert.equal(computeSlots({ ...base, fromDay: '2026-12-06', toDay: '2026-12-06' }).length, 0); // Sunday
});

test('buffers and busy time remove slots', () => {
  const busy = [{ start: Date.UTC(2026, 11, 7, 9, 30), end: Date.UTC(2026, 11, 7, 10) }];
  assert.deepEqual(computeSlots({ ...base, busy }).map((x) => (x - Date.UTC(2026, 11, 7, 9)) / MIN), [0, 60, 90]);
  const withBuf = computeSlots({ ...base, busy, rules: { ...rules, buffer_before_min: 15, buffer_after_min: 15 } });
  assert.deepEqual(withBuf.map((x) => (x - Date.UTC(2026, 11, 7, 9)) / MIN), [90]);
  assert.deepEqual(blockOf(0, 30 * MIN, 10, 5), { start: -10 * MIN, end: 35 * MIN });
});

test('notice, window and daily cap', () => {
  const now = Date.UTC(2026, 11, 7, 9, 10);
  assert.equal(computeSlots({ ...base, now, rules: { ...rules, min_notice_min: 60 } })[0], Date.UTC(2026, 11, 7, 10, 30));
  assert.equal(computeSlots({ ...base, rules: { ...rules, max_days_ahead: 3 } }).length, 0);
  assert.equal(computeSlots({ ...base, rules: { ...rules, max_per_day: 2 }, countsByDay: { '2026-12-07': 2 } }).length, 0);
});

test('overrides close or replace a day', () => {
  assert.equal(computeSlots({ ...base, overrides: [{ day: '2026-12-07', windows: [] }] }).length, 0);
  const s = computeSlots({ ...base, overrides: [{ day: '2026-12-07', windows: [{ start: '20:00', end: '21:00' }] }] });
  assert.equal(s.length, 2);
  assert.equal(s[0], Date.UTC(2026, 11, 7, 15));
});

test('stale slot is rejected', () => {
  const s = computeSlots(base)[0];
  assert.ok(isSlotAvailable(base, s));
  assert.ok(!isSlotAvailable({ ...base, busy: [{ start: s, end: s + MIN }] }, s));
  assert.ok(!isSlotAvailable(base, s + 7 * MIN));
});

test('slots across a daylight saving change in the owner zone', () => {
  const ny = { ...base, ownerTz: 'America/New_York', weekly: [{ weekday: 0, start: '01:00', end: '04:00' }], fromDay: '2026-03-08', toDay: '2026-03-08', now: Date.UTC(2026, 2, 1) };
  const s = computeSlots(ny); // 02:00-03:00 does not exist
  assert.equal(s.length, 4); // 01:00, 01:30, 03:00, 03:30
});

test('grouping by guest day', () => {
  const g = groupByGuestDay([Date.UTC(2026, 11, 7, 23), Date.UTC(2026, 11, 8, 1)], 'Australia/Melbourne');
  assert.deepEqual(Object.keys(g), ['2026-12-08']);
});

test('ics basics', () => {
  assert.equal(icsEscape('a,b;c\nd'), 'a\\,b\;c\\nd');
  const long = 'DESCRIPTION:' + 'é'.repeat(80);
  for (const l of fold(long).split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75);
  assert.equal(fold(long).replace(/\r\n /g, ''), long);
  const out = buildCalendar({ name: 'Calls', refreshHours: 1, now: Date.UTC(2026, 11, 1), events: [{ uid: 'u1@x', start: Date.UTC(2026, 11, 7, 9), end: Date.UTC(2026, 11, 7, 9, 30), summary: 'Call, with Sam', attendees: [{ name: 'Sam', email: 'sam@x.com' }] }] });
  assert.ok(out.startsWith('BEGIN:VCALENDAR\r\n') && out.endsWith('END:VCALENDAR\r\n'));
  assert.ok(out.includes('DTSTART:20261207T090000Z') && out.includes('SUMMARY:Call\\, with Sam') && out.includes('REFRESH-INTERVAL;VALUE=DURATION:PT1H'));
  assert.ok(!/[^\r]\n/.test(out));
  const invite = buildCalendar({ name: 'x', method: 'REQUEST', events: [] });
  assert.ok(invite.includes('METHOD:REQUEST') && !invite.includes('X-WR-CALNAME'));
});

test('busy feed parsing', () => {
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0',
    'BEGIN:VEVENT', 'UID:a', 'DTSTART:20261207T100000Z', 'DTEND:20261207T110000Z', 'RRULE:FREQ=DAILY;COUNT=3', 'EXDATE:20261208T100000Z', 'SUMMARY:x', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:a', 'RECURRENCE-ID:20261209T100000Z', 'DTSTART:20261209T150000Z', 'DTEND:20261209T160000Z', 'SUMMARY:moved', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:b', 'DTSTART;VALUE=DATE:20261210', 'DTEND;VALUE=DATE:20261211', 'SUMMARY:all day', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:c', 'DTSTART:20261211T100000Z', 'DTEND:20261211T110000Z', 'TRANSP:TRANSPARENT', 'SUMMARY:free', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:d', 'DTSTART:20261212T100000Z', 'DTEND:20261212T110000Z', 'STATUS:CANCELLED', 'SUMMARY:gone', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:e', 'DTSTART:20270101T100000Z', 'DTEND:20270101T110000Z', 'SUMMARY:outside range', 'END:VEVENT',
    'END:VCALENDAR', ''].join('\r\n');
  const b = parseBusy(ics, Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 31));
  assert.deepEqual(b.map((i) => new Date(i.start).toISOString()), ['2026-12-07T10:00:00.000Z', '2026-12-09T15:00:00.000Z']);
});
