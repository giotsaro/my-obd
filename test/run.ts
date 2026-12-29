import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { explainDtc } from '../src/obd/dtc';
import { Elm327 } from '../src/obd/elm327';
import { chooseFuelSource, fuelUse, litresPerHourFromAir } from '../src/obd/fuel';
import { createBleTransport, looksLikeAdapter, NotElmError } from '../src/obd/gatt';
import { CLONE_GATT, createSimulatedLink, RN4020_GATT } from '../src/obd/gatt-simulator';
import { decodeDtc, parseDtcs, parseMessages, parseProtocol, parseVin, throwIfError } from '../src/obd/protocol';
import { ElmSimulator } from '../src/obd/simulator';
import type { Transport } from '../src/obd/transport';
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
  assert.equal(elm.vin, 'DEMO0000000000001');
  assert.ok(elm.pids.some((p) => p.pid === 0x0c) && elm.pids.some((p) => p.pid === 0x5b));
  // Concurrent callers must be serialised on the one link.
  const values = await Promise.all(elm.pids.map((p) => elm.read(p)));
  assert.ok(values.every((v) => v !== undefined));
  assert.equal(await elm.voltage(), 14.1);
  assert.equal((await elm.readFuel(60))?.per, '100km');
  assert.equal((await elm.readFuel(0))?.per, 'hour');
  assert.deepEqual(await elm.scan(), { stored: ['P0420', 'P0171'], pending: ['P0302'], permanent: [], checkEngine: true });
  await elm.clearDtcs();
  assert.deepEqual((await elm.scan()).stored, []);
  elm.close();
  s.close();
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
  assert.deepEqual(fuelUse(6, 60, 'rate'), { litres: 10, per: '100km', estimated: false });
  assert.deepEqual(fuelUse(0.8, 0, 'maf'), { litres: 0.8, per: 'hour', estimated: true });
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
  assert.match(e.report, /Name: SAVY\nManufacturer: SAVY\n/);
  assert.match(e.report, /000301 \[Write, WriteWithoutResponse, Notify, Indicate\]/);
  assert.match(e.report, /got 01 4F 4B 01 4F 4B  "\.OK\.OK"/);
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
