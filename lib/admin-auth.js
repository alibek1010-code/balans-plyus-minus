import crypto from "node:crypto";

const MAX_BODY_BYTES = 16 * 1024;

export function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

export function getRequestUrl(req) {
  return new URL(req.url || "/", `http://${req.headers?.host || "localhost"}`);
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function checkAdminAuth(req, res, isApi = false) {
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

  const expectedUser = process.env.ADMIN_LOGIN || "admin";
  const authHeader = req.headers?.authorization || "";

  if (authHeader.startsWith("Basic ")) {
    const encoded = authHeader.slice(6).trim();
    const decoded = Buffer.from(encoded, "base64").toString("utf8");
    const colonIdx = decoded.indexOf(":");
    if (colonIdx !== -1) {
      const user = decoded.slice(0, colonIdx);
      const pass = decoded.slice(colonIdx + 1);
      if (safeEqual(user, expectedUser) && safeEqual(pass, expectedPass)) {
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

export async function readJsonBody(req) {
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
