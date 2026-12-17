import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkAdminAuth } from "../../lib/admin-auth.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.statusCode = 405;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Faqat GET so‘rovi qabul qilinadi.");
    return;
  }

  if (!checkAdminAuth(req, res, false)) return;

  const rootAdminPath = path.join(process.cwd(), "admin.html");
  const fallbackAdminPath = path.resolve(__dirname, "../../admin.html");
  const targetPath = fs.existsSync(rootAdminPath) ? rootAdminPath : fallbackAdminPath;

  try {
    const html = fs.readFileSync(targetPath, "utf8");
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
  } catch {
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("admin.html faylini o‘qib bo‘lmadi.");
  }
}
