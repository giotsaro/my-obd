// A simulated Wi-Fi adapter for trying the app without a car: npx tsx test/adapter-server.ts [port] [off]
// With "off" the ignition is on and the engine is not running.
import net from 'node:net';
import { ElmSimulator } from '../src/obd/simulator';

const port = Number(process.argv[2] ?? 35000);
// Shows whether the app goes on asking while it is in the background.
let asked = 0;
setInterval(() => {
  if (asked) console.log(`port ${port}: ${asked} questions in 10 s`);
  asked = 0;
}, 10000);
net
  .createServer((sock) => {
    const sim = new ElmSimulator('KNDCB3LC8K5000000');
    sim.engine = process.argv[3] !== 'off';
    sock.on('error', () => {});
    sock.on('data', (d) => {
      asked++;
      sock.write(sim.reply(d.toString().trim()));
    });
  })
  .listen(port, () => console.log(`Simulated adapter on port ${port}`));
