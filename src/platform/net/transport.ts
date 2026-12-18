/**
 * Transport = "a way to exchange messages with the other peers in a room".
 *
 * Everything above this (RoomSession, games) only talks to this interface, so
 * the WebRTC/Trystero implementation can be replaced by a dedicated server
 * (e.g. Colyseus or a WebSocket relay) without touching game code: write a new
 * class implementing `Transport` and return it from `createTransport()`.
 */

/** Fixed set of logical channels (Trystero needs them declared up front). */
export const CHANNELS = ['sys', 'game', 'bin'] as const;
export type Channel = (typeof CHANNELS)[number];

/** JSON-able value or raw bytes. */
export type Payload = Uint8Array | unknown;

export interface TransportError {
  code: 'peer-connect-failed' | 'relay-failed' | 'other';
  message: string;
  peerId?: string;
  turnConfigured?: boolean;
}

export interface Transport {
  /** Our own peer id (unique per connection). */
  readonly selfId: string;
  /** Human readable name of the transport for the stats overlay. */
  readonly kind: string;
  join(roomCode: string): Promise<void>;
  leave(): Promise<void>;
  /** target undefined = broadcast to all other peers. */
  send(channel: Channel, data: Payload, target?: string | string[]): void;
  onMessage(channel: Channel, handler: (data: any, fromId: string) => void): void;
  onPeerJoin(handler: (peerId: string) => void): void;
  onPeerLeave(handler: (peerId: string) => void): void;
  onError(handler: (err: TransportError) => void): void;
  peers(): string[];
  /** Round trip time in ms, or -1 if unknown. */
  ping(peerId: string): Promise<number>;
  /** Bytes sent/received since creation (for the stats overlay). */
  stats(): { sent: number; received: number };
}

/** Simple listener list helper used by all transports. */
export class Emitter<T extends unknown[]> {
  private fns: ((...args: T) => void)[] = [];
  on(fn: (...args: T) => void) {
    this.fns.push(fn);
  }
  emit(...args: T) {
    for (const fn of this.fns.slice()) {
      try {
        fn(...args);
      } catch (e) {
        console.error(e);
      }
    }
  }
  clear() {
    this.fns.length = 0;
  }
}

export function payloadSize(data: Payload): number {
  if (data instanceof Uint8Array) return data.byteLength;
  try {
    return JSON.stringify(data)?.length ?? 0;
  } catch {
    return 0;
  }
}
