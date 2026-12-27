import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { CommandResult, PublicEvent } from "@ninja-night/protocol";
import type { RoomState } from "./rooms";

interface Receipt { playerId: string; commandId: string; result: CommandResult }

export class RoomStore {
  private readonly db: DatabaseSync;

  constructor(filename: string) {
    if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_events (
        code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
        match_id TEXT NOT NULL, event_id INTEGER NOT NULL, payload TEXT NOT NULL,
        PRIMARY KEY (code, match_id, event_id)
      );
      CREATE TABLE IF NOT EXISTS command_receipts (
        code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
        player_id TEXT NOT NULL, command_id TEXT NOT NULL, payload TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY (code, player_id, command_id)
      );
    `);
  }

  load(): RoomState[] {
    return this.db.prepare("SELECT state FROM rooms").all().map((row) => JSON.parse(String(row.state)) as RoomState);
  }

  receipt(code: string, playerId: string, commandId: string): CommandResult | null {
    const row = this.db.prepare("SELECT payload FROM command_receipts WHERE code = ? AND player_id = ? AND command_id = ?").get(code, playerId, commandId);
    return row ? JSON.parse(String(row.payload)) as CommandResult : null;
  }

  save(room: RoomState, events: PublicEvent[] = [], receipt?: Receipt): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("INSERT INTO rooms (code, state, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at")
        .run(room.code, JSON.stringify(room), room.updatedAt);
      if (room.match && events.length) {
        const insert = this.db.prepare("INSERT OR IGNORE INTO room_events (code, match_id, event_id, payload) VALUES (?, ?, ?, ?)");
        for (const event of events) insert.run(room.code, room.match.id, event.id, JSON.stringify(event));
      }
      if (receipt) {
        this.db.prepare("INSERT INTO command_receipts (code, player_id, command_id, payload, created_at) VALUES (?, ?, ?, ?, ?)")
          .run(room.code, receipt.playerId, receipt.commandId, JSON.stringify(receipt.result), room.updatedAt);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  remove(code: string): void { this.db.prepare("DELETE FROM rooms WHERE code = ?").run(code); }
  close(): void { this.db.close(); }
}
