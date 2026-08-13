import Database from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const dbPath = process.env.DATABASE_URL || "./data/app.db";
mkdirSync(dirname(dbPath), { recursive: true });
const db = new Database(dbPath);
db.exec(`
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    miles REAL NOT NULL,
    activity TEXT NOT NULL DEFAULT 'Run',
    duration INTEGER,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

const publicDir = `${import.meta.dir}/public`;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const app = {
  port: process.env.PORT || 3000,
  async fetch(req: Request) {
    const { pathname } = new URL(req.url);
    const method = req.method;

    // --- API ---
    if (pathname === "/api/entries" && method === "GET") {
      const rows = db
        .query("SELECT * FROM entries ORDER BY date DESC, id DESC")
        .all();
      return json(rows);
    }

    if (pathname === "/api/stats" && method === "GET") {
      const total = db
        .query("SELECT COALESCE(SUM(miles),0) AS m, COUNT(*) AS c FROM entries")
        .get() as { m: number; c: number };
      // Miles in the last 7 days (inclusive of today)
      const week = db
        .query(
          "SELECT COALESCE(SUM(miles),0) AS m FROM entries WHERE date >= date('now','-6 days')"
        )
        .get() as { m: number };
      const longest = db
        .query("SELECT COALESCE(MAX(miles),0) AS m FROM entries")
        .get() as { m: number };
      return json({
        totalMiles: total.m,
        totalRuns: total.c,
        weekMiles: week.m,
        longest: longest.m,
        avg: total.c ? total.m / total.c : 0,
      });
    }

    if (pathname === "/api/entries" && method === "POST") {
      let body: any;
      try {
        body = await req.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }
      const miles = Number(body.miles);
      if (!Number.isFinite(miles) || miles <= 0) {
        return json({ error: "Miles must be a positive number" }, 400);
      }
      const date =
        typeof body.date === "string" && body.date
          ? body.date
          : new Date().toISOString().slice(0, 10);
      const activity = ["Run", "Walk", "Hike", "Bike"].includes(body.activity)
        ? body.activity
        : "Run";
      const duration =
        body.duration != null && Number.isFinite(Number(body.duration))
          ? Math.round(Number(body.duration))
          : null;
      const notes =
        typeof body.notes === "string" ? body.notes.slice(0, 500) : null;

      const info = db.run(
        "INSERT INTO entries (date, miles, activity, duration, notes) VALUES (?, ?, ?, ?, ?)",
        [date, miles, activity, duration, notes]
      );
      const row = db
        .query("SELECT * FROM entries WHERE id = ?")
        .get(info.lastInsertRowid);
      return json(row, 201);
    }

    const del = pathname.match(/^\/api\/entries\/(\d+)$/);
    if (del && method === "DELETE") {
      db.run("DELETE FROM entries WHERE id = ?", [Number(del[1])]);
      return json({ ok: true });
    }

    // --- Static ---
    const filePath = `${publicDir}${pathname === "/" ? "/index.html" : pathname}`;
    const file = Bun.file(filePath);
    if (await file.exists()) return new Response(file);

    return new Response("Not found", { status: 404 });
  },
};

export default app;
