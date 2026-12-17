import path from "node:path";
import { fileURLToPath } from "node:url";
import { BlobPreconditionFailedError, get, put } from "@vercel/blob";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, "arizalar.db");
const BLOB_PATH = "arizalar.json";
const MAX_BLOB_RETRIES = 10;

export const ALLOWED_HOLATLAR = new Set(["yangi", "jarayonda", "mijoz", "rad"]);

function isBlobMode() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

function formatUtcTimestamp(date = new Date()) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function computeCounts(items) {
  const counts = { jami: 0, yangi: 0, jarayonda: 0, mijoz: 0, rad: 0 };
  for (const item of items) {
    counts.jami += 1;
    if (ALLOWED_HOLATLAR.has(item.holat)) {
      counts[item.holat] += 1;
    }
  }
  return counts;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readBlobStore() {
  const res = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!res) {
    return {
      data: { nextId: 1, items: [] },
      etag: null
    };
  }

  const parsed = await new Response(res.stream).json();
  const items = Array.isArray(parsed?.items) ? parsed.items : [];
  const nextId =
    Number.isInteger(parsed?.nextId) && parsed.nextId > 0
      ? parsed.nextId
      : items.reduce((max, it) => Math.max(max, Number(it.id) || 0), 0) + 1;

  return {
    data: { nextId, items },
    etag: res.blob?.etag || null
  };
}

async function mutateBlobStore(mutator) {
  for (let attempt = 1; attempt <= MAX_BLOB_RETRIES; attempt += 1) {
    const { data, etag } = await readBlobStore();
    const { changed, result } = mutator(data);

    if (!changed) {
      return result;
    }

    const putOptions = etag
      ? {
          access: "private",
          contentType: "application/json",
          addRandomSuffix: false,
          ifMatch: etag
        }
      : {
          access: "private",
          contentType: "application/json",
          addRandomSuffix: false,
          allowOverwrite: false
        };

    try {
      await put(BLOB_PATH, JSON.stringify(data), putOptions);
      return result;
    } catch (err) {
      const isConflict =
        err instanceof BlobPreconditionFailedError ||
        err?.name === "BlobPreconditionFailedError";

      if (!isConflict || attempt === MAX_BLOB_RETRIES) {
        throw err;
      }

      const delayMs = 50 + Math.floor(Math.random() * 120);
      await sleep(delayMs);
    }
  }
}

let sqlitePromise = null;

async function getSqlite() {
  if (!sqlitePromise) {
    sqlitePromise = (async () => {
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(DB_PATH);

      db.exec(`
        CREATE TABLE IF NOT EXISTS arizalar (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ism TEXT NOT NULL,
          telefon TEXT NOT NULL,
          xizmat TEXT NOT NULL,
          izoh TEXT NOT NULL DEFAULT '',
          holat TEXT NOT NULL DEFAULT 'yangi',
          yaratilgan TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `);

      return {
        db,
        insertStmt: db.prepare(`
          INSERT INTO arizalar (ism, telefon, xizmat, izoh)
          VALUES (?, ?, ?, ?)
        `),
        countStmt: db.prepare(`
          SELECT holat, COUNT(*) AS soni
          FROM arizalar
          GROUP BY holat
        `),
        updateHolatStmt: db.prepare(`
          UPDATE arizalar
          SET holat = ?
          WHERE id = ?
        `),
        deleteStmt: db.prepare(`
          DELETE FROM arizalar
          WHERE id = ?
        `)
      };
    })();
  }
  return sqlitePromise;
}

/**
 * Yangi arizani saqlaydi va uning ID raqamini qaytaradi.
 * @param {{ ism: string, telefon: string, xizmat: string, izoh?: string }} ariza
 * @returns {Promise<number>}
 */
export async function saveAriza({ ism, telefon, xizmat, izoh = "" }) {
  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const id = data.nextId;
      data.nextId += 1;
      data.items.push({
        id,
        ism,
        telefon,
        xizmat,
        izoh,
        holat: "yangi",
        yaratilgan: formatUtcTimestamp()
      });
      return { changed: true, result: id };
    });
  }

  const { insertStmt } = await getSqlite();
  const result = insertStmt.run(ism, telefon, xizmat, izoh);
  return Number(result.lastInsertRowid);
}

/**
 * Arizalar ro'yxatini qidiruv va holat bo'yicha filtrlab qaytaradi (yangilari tepada).
 * @param {{ q?: string, holat?: string }} [filters]
 * @returns {Promise<Array<object>>}
 */
export async function listArizalar({ q = "", holat = "" } = {}) {
  const cleanHolat = typeof holat === "string" ? holat.trim() : "";
  const cleanQ = typeof q === "string" ? q.trim() : "";

  if (isBlobMode()) {
    const { data } = await readBlobStore();
    const needle = cleanQ.toLowerCase();

    return data.items
      .filter((item) => {
        if (cleanHolat && ALLOWED_HOLATLAR.has(cleanHolat) && item.holat !== cleanHolat) {
          return false;
        }
        if (needle) {
          const hay = [item.ism, item.telefon, item.xizmat, item.izoh]
            .map((v) => String(v || "").toLowerCase())
            .join(" ");
          if (!hay.includes(needle)) return false;
        }
        return true;
      })
      .sort((a, b) => Number(b.id) - Number(a.id));
  }

  const { db } = await getSqlite();
  const conditions = [];
  const params = [];

  if (cleanHolat && ALLOWED_HOLATLAR.has(cleanHolat)) {
    conditions.push("holat = ?");
    params.push(cleanHolat);
  }

  if (cleanQ) {
    const pattern = `%${cleanQ}%`;
    conditions.push("(ism LIKE ? OR telefon LIKE ? OR xizmat LIKE ? OR izoh LIKE ?)");
    params.push(pattern, pattern, pattern, pattern);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const stmt = db.prepare(`
    SELECT id, ism, telefon, xizmat, izoh, holat, yaratilgan
    FROM arizalar
    ${whereClause}
    ORDER BY id DESC
  `);

  return stmt.all(...params);
}

/**
 * Holatlar bo'yicha arizalar sonini qaytaradi.
 * @returns {Promise<{ jami: number, yangi: number, jarayonda: number, mijoz: number, rad: number }>}
 */
export async function getArizaCounts() {
  if (isBlobMode()) {
    const { data } = await readBlobStore();
    return computeCounts(data.items);
  }

  const { countStmt } = await getSqlite();
  const counts = { jami: 0, yangi: 0, jarayonda: 0, mijoz: 0, rad: 0 };
  const rows = countStmt.all();
  for (const row of rows) {
    const n = Number(row.soni) || 0;
    counts.jami += n;
    if (ALLOWED_HOLATLAR.has(row.holat)) {
      counts[row.holat] = n;
    }
  }
  return counts;
}

/**
 * Ariza holatini yangilaydi.
 * @param {number} id
 * @param {string} holat
 * @returns {Promise<boolean>}
 */
export async function updateArizaHolat(id, holat) {
  if (!Number.isInteger(id) || id <= 0 || !ALLOWED_HOLATLAR.has(holat)) {
    return false;
  }

  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const target = data.items.find((item) => Number(item.id) === id);
      if (!target) {
        return { changed: false, result: false };
      }
      if (target.holat === holat) {
        return { changed: false, result: true };
      }
      target.holat = holat;
      return { changed: true, result: true };
    });
  }

  const { updateHolatStmt } = await getSqlite();
  const result = updateHolatStmt.run(holat, id);
  return result.changes > 0;
}

/**
 * Arizani ID bo'yicha o'chiradi.
 * @param {number} id
 * @returns {Promise<boolean>}
 */
export async function deleteAriza(id) {
  if (!Number.isInteger(id) || id <= 0) {
    return false;
  }

  if (isBlobMode()) {
    return mutateBlobStore((data) => {
      const idx = data.items.findIndex((item) => Number(item.id) === id);
      if (idx === -1) {
        return { changed: false, result: false };
      }
      data.items.splice(idx, 1);
      return { changed: true, result: true };
    });
  }

  const { deleteStmt } = await getSqlite();
  const result = deleteStmt.run(id);
  return result.changes > 0;
}
