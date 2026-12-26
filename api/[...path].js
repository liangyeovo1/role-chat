const DEFAULT_ORIGIN = "https://liangyeovo1.github.io";

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  const allowed = String(process.env.ALLOWED_ORIGIN || DEFAULT_ORIGIN)
    .split(",").map(value => value.trim()).filter(Boolean);
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (allowed.includes("*") || allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin || DEFAULT_ORIGIN;
  }
  return headers;
}

function sendJson(res, status, data, cors) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  Object.entries(cors).forEach(([key, value]) => res.setHeader(key, value));
  res.end(JSON.stringify(data));
}

module.exports = async function handler(req, res) {
  const cors = corsHeaders(req);
  Object.entries(cors).forEach(([key, value]) => res.setHeader(key, value));

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }

  const pathname = new URL(req.url, "https://vercel.invalid").pathname;
  const route = pathname.replace(/^\/api\/?/, "");
  const configured = Boolean(
    process.env.UPSTREAM_API_KEY &&
    process.env.UPSTREAM_BASE_URL &&
    process.env.APP_ACCESS_TOKEN
  );

  if (route === "health" && req.method === "GET") {
    if (configured && req.headers.authorization !== "Bearer " + process.env.APP_ACCESS_TOKEN) {
      return sendJson(res, 401, { ok: false, configured: true, error: "后端访问口令不正确" }, cors);
    }
    return sendJson(res, 200, { ok: true, configured, modelConfigured: true }, cors);
  }

  if (!cors["Access-Control-Allow-Origin"]) {
    return sendJson(res, 403, { error: "Origin not allowed" }, cors);
  }
  if (!configured) {
    return sendJson(res, 503, { error: "Vercel 尚未配置 UPSTREAM_API_KEY、UPSTREAM_BASE_URL 和 APP_ACCESS_TOKEN 环境变量" }, cors);
  }
  if (req.headers.authorization !== "Bearer " + process.env.APP_ACCESS_TOKEN) {
    return sendJson(res, 401, { error: "后端访问口令不正确" }, cors);
  }

  const base = String(process.env.UPSTREAM_BASE_URL).replace(/\/+$/, "");

  if (route === "models" && req.method === "GET") {
    try {
      const upstream = await fetch(base + "/models", {
        headers: {
          "Authorization": "Bearer " + process.env.UPSTREAM_API_KEY,
          "Accept": "application/json"
        }
      });
      const body = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader("Content-Type", upstream.headers.get("Content-Type") || "application/json");
      res.setHeader("Cache-Control", "no-store");
      return res.end(body);
    } catch (error) {
      return sendJson(res, 502, {
        error: "上游模型服务连接失败",
        detail: String(error && error.message || error)
      }, cors);
    }
  }

  if (route === "chat/completions" && req.method === "POST") {
    let payload = req.body;
    if (typeof payload === "string") {
      try { payload = JSON.parse(payload); }
      catch (_) { return sendJson(res, 400, { error: "请求体不是有效 JSON" }, cors); }
    }
    if (!payload || typeof payload.model !== "string" || !Array.isArray(payload.messages)) {
      return sendJson(res, 400, { error: "缺少 model 或 messages" }, cors);
    }
    if (payload.messages.length > 40) {
      return sendJson(res, 413, { error: "上下文消息过多" }, cors);
    }

    const safeBody = {
      model: payload.model.slice(0, 160),
      messages: payload.messages.map(message => ({
        role: ["system", "user", "assistant"].includes(message.role) ? message.role : "user",
        content: String(message.content || "").slice(0, 120000)
      })),
      temperature: Math.min(0.3, Math.max(0, Number(payload.temperature ?? 0.1))),
      max_tokens: Math.min(1600, Math.max(64, Number(payload.max_tokens || 700))),
      stream: false,
      response_format: payload.response_format || undefined
    };

    try {
      const upstream = await fetch(base + "/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + process.env.UPSTREAM_API_KEY,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(safeBody)
      });
      const body = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader("Content-Type", upstream.headers.get("Content-Type") || "application/json");
      res.setHeader("Cache-Control", "no-store");
      return res.end(body);
    } catch (error) {
      return sendJson(res, 502, {
        error: "上游模型服务连接失败",
        detail: String(error && error.message || error)
      }, cors);
    }
  }

  return sendJson(res, 404, { error: "Not found" }, cors);
};
