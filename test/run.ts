import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { doCommands, tellSite, type Tries } from '../src/commands';
import { noteCodes, type CodeLog } from '../src/codeLog';
import { readCar, waitForCar, type DriveHooks } from '../src/drive';
import { explainDtc } from '../src/obd/dtc';
import { Elm327 } from '../src/obd/elm327';
import { chooseFuelSource, fuelUse, litresPerHourFromAir } from '../src/obd/fuel';
import { createBleTransport, createRawBleTransport, looksLikeAdapter, NotElmError, pickAdapter } from '../src/obd/gatt';
import { CLONE_GATT, createSimulatedLink, RN4020_GATT } from '../src/obd/gatt-simulator';
import { decodeDtc, parseDtcs, parseMessages, parseProtocol, parseVin, throwIfError } from '../src/obd/protocol';
import { ElmSimulator } from '../src/obd/simulator';
import { readOnly, visible } from '../src/obd/terminal';
import { checkSite, parseAddress, unsent, upload, type Item, type Sent } from '../src/upload';
import { mileage, oilLeft, oilWarning, settle, typedKm, type Service } from '../src/service';
import { monitorsOf } from '../src/obd/monitors';
import { readiness } from '../src/readiness';
import { listCars } from '../src/carList';
import { warnings } from '../src/warnings';
import type { Transport } from '../src/obd/transport';
import { clearOnRequest, type ClearCommand } from '../src/remoteClear';
import { putTrip, TripRecorder, type Trip } from '../src/trip';
import { lookUpVehicle, parseVehicle, vehicleName } from '../src/vehicle';

const CAN11 = parseProtocol('A6');

/** Same contract as src/obd/tcp.ts, on Node's net module. */
function nodeTcp(port: number): Transport {
  const s = new net.Socket();
  let closed = false;
  const t: Transport = {
    onData: () => {},
    onClose: () => {},
    open: () => new Promise((res, rej) => {
      s.once('error', rej);
      s.connect(port, '127.0.0.1', res);
      s.on('data', (d) => t.onData(d.toString('latin1')));
      s.on('close', () => !closed && t.onClose('closed'));
    }),
    write: (x) => void s.write(x),
    close: () => { closed = true; s.destroy(); },
  };
  return t;
}

/** Adapter over real TCP, answering in small chunks as the hardware does. */
async function serve(answer: (cmd: string, sock: net.Socket) => string | undefined) {
  const server = net.createServer((sock) => {
    sock.on('error', () => {});
    sock.on('data', async (d) => {
      const reply = answer(d.toString().replace('\r', ''), sock);
      for (let i = 0; reply && i < reply.length; i += 7) {
        sock.write(reply.slice(i, i + 7));
        await new Promise((r) => setImmediate(r));
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { port: (server.address() as net.AddressInfo).port, close: () => server.close() };
}

test('decodes trouble codes', () => {
  assert.equal(decodeDtc(0x04, 0x20), 'P0420');
  assert.equal(decodeDtc(0xc1, 0x00), 'U0100');
  assert.equal(decodeDtc(0x92, 0x3f), 'B123F');
  assert.equal(decodeDtc(0x5a, 0xbc), 'C1ABC');
});

test('joins interleaved multi-frame replies from two ECUs', () => {
  const raw = [
    '7E81008430304200171', '7E91008430303000301', // length 8: 43, count, first two codes
    '7E82103020000000000', '7E92103040000000000', // third code, then padding
  ].join('\r');
  assert.deepEqual(parseDtcs(parseMessages(raw, CAN11), 3, true), ['P0420', 'P0171', 'P0302', 'P0300', 'P0301', 'P0304']);
});

test('a lost frame is an error, not an empty result', () => {
  assert.throws(() => parseMessages('7E81008430304200171\r', CAN11), /BAD_REPLY/);
  assert.throws(() => parseMessages('7E81014490201444541\r7E8224D4F3030303030\r', CAN11), /BAD_REPLY/);
});

test('29-bit CAN and spaces', () => {
  const p = parseProtocol('A7');
  assert.deepEqual(parseMessages('18 DA F1 10 04 41 0C 1A F8 00 00 00\r', p)[0].data, [0x41, 0x0c, 0x1a, 0xf8]);
});

test('older non-CAN protocols', () => {
  const p = parseProtocol('A5');
  assert.deepEqual(parseDtcs(parseMessages('43 01 33 00 00 00 00\r', p), 3, false), ['P0133']);
  const vin = '49020100000031\r49020244344750\r49020330305235\r49020435423132\r49020533343536\r';
  assert.equal(parseVin(parseMessages(vin, p), false), '1D4GP00R55B123456');
});

test('adapter errors', () => {
  assert.throws(() => throwIfError('SEARCHING...\rUNABLE TO CONNECT\r'), /UNABLE_TO_CONNECT/);
  assert.throws(() => throwIfError('BUS INIT: ...ERROR'), /BUS_ERROR/);
  assert.doesNotThrow(() => throwIfError('SEARCHING...\r4100981A8003'));
});

test('full session over TCP', async () => {
  const sim = new ElmSimulator();
  const s = await serve((c) => sim.reply(c));
  const elm = new Elm327(nodeTcp(s.port));
  await elm.connect();
  assert.equal(elm.adapter, 'ELM327 v1.5');
  assert.equal(elm.vin, 'DEM00000000000001');
  assert.ok(elm.pids.some((p) => p.pid === 0x0c) && elm.pids.some((p) => p.pid === 0x5b));
  // Concurrent callers must be serialised on the one link.
  const values = await Promise.all(elm.pids.map((p) => elm.read(p)));
  assert.ok(values.every((v) => v !== undefined));
  assert.equal(await elm.voltage(), 14.1);
  assert.equal((await elm.readFuel(60))?.per, '100km');
  assert.equal((await elm.readFuel(0))?.per, 'hour');
  assert.deepEqual(await elm.scan(), { stored: ['P0420', 'P0171'], pending: ['P0302'], permanent: [], checkEngine: true, milKm: 120, milMinutes: 150, clearedKm: 2140, clearedMinutes: 3300, warmUps: 61,
    monitors: { ready: ['misfire', 'fuel', 'components', 'catalyst', 'evap', 'o2', 'o2Heater'], waiting: [] } });
  assert.equal(readiness(await elm.scan())?.doubt, false);
  await elm.clearDtcs();
  const after = await elm.scan();
  assert.deepEqual(after.stored, []);
  assert.deepEqual(after.monitors?.waiting, ['catalyst', 'evap', 'o2', 'o2Heater']);
  assert.equal(readiness(after)?.doubt, true);
  elm.close();
  s.close();
});

test('tells whether a clean car was only just cleared', () => {
  // Petrol, diesel, and a module that has no checks of its own.
  assert.deepEqual(monitorsOf([[0, 0x07, 0x65, 0x04], [0, 0, 0, 0]])?.waiting, ['evap']);
  assert.deepEqual(monitorsOf([[0, 0x1f, 0xc3, 0x42]])?.waiting, ['misfire', 'nox', 'dpf']);
  assert.equal(monitorsOf([[0, 0, 0, 0]]), undefined);
  assert.equal(monitorsOf([[0x82]]), undefined);
  assert.equal(readiness({ stored: [] }), undefined);
  assert.equal(readiness({ stored: [], monitors: { ready: ['o2'], waiting: ['evap'] } })?.doubt, false);
  assert.equal(readiness({ stored: [], clearedKm: 12 })?.doubt, true);
  assert.equal(readiness({ stored: [], clearedKm: 9000, permanent: ['P0420'] })?.doubt, true);
});

test('refused clear is reported', async () => {
  const sim = new ElmSimulator();
  const s = await serve((c) => (c === '04' ? '7E8037F042200000000\r\r>' : sim.reply(c)));
  const elm = new Elm327(nodeTcp(s.port));
  await elm.connect();
  await assert.rejects(elm.clearDtcs(), /REJECTED/);
  elm.close();
  s.close();
});

test('a slow command does not shift later replies', async () => {
  const sim = new ElmSimulator();
  const s = await serve((c) => (c === '010C' ? undefined : c === ' ' ? 'STOPPED\r\r>' : sim.reply(c)));
  const elm = new Elm327(nodeTcp(s.port));
  await elm.connect();
  await assert.rejects(elm.read(elm.pids.find((p) => p.pid === 0x0c)!), /TIMEOUT/);
  assert.equal(await elm.voltage(), 14.1);
  elm.close();
  s.close();
});

test('losing Wi-Fi mid-command rejects and notifies', async () => {
  const sim = new ElmSimulator();
  const s = await serve((c, sock) => (c === '03' ? void sock.destroy() : sim.reply(c)));
  const elm = new Elm327(nodeTcp(s.port));
  await elm.connect();
  let notified = false;
  elm.onDisconnect = () => { notified = true; };
  await assert.rejects(elm.scan(), /DISCONNECTED/);
  assert.ok(notified);
  s.close();
});

test('names the car and never sends the serial number', async (t) => {
  let url = '';
  t.mock.method(globalThis, 'fetch', async (u: string) => {
    url = u;
    return Response.json({ Results: [{ Make: 'KIA', Model: 'Niro', ModelYear: '2019' }] });
  });
  const v = await lookUpVehicle('KNDCB3LC8K5123456');
  assert.equal(vehicleName(v!), 'KIA Niro 2019');
  assert.ok(url.includes('/KNDCB3LC*K5?') && !url.includes('123456'));
});

test('a car from another market gets only its make', () => {
  assert.deepEqual(parseVehicle({ Results: [{ Make: 'VOLKSWAGEN', Model: '', ModelYear: '2010' }] }), { make: 'VOLKSWAGEN' });
  assert.equal(parseVehicle({ Results: [{ Make: '' }] }), undefined);
});

test('explains codes without guessing at maker-specific ones', () => {
  assert.ok(explainDtc('P0420').exact && explainDtc('P0420').causes.length > 0);
  assert.match(explainDtc('P0312').title, /12$/);
  assert.equal(explainDtc('P0313').exact, false);
  assert.ok(explainDtc('P0198').causes.length > 0 && !explainDtc('P0198').exact);
  for (const c of ['P1326', 'C1ABC', 'B123F', 'U1000', 'P3400']) assert.deepEqual(explainDtc(c).causes, []);
});

test('works fuel use out from what the car offers', () => {
  // 10 g/s of air at the ideal mixture burns 36000 / 14.7 = 2449 g, or 3.29 l, of petrol an hour.
  assert.ok(Math.abs(litresPerHourFromAir(10) - 3.29) < 0.01);
  assert.equal(litresPerHourFromAir(10, 0), litresPerHourFromAir(10));
  assert.deepEqual(fuelUse(6, 60, 'rate'), { litresPerHour: 6, litres: 10, per: '100km', estimated: false });
  assert.deepEqual(fuelUse(0.8, 0, 'maf'), { litresPerHour: 0.8, litres: 0.8, per: 'hour', estimated: true });
  assert.equal(chooseFuelSource(new Set([0x10, 0x5e]), 4), 'rate');
  assert.equal(chooseFuelSource(new Set([0x10]), 4), undefined, 'no air flow estimate for a diesel');
  assert.equal(chooseFuelSource(new Set([0x0d]), 1), undefined);
});

for (const [name, gatt] of [['a common clone', CLONE_GATT], ['an RN4020 module', RN4020_GATT]] as const) {
  test(`reads a car over Bluetooth through ${name}`, async () => {
    const sim = new ElmSimulator('KNDCB3LC8K5000000');
    const elm = new Elm327(createBleTransport(createSimulatedLink('OBDII', [...gatt], (x) => sim.reply(x.trim()))));
    await elm.connect();
    assert.equal(elm.vin, 'KNDCB3LC8K5000000');
    assert.deepEqual((await elm.scan()).stored, ['P0420', 'P0171']);
    elm.close();
  });
}

test('a Bluetooth adapter that sleeps through the first command still connects', async () => {
  const sim = new ElmSimulator();
  let asked = 0;
  const elm = new Elm327(createBleTransport(createSimulatedLink('OBDII', CLONE_GATT, (x) => (asked++ ? sim.reply(x.trim()) : undefined))));
  await elm.connect();
  elm.close();
});

test('a Bluetooth adapter with its own language gives a report', async () => {
  const elm = new Elm327(createBleTransport(createSimulatedLink('SAVY', RN4020_GATT, () => '\x01OK')));
  const e = await elm.connect().then(() => assert.fail('connected'), (x) => x);
  assert.ok(e instanceof NotElmError);
  assert.match(e.report, /Name: SAVY\nManufacturer: SAVY\nSerial number: SAVY\n/);
  assert.match(e.report, /000301 \[Read, Write, WriteWithoutResponse, Notify, Indicate\]/);
  assert.match(e.report, /got 01 4F 4B 01 4F 4B 01 4F 4B  "\.OK\.OK\.OK"/);
});

test('an adapter that only takes acknowledged commands connects', async () => {
  const sim = new ElmSimulator('KNDCB3LC8K5000000');
  const elm = new Elm327(createBleTransport(createSimulatedLink('SAVY', RN4020_GATT, (x, _, acknowledged) => (acknowledged ? sim.reply(x.trim()) : undefined))));
  await elm.connect();
  assert.equal(elm.vin, 'KNDCB3LC8K5000000');
  elm.close();
});

test('the terminal sends only what reads', () => {
  for (const [typed, sent] of [['ati', 'ATI'], ['at rv', 'ATRV'], ['01 0C', '010C'], ['010C1', '010C1'], ['03', '03'], ['0902', '0902'], ['22 F1 90', '22F190'], ['ATTPA6', 'ATTPA6']]) assert.equal(readOnly(typed), sent);
  // Clearing codes, controlling parts, writing, and anything that could disguise those.
  for (const typed of ['04', '0 4', '044', '08', '0801', '1101', '14FFFFFF', '2EF19001', '3101FF00', '2701', '1001', 'ATCAF0', 'ATPP0CSV23', 'ATSP0', 'ATTPB', 'ATSH7E0', 'ATMA', 'ATBRD10', '03\r04', '0100\n04', '0104;04', 'STPX', '', 'x', '0']) assert.equal(readOnly(typed), undefined, typed);
});

test('reads the mileage of a car that gives it', async () => {
  const sim = new ElmSimulator('KNDCB3LC8K5000000');
  sim.odometerKm = 123456.7;
  const elm = new Elm327(createBleTransport(createSimulatedLink('OBDII', CLONE_GATT, (x) => sim.reply(x.trim()))));
  await elm.connect();
  const pid = elm.pids.find((p) => p.pid === 0xa6)!;
  assert.equal(await elm.read(pid), 123456.7);
  elm.close();
});

test('mileage grows with trips, and the oil change is due in time', () => {
  const trip = (start: string, end: string, km: number): Trip => ({ start, end, km, maxSpeed: 50 });
  const s: Service = { km: { value: 100000, at: '2026-01-10T12:00:00Z' }, oil: { km: 92000, every: 8500 } };
  const trips = [trip('2026-01-12T10:00:00Z', '2026-01-12T11:00:00Z', 30), trip('2026-01-10T11:30:00Z', '2026-01-10T12:30:00Z', 40), trip('2026-01-09T10:00:00Z', '2026-01-09T11:00:00Z', 99)];
  assert.equal(mileage(s, trips), 100050);
  assert.equal(oilLeft(s, 100050), 450);
  assert.match(oilWarning(450)!, /დარჩა დაახლოებით 450/);
  assert.match(oilWarning(-20)!, /20 კმ-ით გადააცილეთ/);
  assert.equal(oilWarning(501), undefined);
  // Old trips may be dropped from the list after this.
  const settled = settle(s, trips, Date.parse('2026-01-12T12:00:00Z'));
  assert.deepEqual(settled.km, { value: 100020, at: '2026-01-10T12:30:00Z' });
  assert.equal(mileage(settled, trips.slice(0, 1)), 100050);
  assert.equal(settle(settled, trips, Date.parse('2026-01-12T12:00:00Z')), settled);
  assert.equal(typedKm('62 000', true), 62000 * 1.609344);
  for (const bad of ['', '0', '-5', '12a', '99999999']) assert.equal(typedKm(bad, false), undefined);
});

test('lists every car that was connected, the newest first', () => {
  const trip = (vin: string | undefined, end: string, km: number): Trip => ({ vin, start: end, end, km, maxSpeed: 50 });
  const known = {
    trips: [trip('A', '2026-12-20T10:00:00Z', 10), trip('A', '2026-12-19T10:00:00Z', 5), trip(undefined, '2026-12-01T10:00:00Z', 3)],
    scans: [{ vin: 'A', at: '2026-12-18T10:00:00Z', stored: ['P0420'], pending: ['P0420', 'P0302'] }],
    // C has nothing left but the time of its last check.
    codeLog: { events: [], checked: { A: '2026-12-18T10:00:00Z', C: '2026-12-25T10:00:00Z', DEMO: '2026-12-30T10:00:00Z' } },
    parked: [{ vin: 'A', at: '2026-12-21T10:00:00Z' }],
  };
  const rows = listCars(known, undefined, 'DEMO');
  assert.deepEqual(rows.map((r) => [r.vin, r.last, r.trips, r.km, r.codes]), [
    ['C', '2026-12-25T10:00:00Z', 0, 0, undefined],
    ['A', '2026-12-21T10:00:00Z', 2, 15, 2],
    [undefined, '2026-12-01T10:00:00Z', 1, 3, undefined],
  ]);
  const live = listCars(known, { vin: undefined }, 'DEMO');
  assert.deepEqual(live.map((r) => [r.vin, r.now]), [[undefined, true], ['C', false], ['A', false]]);
});

test('the terminal shows every byte', () => assert.equal(visible('ATI\r\r\nELM\x00\x1f\r>'), 'ATI\nELM<00><1F>\n>'));

test('the terminal talks to an adapter that is no ELM327, and shows a refusal', async () => {
  const heard: string[] = [];
  const link = createSimulatedLink('SAVY', RN4020_GATT, (x) => (x === 'ATI\r' ? '?!' : undefined));
  const t = createRawBleTransport(link);
  t.onData = (x) => heard.push(x);
  await t.open();
  t.write('ATI\r');
  await new Promise((r) => setTimeout(r, 30));
  link.write = async () => Promise.reject(new Error('Encryption is insufficient'));
  t.write('ATI\r');
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(heard, ['?!', '\r[Encryption is insufficient]\r']);
  t.close();
});

test('the adapter is chosen without asking only when there is no doubt', () => {
  const mldp = '00035B03-58E6-07DD-021A-08123A000300';
  const seen = (id: string, name?: string, services: string[] = []) => ({ id, name, rssi: -60, likely: looksLikeAdapter(name, services) });
  const savy = seen('savy', undefined, [mldp]);
  const [tv, elm, silent] = [seen('tv', 'TV'), seen('elm', 'OBDII'), seen('silent')];
  assert.equal(pickAdapter([tv, silent, savy]), savy);
  assert.equal(pickAdapter([tv, elm, savy]), undefined);
  assert.equal(pickAdapter([tv, elm, savy], 'savy'), savy);
  assert.equal(pickAdapter([tv, silent], 'silent'), silent);
  assert.equal(pickAdapter([tv, silent]), undefined);
});

test('a silent adapter is listened to, and what it says or does goes into the report', async () => {
  const report = async (hangUp: boolean) => {
    const link = createSimulatedLink('SAVY', RN4020_GATT, (x) => {
      // Left to be read, not announced.
      if (x === '0100\r') link.read = async () => [0x0d, 0x0a];
      if (x !== 'STI\r\n') return;
      const at = RN4020_GATT[2];
      setTimeout(() => (hangUp ? link.onClose() : link.onData(at.service, at.uuid, [0x24, 0x41])), 30);
    });
    return new Elm327(createBleTransport(link, false, 100)).connect().then(() => assert.fail('connected'), (e) => {
      assert.ok(e instanceof NotElmError);
      return e.report;
    });
  };
  const spoke = await report(false);
  assert.match(spoke, /sent ATI, no reply/);
  assert.match(spoke, /0003ff holds: 53 41 56 59  "SAVY"/);
  assert.match(spoke, /asked "STI\\r\\n"\n.* 0+35b03.*000301: 24 41  "\$A"\n.* asked "0100\\r"/);
  assert.match(spoke, /asked "0100\\r"\n.* now holds: 0D 0A  "\.\."\n.* asked/);
  assert.match(spoke, / still connected, 1 packets in all$/);
  assert.match(await report(true), /the adapter ended the connection$/);
});

test('an adapter that only sends empty lines is still questioned', async () => {
  const link = createSimulatedLink('SAVY', RN4020_GATT, (x) => (x === 'ATI\r' ? '\r\n' : undefined));
  link.read = () => Promise.reject(new Error('Reading is not permitted'));
  const e = await new Elm327(createBleTransport(link, false, 50)).connect().then(() => assert.fail('connected'), (x) => x);
  assert.ok(e instanceof NotElmError);
  assert.match(e.report, /sent ATI, got 0D 0A/);
  assert.match(e.report, /asked "0100\\r\\n"\n.* still connected, 3 packets in all$/);
});

test('an adapter that hangs up on the questions gives a report, not just a lost connection', async () => {
  const run = (patient: boolean) => {
    let asked = 0;
    const link = createSimulatedLink('SAVY', RN4020_GATT, () => void (asked++ && link.onClose()));
    return new Elm327(createBleTransport(link, patient, 50)).connect().then(() => assert.fail('connected'), (x) => x);
  };
  assert.match((await run(false)).report, /listening\n.* asked "ATI\\r"\n.* asked "ATI\\r"\n.* the adapter ended the connection$/);
  assert.ok(!((await run(true)) instanceof NotElmError));
});

test('a device without a known serial port is told apart, and is sent nothing', async () => {
  let sent = 0;
  const link = createSimulatedLink('Lamp', [{ service: 'fe59', uuid: '8ec9', properties: ['Write', 'Indicate'] }], () => String(sent++));
  await assert.rejects(new Elm327(createBleTransport(link)).connect(), /NOT_ELM/);
  assert.equal(sent, 0);
});

test('a Bluetooth link that drops while connecting or later is noticed', async () => {
  const silent = createSimulatedLink('OBDII', CLONE_GATT, () => undefined);
  const connecting = new Elm327(createBleTransport(silent)).connect();
  setTimeout(() => silent.onClose(), 20);
  await assert.rejects(connecting, /DISCONNECTED/);

  const sim = new ElmSimulator();
  const link = createSimulatedLink('OBDII', CLONE_GATT, (x) => sim.reply(x.trim()));
  const elm = new Elm327(createBleTransport(link));
  await elm.connect();
  const dropped = new Promise<void>((r) => (elm.onDisconnect = () => r()));
  link.onClose();
  await dropped;
});

test('spots adapters in the search list', () => {
  assert.ok(looksLikeAdapter('IOS-Vlink'));
  assert.ok(looksLikeAdapter(undefined, ['FFF0']));
  assert.ok(!looksLikeAdapter('TV', ['180f']));
});

const FAST = { pollPause: 1, speedPause: 1, fuelEvery: 0, voltageCheck: 5, patience: 60000, voltageCheckLate: 5, retryCar: 0, parked: 20 };

/** A car whose ignition can be switched, and everything it was asked. */
async function car() {
  const sim = new ElmSimulator();
  const asked: string[] = [];
  const t: Transport = {
    onData: () => {}, onClose: () => {}, open: async () => {}, close: () => {},
    write: (x) => { asked.push(x.trim()); setImmediate(() => t.onData(sim.reply(x.trim()))); },
  };
  const elm = new Elm327(t);
  await elm.openAdapter();
  return { sim, asked, elm };
}
const hooks = (h: Partial<DriveHooks>): DriveHooks => ({
  active: () => true, speedOnly: () => false, background: () => false,
  onValue: () => {}, onFuel: () => {}, onVoltage: () => {}, onSample: () => {}, onRound: () => {}, ...h,
});

test('waits for the car without asking its bus anything, then connects', async () => {
  const { sim, asked, elm } = await car();
  sim.ignition = false;
  const waiting = waitForCar(elm, { active: () => true, takeWish: () => false }, FAST);
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(asked.filter((c) => c === 'ATRV').length > 2);
  assert.ok(!asked.some((c) => /^0/.test(c)), 'the sleeping car was asked something');
  sim.ignition = true;
  assert.equal(await waiting, true);
  assert.equal(elm.vin, 'DEM00000000000001');
});

test('tries a car with a resting battery when asked to', async () => {
  const { sim, asked, elm } = await car();
  sim.ignition = false;
  let wishes = 1;
  let on = true;
  const waiting = waitForCar(elm, { active: () => on, takeWish: () => wishes-- > 0 }, FAST);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(asked.filter((c) => c === '0100').length, 1);
  on = false;
  assert.equal(await waiting, false);
});

test('notices that the car was switched off, and finds it again', async () => {
  const { sim, elm } = await car();
  await elm.openCar();
  let samples = 0;
  setTimeout(() => (sim.ignition = false), 60);
  assert.equal(await readCar(elm, hooks({ onSample: (s) => s.speed && s.fuel && samples++ }), FAST), 'off');
  assert.ok(samples > 0);
  sim.ignition = true;
  assert.equal(await waitForCar(elm, { active: () => true, takeWish: () => false }, FAST), true);
  let rounds = 0;
  assert.equal(await readCar(elm, hooks({ active: () => rounds < 2, speedOnly: () => true, onRound: () => { rounds++; } }), FAST), 'closed');
});

test('adds up a trip', () => {
  const at = Date.parse('2026-01-01T10:00:00Z');
  const fuel = { litresPerHour: 6, litres: 0, per: 'hour' as const, estimated: true };
  const r = new TripRecorder('V');
  r.add({ at, speed: 0, fuel });
  assert.equal(r.trip, undefined, 'standing still is not a trip');
  for (let s = 1; s <= 601; s += 2) r.add({ at: at + s * 1000, speed: 60, fuel });
  assert.ok(Math.abs(r.trip!.km - 10) < 0.001);
  assert.ok(Math.abs(r.trip!.litres! - 1) < 0.001);
  assert.equal(r.trip!.gaps, undefined);
  const end = r.trip!.end;
  r.add({ at: at + 610000, speed: 0, fuel });
  assert.equal(r.trip!.end, end, 'waiting at the end is not driving');

  // Two minutes without readings: the way is not guessed.
  r.add({ at: at + 730000, speed: 60 });
  assert.equal(r.trip!.gaps, true);
  assert.ok(r.trip!.km < 10.2);
});

test('a short stop continues the trip, a long one starts another', () => {
  const at = Date.parse('2026-01-01T10:00:00Z');
  const before = { start: '2026-01-01T09:00:00.000Z', end: '2026-01-01T09:58:00.000Z', vin: 'V', km: 40, maxSpeed: 90 };
  const soon = new TripRecorder('V', before);
  soon.add({ at, speed: 10 });
  assert.equal(soon.trip!.km, 40);
  assert.equal(putTrip([before], soon.trip!).length, 1);
  const later = new TripRecorder('V', before);
  later.add({ at: at + 600000, speed: 10 });
  assert.equal(putTrip([before], later.trip!).length, 2);
});

test('warns about a weak battery and little fuel', () => {
  assert.deepEqual(warnings(14.1, 60), []);
  assert.equal(warnings(11.8, 10).length, 2);
  assert.deepEqual(warnings(undefined, undefined), []);
});

test('notes the way and the longer stops', () => {
  const start = Date.parse('2026-01-01T10:00:00Z');
  const r = new TripRecorder('V');
  let latitude = 41.7;
  const go = (from: number, to: number, speed: number) => {
    for (let s = from; s < to; s += 2) {
      latitude += (speed / 3.6) * 2 / 111195;
      r.add({ at: start + s * 1000, speed }, { latitude, longitude: 44.8 });
    }
  };
  go(0, 100, 36);
  go(100, 160, 0); // a traffic light
  go(160, 260, 36);
  const stoppedAt = latitude;
  go(260, 460, 0);
  go(460, 500, 36);
  assert.equal(r.trip!.stops!.length, 1);
  assert.ok(Math.abs(r.trip!.stops![0].latitude! - stoppedAt) < 1e-6);
  assert.equal(r.trip!.stops![0].at, '2026-01-01T10:04:20.000Z');
  assert.ok(Math.abs(r.trip!.movingSeconds! - 238) <= 4);
  // 2.4 km at a point each 50 to 60 m, none while standing.
  assert.ok(r.route.length > 35 && r.route.length < 50, String(r.route.length));

  const next = new TripRecorder('V', r.trip, r.route);
  next.add({ at: start + 700000, speed: 20 }, { latitude: latitude + 0.01, longitude: 44.8 });
  assert.equal(next.route.length, r.route.length + 1);
  assert.equal(next.trip!.stops!.length, 2);
});

/** The site's upload API, version 1, as far as the app sees it. */
async function site(refuse: (id: string) => boolean = () => false) {
  const requests: any[] = [];
  let status = 200;
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', (d) => (body += d)).on('end', () => {
      const end = (s: number, x: object) => r.writeHead(s, { 'Content-Type': 'application/json' }).end(JSON.stringify(x));
      if (q.headers.authorization !== 'Bearer 0123456789abcdef') return end(401, {});
      if (q.url === '/api/ping') return end(200, { ok: true, version: 1 });
      if (status !== 200) return end(status, {});
      const data = JSON.parse(body);
      requests.push(data);
      const saved: Record<string, string[]> = {};
      const errors: object[] = [];
      for (const [list, all] of Object.entries<any[]>(data)) {
        if (!Array.isArray(all)) continue;
        all.forEach((x, index) => {
          const id = x.id ?? x.at ?? x.vin;
          if (refuse(id)) errors.push({ list, index, id, error: 'km' });
          else (saved[list] ??= []).push(id);
        });
      }
      end(200, { saved, errors });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const address = `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
  return { at: { address, key: '0123456789abcdef' }, requests, setStatus: (s: number) => (status = s), close: () => server.close() };
}
const item = (id: string, size = 10, mark = '1'): Item => ({ list: 'trips', id, key: id, mark, body: async () => ({ id, pad: 'x'.repeat(size) }) });

test('uploads in small requests, each thing once', async () => {
  const s = await site((id) => id === 't3');
  const items = [...Array(45)].map((_, i) => item(`t${i}`));
  let kept: Sent = {};
  const r = await upload(s.at, items, {}, (x) => (kept = x));
  assert.equal(r.error, undefined);
  assert.equal(r.refused, 1);
  assert.deepEqual(s.requests.map((q) => q.trips.length), [20, 20, 5]);
  assert.equal(unsent(items, kept).length, 0, 'a refused trip is not sent again unchanged');
  // The trip went on after a short stop: only that one is sent again.
  items[7] = item('t7', 10, '2');
  await upload(s.at, items, kept, () => {});
  assert.deepEqual(s.requests[3].trips.map((t: any) => t.id), ['t7']);
  s.close();
});

test('splits large uploads and carries on after a failure', async () => {
  const s = await site();
  const items = [item('a', 300000), item('b', 300000), item('c', 600000), item('d')];
  s.setStatus(503);
  assert.equal((await upload(s.at, items, {}, () => {})).error, 'SERVER');
  s.setStatus(200);
  assert.equal((await upload(s.at, items, {}, () => {})).error, undefined);
  assert.deepEqual(s.requests.map((q) => q.trips.map((t: any) => t.id)), [['a'], ['b'], ['c'], ['d']]);
  s.close();
  assert.equal((await upload(s.at, items, {}, () => {})).error, 'OFFLINE');
});

test('checks the address and key of the site', async () => {
  const s = await site();
  assert.equal(await checkSite(s.at), undefined);
  assert.equal(await checkSite({ ...s.at, key: 'wrong' }), 'KEY');
  s.close();
  assert.equal(parseAddress(' my.site.dev/ '), 'https://my.site.dev');
  assert.equal(parseAddress('http://my.site.dev'), undefined, 'the key must not travel unencrypted');
  assert.equal(parseAddress('nonsense'), undefined);
});

async function clearing(change: { command?: Partial<ClearCommand>; prepare?: (sim: ElmSimulator) => void; reply?: (cmd: string) => string | undefined }) {
  const { sim, asked, elm } = await car();
  sim.engine = false;
  change.prepare?.(sim);
  const plain = sim.reply.bind(sim);
  sim.reply = (cmd) => change.reply?.(cmd) ?? plain(cmd);
  await elm.openCar();
  const command: ClearCommand = {
    id: '1', type: 'clear', vin: 'DEM00000000000001', codes: ['P0420', 'P0171'],
    deadline: Date.now() + 60000, ...change.command,
  };
  let kept = 0;
  const answer = await clearOnRequest(elm, command, async () => {
    assert.ok(!asked.includes('04'), 'cleared before the codes were kept');
    kept++;
  }, 0);
  return { answer, cleared: asked.includes('04'), kept };
}

test('clears on request when the car is on and not started', async () => {
  const { answer, kept } = await clearing({});
  assert.equal(answer.status, 'done');
  assert.equal(kept, 1);
  assert.deepEqual(answer.before!.stored, ['P0420', 'P0171']);
  assert.deepEqual(answer.after!.stored, []);
  assert.deepEqual(answer.freezeFrame, { code: 'P0420', values: { 0x0c: 2000, 0x05: 90 } });
});

test('refuses to clear on request whenever in doubt', async () => {
  const cases: [string, Parameters<typeof clearing>[0]][] = [
    ['running', { prepare: (s) => (s.engine = true) }],
    // A hybrid that is ready to drive: everything reads zero, but its battery is being charged.
    ['unconfirmed', { reply: (c) => (c === 'ATRV' ? '13.3V\r\r>' : undefined) }],
    // It has been started since the ignition was switched on.
    ['unconfirmed', { reply: (c) => (c === '011F' ? '7E804411F0010000000\r\r>' : undefined) }],
    ['unconfirmed', { reply: (c) => (c === '010C' ? 'NO DATA\r\r>' : undefined) }],
    ['new_codes', { command: { codes: ['P0420'] } }],
    ['wrong_car', { command: { vin: 'OTHER' } }],
    ['expired', { command: { deadline: Date.now() - 1 } }],
    ['expired', { command: { deadline: NaN } }],
  ];
  for (const [reason, change] of cases) {
    const { answer, cleared } = await clearing(change);
    assert.deepEqual([answer.status, answer.reason, cleared], ['refused', reason, false]);
  }
  const no = await clearing({ reply: (c) => (c === '04' ? '7E8037F042200000000\r\r>' : undefined) });
  assert.deepEqual([no.answer.status, no.answer.reason], ['failed', 'car_refused']);
});

test('notes when a code came on and went away', () => {
  let log: CodeLog = { events: [], checked: {} };
  const scan = (at: string, stored: string[], vin = 'V') => (log = noteCodes(log, { at, vin, stored, pending: [] }));
  scan('1', ['P0420']);
  assert.equal(log.events[0].notSeenAt, undefined, 'nobody knows how old the first ones are');
  scan('2', ['P0420']);
  scan('2b', ['P0001'], 'OTHER');
  scan('3', ['P0420', 'P0171']);
  assert.deepEqual(log.events[0], { vin: 'V', code: 'P0171', firstSeen: '3', notSeenAt: '2', updated: '3' });
  scan('4', []);
  scan('5', ['P0171']);
  assert.equal(log.events.filter((e) => e.code === 'P0171').length, 2);
  assert.equal(log.events.find((e) => e.code === 'P0420')!.goneAt, '4');
});

test('does what the site asks once, and answers later if it cannot now', async () => {
  let open: object[] = [{ id: 'a', type: 'clear', vin: 'V', codes: ['P0420'], expiresInSeconds: 300 }];
  let status = 200;
  const posts: string[] = [];
  const server = http.createServer((q, r) => {
    q.resume().on('end', () => {
      if (q.method === 'POST' && status === 200) posts.push(q.url!);
      r.writeHead(q.method === 'POST' ? status : 200).end(JSON.stringify({ commands: open }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const site = { address: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`, key: 'k' };
  let tries: Tries = {};
  let ran = 0;
  let woken = 0;
  let asleep = true;
  let full = false;
  const c = {
    site, tries: () => tries, wake: () => void woken++,
    save: async (t: Tries) => {
      if (full) throw new Error('disk full');
      tries = t;
    },
    run: () => asleep ? undefined : async (x: ClearCommand) => {
      assert.ok(tries[x.id], 'begun before it was written down');
      assert.ok(x.deadline > Date.now() + 200000 && x.deadline <= Date.now() + 300000);
      ran++;
      return { status: 'done' as const, at: 'now' };
    },
  };
  await doCommands(c);
  assert.deepEqual([ran, woken, tries], [0, 1, {}], 'a sleeping car leaves the request open');
  asleep = false;
  full = true;
  await assert.rejects(doCommands(c));
  assert.equal(ran, 0);
  full = false;
  status = 503;
  await doCommands(c);
  await doCommands(c);
  assert.deepEqual([ran, posts.length], [1, 0]);
  status = 200;
  await tellSite(c);
  await doCommands(c);
  assert.deepEqual([ran, posts], [1, ['/api/commands/a']]);
  // The app was closed in the middle of this one: nobody knows how it ended, so it is not repeated.
  open = [{ id: 'b', type: 'clear', vin: 'V', codes: [], expiresInSeconds: 300 }];
  tries = { b: {} };
  await doCommands(c);
  assert.deepEqual([ran, tries.b.answer!.reason, posts.length], [1, 'no_answer', 2]);
  server.close();
});

test('takes the VIN on the second try, and none rather than a wrong one', async () => {
  const { sim, elm } = await car();
  const plain = sim.reply.bind(sim);
  let garbled = 1;
  sim.reply = (cmd) => (cmd === '0902' && garbled-- > 0 ? 'NO DATA\r\r>' : plain(cmd));
  await elm.openCar();
  assert.equal(elm.vin, 'DEM00000000000001');
  // The adapter is moved to a car that has none.
  garbled = Infinity;
  await elm.openCar();
  assert.equal(elm.vin, undefined);
});
