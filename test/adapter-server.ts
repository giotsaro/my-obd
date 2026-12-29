// A simulated Wi-Fi adapter for trying the app without a car: npx tsx test/adapter-server.ts [port]
import net from 'node:net';
import { ElmSimulator } from '../src/obd/simulator';

const port = Number(process.argv[2] ?? 35000);
net
  .createServer((sock) => {
    const sim = new ElmSimulator('KNDCB3LC8K5000000');
    sock.on('error', () => {});
    sock.on('data', (d) => sock.write(sim.reply(d.toString().trim())));
  })
  .listen(port, () => console.log(`Simulated adapter on port ${port}`));
