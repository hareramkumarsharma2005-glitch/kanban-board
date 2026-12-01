import crypto from "node:crypto";
import type { Request, Response } from "express";
import type { BoardEventPayload } from "./types.js";

type SseClient = {
  id: string;
  res: Response;
};

export class SseHub {
  private clients = new Map<string, SseClient>();
  private seq = 0;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  constructor(heartbeatMs = 20_000) {
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        client.res.write(`: ping ${Date.now()}\n\n`);
      }
    }, heartbeatMs);
    this.heartbeatTimer.unref();
  }

  private broadcastPresence(): void {
    const frame = `event: presence\ndata: ${JSON.stringify({
      clientCount: this.clients.size,
    })}\n\n`;
    for (const client of this.clients.values()) {
      client.res.write(frame);
    }
  }

  connect(req: Request, res: Response): void {
    const id =
      typeof req.query.clientId === "string" && req.query.clientId.trim()
        ? req.query.clientId.trim()
        : crypto.randomUUID();

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    this.clients.set(id, { id, res });

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        clientId: id,
        seq: this.seq,
        clientCount: this.clients.size,
        timestamp: new Date().toISOString(),
      })}\n\n`
    );

    this.broadcastPresence();

    req.on("close", () => {
      this.clients.delete(id);
      this.broadcastPresence();
    });
  }

  nextSeq(): number {
    this.seq += 1;
    return this.seq;
  }

  broadcast(payload: BoardEventPayload): void {
    const serialized = JSON.stringify(payload);
    const frame = `id: ${payload.seq}\nevent: ${payload.type}\ndata: ${serialized}\n\n`;
    for (const client of this.clients.values()) {
      client.res.write(frame);
    }
  }

  get clientCount(): number {
    return this.clients.size;
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients.values()) {
      client.res.end();
    }
    this.clients.clear();
  }
}
