// A simulated Wi-Fi adapter for trying the app without a car: npx tsx test/adapter-server.ts [port] [off]
// With "off" the ignition is on and the engine is not running.
import net from 'node:net';
import { ElmSimulator } from '../src/obd/simulator';

const port = Number(process.argv[2] ?? 35000);
net
  .createServer((sock) => {
    const sim = new ElmSimulator('KNDCB3LC8K5000000');
    sim.engine = process.argv[3] !== 'off';
    sock.on('error', () => {});
    sock.on('data', (d) => sock.write(sim.reply(d.toString().trim())));
  })
  .listen(port, () => console.log(`Simulated adapter on port ${port}`));
