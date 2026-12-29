import TcpSocket from 'react-native-tcp-socket';
import type { Transport } from './transport';

const CONNECT_TIMEOUT_MS = 8000;

export function createTcpTransport(host: string, port: number): Transport {
  let socket: ReturnType<typeof TcpSocket.createConnection> | undefined;
  let closed = false;
  const t: Transport = {
    onData: () => {},
    onClose: () => {},
    open: () =>
      new Promise<void>((resolve, reject) => {
        let opened = false;
        const fail = (reason: string) => {
          clearTimeout(timer);
          if (closed) return;
          closed = true;
          socket?.destroy();
          if (opened) t.onClose(reason);
          else reject(new Error(reason));
        };
        const timer = setTimeout(() => fail('connect timeout'), CONNECT_TIMEOUT_MS);
        // `interface` only acts on Android. iOS already routes the adapter's
        // subnet over Wi-Fi, whichever network carries internet traffic.
        socket = TcpSocket.createConnection({ host, port, interface: 'wifi' }, () => {
          clearTimeout(timer);
          if (closed) return;
          opened = true;
          resolve();
        });
        socket.setNoDelay(true);
        socket.on('data', (d) => t.onData(typeof d === 'string' ? d : d.toString('latin1')));
        socket.on('error', (e: unknown) => fail(e instanceof Error ? e.message : String(e)));
        socket.on('close', () => fail('connection closed'));
      }),
    write: (text) => {
      socket?.write(text, 'latin1');
    },
    close: () => {
      closed = true;
      socket?.destroy();
    },
  };
  return t;
}
