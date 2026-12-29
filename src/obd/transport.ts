/** Text pipe to an adapter, over Wi-Fi (tcp.ts) or Bluetooth LE (gatt.ts). */
export interface Transport {
  open(): Promise<void>;
  write(text: string): void;
  close(): void;
  onData: (text: string) => void;
  /** Called once if the link drops without close() having been called. */
  onClose: (reason?: string) => void;
}
