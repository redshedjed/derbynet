declare module '@novnc/novnc' {
  /** The parts of it used here. channel: anything like a WebSocket. */
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, channel: object, options?: { shared?: boolean });
    viewOnly: boolean;
    scaleViewport: boolean;
    showDotCursor: boolean;
    background: string;
    focus(): void;
    disconnect(): void;
  }
}
