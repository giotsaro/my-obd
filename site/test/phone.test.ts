import assert from 'node:assert/strict';
import test from 'node:test';
import { addToLog, phoneOf, question, withLatest } from '../src/phone';

test('only questions leave the terminal', () => {
  for (const [typed, sent] of [['ati', 'ATI'], [' AT RV\r\n', 'ATRV'], ['01 0c', '010C'], ['03', '03'], ['0902', '0902'], ['ATTP6', 'ATTP6']]) assert.equal(question(typed), sent, typed);
  for (const typed of ['', '04', '0 4', '0400', '08', '14FFFFFF', '2E0100', '2F0101', '3101', 'ATCAF0', 'ATPP0CSV23', 'ATSH7E0', 'ATSP0', 'ATSPA6', '0100\r04', '03\n04', 'SF,1', 'АТI'])
    assert.equal(question(typed), undefined, JSON.stringify(typed));
});

test('a strange message from the phone does not break the page', () => {
  for (const m of [undefined, null, 'x', {}, { state: 'flying' }]) assert.equal(phoneOf(m), undefined);
  const p = phoneOf({ state: 'idle', link: 'usb', adapter: 5, trip: { start: 'x', km: 1 }, scan: { at: 'now', stored: [] }, error: {}, report: 'a\nb' })!;
  assert.deepEqual(JSON.parse(JSON.stringify(p)), { state: 'idle', report: 'a\nb', terminal: 'closed' });
  assert.deepEqual(phoneOf({ state: 'connected', scan: { at: '2026-12-30T10:00:00Z', stored: ['P0301'] } })!.scan?.pending, []);
});

test('the newest check takes the place of the one it repeats', () => {
  const scan = (at: string, ...stored: string[]) => ({ at, stored, pending: [] });
  const old = [scan('2026-01-02', 'P0301'), scan('2026-01-01')];
  assert.deepEqual(withLatest(old, scan('2026-01-03', 'P0301')).map((s) => s.at), ['2026-01-03', '2026-01-01']);
  assert.equal(withLatest(old, scan('2026-01-03')).length, 3);
  assert.equal(withLatest(old, scan('2026-01-02', 'P0420')), old);
  assert.equal(withLatest([], scan('2026-01-03')).length, 1);
});

test('answers are joined in order, and a new opening starts again', () => {
  let log = { n: 0, text: '' };
  for (const [n, text] of [[1, 'a'], [2, 'b'], [2, 'b'], [1, 'c'], [2, 'd']] as const) log = addToLog(log, { n, text });
  assert.equal(log.text, 'ab\ncd');
  assert.match(addToLog(log, { n: 4, text: 'e' }).text, /დაიკარგა/);
});
