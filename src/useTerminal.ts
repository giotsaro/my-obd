import { useCallback, useEffect, useRef, useState } from 'react';
import { readOnly, visible } from './obd/terminal';
import type { Transport } from './obd/transport';

/** The adapter needs a moment after the app's own link has ended. */
const HANDOVER_MS = 1000;
const MAX_LINES = 400;
/** Opened from the site, it must not keep the adapter from the app for ever. */
const FORGOTTEN_MS = 5 * 60000;
/** Bluetooth brings 20 bytes at a time; the site gets them together. */
const GATHER_MS = 150;

type Session = { transport?: Transport; giveBack: () => void; timer?: ReturnType<typeof setTimeout> };
export type TerminalState = 'closed' | 'opening' | 'open';
/** `n` counts from 1 since the terminal was opened. */
export type TerminalOut = { n: number; text: string; refused?: true };

type Options = {
  /** Ends the app's own link and hands over the adapter; `giveBack` when done. */
  lend: () => { transport?: Transport; giveBack: () => void };
  explain: (e: unknown) => string;
  onOut: (out: TerminalOut) => void;
};

/** One terminal, used on its page in the app and from the site at the same time. Only questions are sent, see obd/terminal.ts. */
export function useTerminal(options: Options) {
  const now = useRef(options);
  now.current = options;
  const [state, setStateOnly] = useState<TerminalState>('closed');
  const [log, setLog] = useState('');
  const session = useRef<Session>(undefined);
  const stateNow = useRef<TerminalState>('closed');
  const onPage = useRef(false);
  const forgotten = useRef<ReturnType<typeof setTimeout>>(undefined);
  const out = useRef<{ n: number; text: string; timer?: ReturnType<typeof setTimeout> }>({ n: 0, text: '' });

  const setState = (next: TerminalState) => {
    stateNow.current = next;
    setStateOnly(next);
  };

  const flush = useCallback((refused?: true) => {
    clearTimeout(out.current.timer);
    out.current.timer = undefined;
    const { text } = out.current;
    if (!text) return;
    out.current.text = '';
    now.current.onOut({ n: ++out.current.n, text, ...(refused && { refused }) });
  }, []);

  const print = useCallback(
    (text: string) => {
      setLog((old) => (old + text).split('\n').slice(-MAX_LINES).join('\n'));
      out.current.text += text;
      out.current.timer ??= setTimeout(flush, GATHER_MS);
    },
    [flush],
  );

  const end = useCallback(() => {
    const s = session.current;
    clearTimeout(forgotten.current);
    if (!s) return;
    session.current = undefined;
    clearTimeout(s.timer);
    s.transport?.close();
    flush();
    setState('closed');
    s.giveBack();
  }, [flush]);

  const open = useCallback(() => {
    if (session.current) return;
    flush();
    setLog('');
    out.current.n = 0;
    const s: Session = now.current.lend();
    session.current = s;
    setState('opening');
    const active = () => session.current === s;
    s.timer = setTimeout(async () => {
      const t = s.transport;
      if (!t) {
        print('[ჯერ აპში, „დაკავშირების“ გვერდზე, აირჩიეთ Bluetooth ადაპტერი]\n');
        return end();
      }
      t.onData = (x) => active() && print(visible(x));
      t.onClose = () => {
        if (!active()) return;
        print('\n[კავშირი გაწყდა]\n');
        end();
      };
      try {
        await t.open();
        if (!active()) return;
        print('[დაკავშირებულია]\n');
        setState('open');
      } catch (e) {
        if (!active()) return;
        print(`[${now.current.explain(e)}]\n`);
        end();
      }
    }, HANDOVER_MS);
  }, [end, flush, print]);

  /** False if the command might change something: then it was not sent. */
  const send = useCallback(
    (typed: string, lineFeed = false): boolean => {
      const cmd = readOnly(typed);
      if (!cmd) return false;
      if (stateNow.current !== 'open') return true;
      print(`\n→ ${cmd}\n`);
      session.current?.transport?.write(cmd + (lineFeed ? '\r\n' : '\r'));
      return true;
    },
    [print],
  );

  /** The page in the app is open: it decides when the terminal ends. */
  const show = useCallback(() => {
    onPage.current = true;
    clearTimeout(forgotten.current);
    open();
    return () => {
      onPage.current = false;
      end();
    };
  }, [open, end]);

  /** A message from the site. Nothing in it is trusted. */
  const fromSite = useCallback(
    (m: { do?: unknown; cmd?: unknown; lineFeed?: unknown } | undefined) => {
      if (m?.do === 'close') return onPage.current ? undefined : end();
      if (m?.do !== 'open' && m?.do !== 'send') return;
      if (m.do === 'open') open();
      else if (typeof m.cmd !== 'string' || !send(m.cmd, m.lineFeed === true)) {
        flush();
        // Shown on the site only.
        out.current.text = '\n[ეს ბრძანება არ გაიგზავნა: ტერმინალი მხოლოდ წამკითხველ ბრძანებებს აგზავნის]\n';
        flush(true);
      }
      clearTimeout(forgotten.current);
      if (!onPage.current && session.current) forgotten.current = setTimeout(end, FORGOTTEN_MS);
    },
    [open, send, end, flush],
  );

  useEffect(() => end, [end]);

  return { state, log, open, send, show, end, fromSite };
}
