import { getArizaCounts, listArizalar } from "../../db.js";
import { checkAdminAuth, getRequestUrl, sendJson } from "../../lib/admin-auth.js";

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
    const [arizalar, counts] = await Promise.all([
      listArizalar({ q, holat }),
      getArizaCounts()
    ]);

    return sendJson(res, 200, { ok: true, arizalar, counts });
  } catch (err) {
    console.error("Arizalarni olishda xatolik:", err);
    return sendJson(res, 500, { ok: false, error: "Ma’lumotlarni olishda xatolik yuz berdi." });
  }
}
