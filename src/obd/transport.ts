/** Byte pipe to an adapter. Wi-Fi is the only real one today; a Bluetooth LE one can implement the same interface. */
export interface Transport {
  open(): Promise<void>;
  write(text: string): void;
  close(): void;
  onData: (text: string) => void;
  /** Called once if the link drops without close() having been called. */
  onClose: (reason?: string) => void;
}
