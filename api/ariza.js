import { saveAriza } from "../db.js";

const MAX_BODY_BYTES = 16 * 1024;
const LIMITS = {
  nameMin: 2,
  nameMax: 80,
  phoneMax: 30,
  serviceMax: 100,
  noteMax: 500
};

function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }

  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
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

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function isValidPhone(phone) {
  if (!/^[+\d\s\-()]+$/.test(phone)) return false;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "Faqat POST so‘rovi qabul qilinadi." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    if (err.message === "BODY_TOO_LARGE") {
      return sendJson(res, 413, { ok: false, error: "So‘rov hajmi juda katta." });
    }
    return sendJson(res, 400, { ok: false, error: "Noto‘g‘ri JSON ma’lumot." });
  }

  // Honeypot (ko'rinmas tuzoq maydon)
  const trap = typeof body.website === "string" ? body.website.trim() : "";
  if (trap.length > 0) {
    return sendJson(res, 200, { ok: true });
  }

  const name = cleanText(body.name, LIMITS.nameMax);
  const phone = cleanText(body.phone, LIMITS.phoneMax);
  const service = cleanText(body.service, LIMITS.serviceMax) || "Umumiy konsultatsiya";
  const note = cleanText(body.note, LIMITS.noteMax);

  if (name.length < LIMITS.nameMin) {
    return sendJson(res, 400, {
      ok: false,
      error: `Ism kamida ${LIMITS.nameMin} ta belgidan iborat bo‘lishi kerak.`
    });
  }

  if (!phone || !isValidPhone(phone)) {
    return sendJson(res, 400, {
      ok: false,
      error: "Iltimos, to‘g‘ri telefon raqamini kiriting."
    });
  }

  let arizaId;
  try {
    arizaId = await saveAriza({
      ism: name,
      telefon: phone,
      xizmat: service,
      izoh: note
    });
  } catch (err) {
    console.error("Bazaga yozishda xatolik:", err);
    return sendJson(res, 500, {
      ok: false,
      error: "Arizani bazaga saqlashda xatolik yuz berdi."
    });
  }

  const botToken = process.env.BOT_TOKEN;
  const chatId = process.env.CHAT_ID;

  if (botToken && chatId) {
    const messageText = [
      `Yangi ariza #${arizaId}`,
      "",
      `Ism: ${name}`,
      `Telefon: ${phone}`,
      `Xizmat: ${service}`,
      `Izoh: ${note || "—"}`
    ].join("\n");

    try {
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: messageText
        })
      });

      if (!tgRes.ok) {
        console.error(`Telegram xatoligi (${tgRes.status}): ariza #${arizaId} yuborilmadi.`);
      }
    } catch (err) {
      console.error(`Telegram bilan bog'lanishda xatolik (ariza #${arizaId}):`, err);
    }
  } else {
    console.warn(`BOT_TOKEN yoki CHAT_ID topilmadi. Ariza #${arizaId} faqat bazaga saqlandi.`);
  }

  return sendJson(res, 200, {
    ok: true,
    id: arizaId,
    message: "Arizangiz muvaffaqiyatli yuborildi."
  });
}
