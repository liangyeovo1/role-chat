const DEFAULT_ORIGIN = "https://liangyeovo1.github.io";
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || DEFAULT_ORIGIN).split(",").map(v => v.trim()).filter(Boolean);
  const headers = {
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (allowed.includes("*") || allowed.includes(origin)) headers["Access-Control-Allow-Origin"] = origin || DEFAULT_ORIGIN;
  return headers;
}
function json(data, status, cors) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors } });
}
export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      const configured = !!(env.UPSTREAM_API_KEY && env.UPSTREAM_BASE_URL && env.APP_ACCESS_TOKEN);
      if (configured && request.headers.get("Authorization") !== "Bearer " + env.APP_ACCESS_TOKEN) return json({ ok: false, configured: true, error: "Worker 访问口令不正确" }, 401, cors);
      return json({ ok: true, configured, modelConfigured: true }, 200, cors);
    }
    if (!cors["Access-Control-Allow-Origin"]) return json({ error: "Origin not allowed" }, 403, cors);
    if (!env.UPSTREAM_API_KEY || !env.UPSTREAM_BASE_URL || !env.APP_ACCESS_TOKEN) return json({ error: "Worker 尚未配置必要的 Secret 或接口地址" }, 503, cors);
    if (request.headers.get("Authorization") !== "Bearer " + env.APP_ACCESS_TOKEN) return json({ error: "Worker 访问口令不正确" }, 401, cors);
    const base = String(env.UPSTREAM_BASE_URL).replace(/\/+$/, "");
    if (url.pathname === "/models" && request.method === "GET") {
      const upstream = await fetch(base + "/models", { headers: { "Authorization": "Bearer " + env.UPSTREAM_API_KEY, "Accept": "application/json" } });
      const body = await upstream.text();
      return new Response(body, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store", ...cors } });
    }
    if (url.pathname === "/chat/completions" && request.method === "POST") {
      let payload;
      try { payload = await request.json(); } catch (_) { return json({ error: "请求体不是有效 JSON" }, 400, cors); }
      if (!payload || typeof payload.model !== "string" || !Array.isArray(payload.messages)) return json({ error: "缺少 model 或 messages" }, 400, cors);
      if (payload.messages.length > 40) return json({ error: "上下文消息过多" }, 413, cors);
      const safeBody = {
        model: payload.model.slice(0, 160),
        messages: payload.messages.map(m => ({ role: ["system","user","assistant"].includes(m.role) ? m.role : "user", content: String(m.content || "").slice(0, 120000) })),
        temperature: Math.min(0.3, Math.max(0, Number(payload.temperature ?? 0.1))),
        max_tokens: Math.min(1600, Math.max(64, Number(payload.max_tokens || 700))),
        stream: false,
        response_format: payload.response_format || undefined
      };
      let upstream;
      try {
        upstream = await fetch(base + "/chat/completions", {
          method: "POST",
          headers: { "Authorization": "Bearer " + env.UPSTREAM_API_KEY, "Content-Type": "application/json", "Accept": "application/json" },
          body: JSON.stringify(safeBody)
        });
      } catch (error) {
        return json({ error: "上游模型服务连接失败", detail: String(error && error.message || error) }, 502, cors);
      }
      const body = await upstream.text();
      return new Response(body, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("Content-Type") || "application/json", "Cache-Control": "no-store", ...cors } });
    }
    return json({ error: "Not found" }, 404, cors);
  }
};
