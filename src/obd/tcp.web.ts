import type { Transport } from './transport';

/** Browsers cannot open raw TCP sockets, so the web preview only has demo mode. */
export function createTcpTransport(_host: string, _port: number): Transport {
  return {
    onData: () => {},
    onClose: () => {},
    open: () => Promise.reject(new Error('TCP is not available in a browser')),
    write: () => {},
    close: () => {},
  };
}
