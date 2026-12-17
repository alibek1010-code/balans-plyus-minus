import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import arizaHandler from "./api/ariza.js";
import adminPageHandler from "./api/admin/page.js";
import adminArizalarHandler from "./api/admin/arizalar.js";
import adminArizaItemHandler from "./api/admin/arizalar/[id].js";
import adminCsvHandler from "./api/admin/csv.js";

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

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = reqUrl.pathname;

  if (pathname === "/api/ariza") {
    return arizaHandler(req, res);
  }

  if (pathname === "/admin" || pathname === "/admin.html" || pathname === "/api/admin/page") {
    return adminPageHandler(req, res);
  }

  if (pathname === "/api/admin/arizalar") {
    return adminArizalarHandler(req, res);
  }

  if (pathname === "/api/admin/csv") {
    return adminCsvHandler(req, res);
  }

  if (/^\/api\/admin\/arizalar\/\d+$/.test(pathname)) {
    return adminArizaItemHandler(req, res);
  }

  if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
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
