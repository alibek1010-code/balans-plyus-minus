import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, "arizalar.db");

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

const ALLOWED_HOLATLAR = new Set(["yangi", "jarayonda", "mijoz", "rad"]);

const insertArizaStmt = db.prepare(`
  INSERT INTO arizalar (ism, telefon, xizmat, izoh)
  VALUES (?, ?, ?, ?)
`);

const countByHolatStmt = db.prepare(`
  SELECT holat, COUNT(*) AS soni
  FROM arizalar
  GROUP BY holat
`);

const updateHolatStmt = db.prepare(`
  UPDATE arizalar
  SET holat = ?
  WHERE id = ?
`);

const deleteArizaStmt = db.prepare(`
  DELETE FROM arizalar
  WHERE id = ?
`);

/**
 * Yangi arizani SQLite bazasiga saqlaydi va uning ID raqamini qaytaradi.
 * @param {{ ism: string, telefon: string, xizmat: string, izoh?: string }} ariza
 * @returns {number}
 */
export function saveAriza({ ism, telefon, xizmat, izoh = "" }) {
  const result = insertArizaStmt.run(ism, telefon, xizmat, izoh);
  return Number(result.lastInsertRowid);
}

/**
 * Arizalar ro'yxatini qidiruv va holat bo'yicha filtrlab qaytaradi (yangilari tepada).
 * @param {{ q?: string, holat?: string }} [filters]
 * @returns {Array<object>}
 */
export function listArizalar({ q = "", holat = "" } = {}) {
  const conditions = [];
  const params = [];

  const cleanHolat = typeof holat === "string" ? holat.trim() : "";
  if (cleanHolat && ALLOWED_HOLATLAR.has(cleanHolat)) {
    conditions.push("holat = ?");
    params.push(cleanHolat);
  }

  const cleanQ = typeof q === "string" ? q.trim() : "";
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
 * @returns {{ jami: number, yangi: number, jarayonda: number, mijoz: number, rad: number }}
 */
export function getArizaCounts() {
  const counts = { jami: 0, yangi: 0, jarayonda: 0, mijoz: 0, rad: 0 };
  const rows = countByHolatStmt.all();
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
 * @returns {boolean}
 */
export function updateArizaHolat(id, holat) {
  if (!Number.isInteger(id) || id <= 0 || !ALLOWED_HOLATLAR.has(holat)) {
    return false;
  }
  const result = updateHolatStmt.run(holat, id);
  return result.changes > 0;
}

/**
 * Arizani ID bo'yicha o'chiradi.
 * @param {number} id
 * @returns {boolean}
 */
export function deleteAriza(id) {
  if (!Number.isInteger(id) || id <= 0) {
    return false;
  }
  const result = deleteArizaStmt.run(id);
  return result.changes > 0;
}

export { ALLOWED_HOLATLAR };
export default db;
