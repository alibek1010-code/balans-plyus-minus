import {
  ALLOWED_HOLATLAR,
  deleteAriza,
  getArizaCounts,
  updateArizaHolat
} from "../../../db.js";
import {
  checkAdminAuth,
  getRequestUrl,
  readJsonBody,
  sendJson
} from "../../../lib/admin-auth.js";

function extractId(req) {
  if (req.query && req.query.id !== undefined) {
    return Number(req.query.id);
  }
  const reqUrl = getRequestUrl(req);
  const match = reqUrl.pathname.match(/\/(\d+)$/);
  return match ? Number(match[1]) : NaN;
}

export default async function handler(req, res) {
  if (!checkAdminAuth(req, res, true)) return;

  const id = extractId(req);
  if (!Number.isInteger(id) || id <= 0) {
    return sendJson(res, 400, { ok: false, error: "Noto‘g‘ri ariza ID raqami." });
  }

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

    try {
      const updated = await updateArizaHolat(id, holat);
      if (!updated) {
        return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
      }
      const counts = await getArizaCounts();
      return sendJson(res, 200, { ok: true, counts });
    } catch (err) {
      console.error("Holatni yangilashda xatolik:", err);
      return sendJson(res, 500, { ok: false, error: "Holatni yangilashda xatolik yuz berdi." });
    }
  }

  if (req.method === "DELETE") {
    try {
      const deleted = await deleteAriza(id);
      if (!deleted) {
        return sendJson(res, 404, { ok: false, error: "Ariza topilmadi." });
      }
      const counts = await getArizaCounts();
      return sendJson(res, 200, { ok: true, counts });
    } catch (err) {
      console.error("Arizani o'chirishda xatolik:", err);
      return sendJson(res, 500, { ok: false, error: "Arizani o‘chirishda xatolik yuz berdi." });
    }
  }

  res.setHeader("Allow", "PATCH, DELETE");
  return sendJson(res, 405, { ok: false, error: "Faqat PATCH yoki DELETE so‘rovi qabul qilinadi." });
}
