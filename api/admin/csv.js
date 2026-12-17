import { listArizalar } from "../../db.js";
import { checkAdminAuth, getRequestUrl, sendJson } from "../../lib/admin-auth.js";

function escapeCsvCell(value) {
  const str = String(value ?? "");
  return `"${str.replace(/"/g, '""')}"`;
}

export default async function handler(req, res) {
  if (!checkAdminAuth(req, res, true)) return;

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return sendJson(res, 405, { ok: false, error: "Faqat GET so‘rovi qabul qilinadi." });
  }

  try {
    const reqUrl = getRequestUrl(req);
    const q = reqUrl.searchParams.get("q") || "";
    const holat = reqUrl.searchParams.get("holat") || "";
    const rows = await listArizalar({ q, holat });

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
  } catch (err) {
    console.error("CSV eksportida xatolik:", err);
    return sendJson(res, 500, { ok: false, error: "CSV faylini yaratishda xatolik yuz berdi." });
  }
}
