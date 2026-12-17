import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import arizaHandler from "./api/ariza.js";
import {
  ALLOWED_HOLATLAR,
  deleteAriza,
  getArizaCounts,
  listArizalar,
  updateArizaHolat
} from "./db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnv(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT) || 3000;
const INDEX_PATH = path.join(__dirname, "index.html");
const ADMIN_PATH = path.join(__dirname, "admin.html");
const MAX_ADMIN_BODY_BYTES = 16 * 1024;

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkAdminAuth(req, res, isApi = false) {
  const expectedPass = process.env.ADMIN_PAROL;
  if (!expectedPass) {
    if (isApi) {
      sendJson(res, 500, { ok: false, error: "Serverda ADMIN_PAROL sozlanmagan." });
    } else {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Serverda ADMIN_PAROL sozlanmagan.");
    }
    return false;
  }

  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Basic ")) {
    const encoded = authHeader.slice(6).trim();
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const colonIdx = decoded.indexOf(":");
    if (colonIdx !== -1) {
      const user = decoded.slice(0, colonIdx);
      const pass = decoded.slice(colonIdx + 1);
      if (safeEqual(user, "admin") && safeEqual(pass, expectedPass)) {
        return true;
      }
    }
  }

  res.statusCode = 401;
  res.setHeader("WWW-Authenticate", 'Basic realm="Balans Plus Admin", charset="UTF-8"');
  if (isApi) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "Kirish taqiqlangan. Login yoki parol noto‘g‘ri." }));
  } else {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Kirish uchun login va parol talab qilinadi.");
  }
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_ADMIN_BODY_BYTES) {
        reject(new Error("BODY_TOO_LARGE"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("INVALID_JSON"));
      }
    });

    req.on("error", reject);
  });
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  return `"${str.replace(/"/g, '""')}"`;
}

async function handleAdminApi(req, res, reqUrl) {
  const pathname = reqUrl.pathname;

  if (req.method === "GET" && pathname === "/api/admin/arizalar") {
    const q = reqUrl.searchParams.get("q") || "";
    const holat = reqUrl.searchParams.get("holat") || "";
    const arizalar = listArizalar({ q, holat });
    const counts = getArizaCounts();
    return sendJson(res, 200, { ok: true, arizalar, counts });
  }

  if (req.method === "GET" && pathname === "/api/admin/csv") {
    const q = reqUrl.searchParams.get("q") || "";
    const holat = reqUrl.searchParams.get("holat") || "";
    const rows = listArizalar({ q, holat });
    const header = ["ID", "Ism", "Telefon", "Xizmat", "Izoh", "Holat", "Yaratilgan"];
    const lines = [
      header.map(escapeCsvCell).join(","),
      ...rows.map((row) =>
        [row.id, row.ism, row.telefon, row.xizmat, row.izoh, row.holat, row.yaratilgan]
          .map(escapeCsvCell)
          .join(",")
      )
    ];
    const csvContent = "\uFEFF" + lines.join("\r\n");
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="arizalar.csv"');
    res.end(csvContent);
    return;
  }

  const itemMatch = pathname.match(/^\/api\/admin\/arizalar\/(\d+)$/);
  if (itemMatch) {
    const id = Number(itemMatch[1]);

    if (req.method === "PATCH") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { ok: false, error: "Noto‘g‘ri JSON ma’lumot." });
      }

      const holat = typeof body.holat === "string" ? body.holat.trim() : "";
      if (!ALLOWED_HOLATLAR.has(holat)) {
        return sendJson(res, 400, { ok: false, error: "Noto‘g‘ri holat qiymati." });
      }

      const updated = updateArizaHolat(id, holat);
      if (!updated) {
        return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
      }

      return sendJson(res, 200, { ok: true, counts: getArizaCounts() });
    }

    if (req.method === "DELETE") {
      const deleted = deleteAriza(id);
      if (!deleted) {
        return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
      }

      return sendJson(res, 200, { ok: true, counts: getArizaCounts() });
    }
  }

  return sendJson(res, 404, { ok: false, error: "API yo‘li topilmadi." });
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (reqUrl.pathname === "/api/ariza") {
    return arizaHandler(req, res);
  }

  if (reqUrl.pathname.startsWith("/api/admin")) {
    if (!checkAdminAuth(req, res, true)) return;
    return handleAdminApi(req, res, reqUrl);
  }

  if (req.method === "GET" && (reqUrl.pathname === "/admin" || reqUrl.pathname === "/admin.html")) {
    if (!checkAdminAuth(req, res, false)) return;
    try {
      const html = fs.readFileSync(ADMIN_PATH, "utf8");
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
      return;
    } catch {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("admin.html faylini o‘qib bo‘lmadi.");
      return;
    }
  }

  if (req.method === "GET" && (reqUrl.pathname === "/" || reqUrl.pathname === "/index.html")) {
    try {
      const html = fs.readFileSync(INDEX_PATH, "utf8");
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(html);
      return;
    } catch {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("index.html faylini o‘qib bo‘lmadi.");
      return;
    }
  }

  res.statusCode = 404;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end("Sahifa topilmadi.");
});

server.listen(PORT, "localhost", () => {
  console.log(`Server ishga tushdi: http://localhost:${PORT}`);
});
