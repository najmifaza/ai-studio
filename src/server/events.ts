import type { Response } from 'express';

export type ProjectEventType =
  | 'connected'
  | 'ping'
  | 'project:updated'
  | 'project:deleted'
  | 'member:updated'
  | 'column:updated'
  | 'label:updated'
  | 'task:created'
  | 'task:updated'
  | 'task:moved'
  | 'task:deleted'
  | 'comment:created'
  | 'attachment:created'
  | 'attachment:deleted'
  | 'activity:created';

interface SseClient {
  id: string;
  userId: string;
  res: Response;
}

class ProjectEventHub {
  private rooms = new Map<string, Set<SseClient>>();
  private clientCounter = 0;

  subscribe(projectId: string, userId: string, res: Response): () => void {
    const id = String(++this.clientCounter);
    const client: SseClient = { id, userId, res };

    let room = this.rooms.get(projectId);
    if (!room) {
      room = new Set();
      this.rooms.set(projectId, room);
    }
    room.add(client);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping\n\n`);
      } catch {
        clearInterval(heartbeat);
        this.unsubscribe(projectId, client);
      }
    }, 20_000);

    this.sendToClient(client, 'connected', {
      projectId,
      connectedAt: new Date().toISOString(),
    });

    return () => {
      clearInterval(heartbeat);
      this.unsubscribe(projectId, client);
    };
  }

  private unsubscribe(projectId: string, client: SseClient) {
    const room = this.rooms.get(projectId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(projectId);
    }
  }

  private sendToClient(client: SseClient, event: ProjectEventType, payload: unknown) {
    client.res.write(`event: ${event}\n`);
    client.res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }

  broadcast(projectId: string, event: ProjectEventType, payload: Record<string, unknown>) {
    const room = this.rooms.get(projectId);
    if (!room || room.size === 0) return;
    const envelope = {
      ...payload,
      emittedAt: new Date().toISOString(),
    };
    for (const client of room) {
      try {
        this.sendToClient(client, event, envelope);
      } catch {
        room.delete(client);
      }
    }
  }
}

export const eventHub = new ProjectEventHub();
