const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store"
};

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers }
  });
}

function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const requestOrigin = new URL(request.url).origin;
  const extra = String(env.ALLOWED_ORIGIN || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  // Same-origin requests are always permitted. Cross-origin access must be
  // explicitly allowlisted; never reflect arbitrary Origin values.
  if (!origin) return { ok: true, headers: {} };
  if (origin === requestOrigin || extra.includes(origin)) {
    return {
      ok: true,
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin"
      }
    };
  }
  return { ok: false, headers: {} };
}

function unauthorized(request, env) {
  return request.headers.get("Authorization") !== "Bearer " + env.APP_ACCESS_TOKEN;
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const pathParts = Array.isArray(params.path)
    ? params.path
    : (params.path ? [params.path] : []);
  const route = pathParts.join("/");
  const origin = allowedOrigin(request, env);

  if (!origin.ok) return json({ error: "Origin not allowed" }, 403);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: origin.headers });
  }

  const configured = Boolean(
    env.UPSTREAM_API_KEY &&
    env.UPSTREAM_BASE_URL &&
    env.APP_ACCESS_TOKEN
  );

  if (route === "health" && request.method === "GET") {
    if (configured && unauthorized(request, env)) {
      return json({ ok: false, configured: true, error: "后端访问口令不正确" }, 401, origin.headers);
    }
    return json({ ok: true, configured, modelConfigured: true }, 200, origin.headers);
  }

  if (!configured) {
    return json({
      error: "Cloudflare Pages 尚未配置 UPSTREAM_API_KEY、UPSTREAM_BASE_URL 和 APP_ACCESS_TOKEN"
    }, 503, origin.headers);
  }
  if (unauthorized(request, env)) {
    return json({ error: "后端访问口令不正确" }, 401, origin.headers);
  }

  const base = String(env.UPSTREAM_BASE_URL).replace(/\\/+$/, "");

  if (route === "models" && request.method === "GET") {
    try {
      const upstream = await fetch(base + "/models", {
        headers: {
          "Authorization": "Bearer " + env.UPSTREAM_API_KEY,
          "Accept": "application/json"
        }
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("Content-Type") || "application/json",
          "Cache-Control": "no-store",
          ...origin.headers
        }
      });
    } catch (error) {
      return json({
        error: "上游模型服务连接失败",
        detail: String(error && error.message || error)
      }, 502, origin.headers);
    }
  }

  if (route === "chat/completions" && request.method === "POST") {
    let payload;
    try {
      payload = await request.json();
    } catch (_) {
      return json({ error: "请求体不是有效 JSON" }, 400, origin.headers);
    }

    if (!payload || typeof payload.model !== "string" || !Array.isArray(payload.messages)) {
      return json({ error: "缺少 model 或 messages" }, 400, origin.headers);
    }
    if (payload.messages.length > 40) {
      return json({ error: "上下文消息过多" }, 413, origin.headers);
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
          "Authorization": "Bearer " + env.UPSTREAM_API_KEY,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(safeBody)
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("Content-Type") || "application/json",
          "Cache-Control": "no-store",
          ...origin.headers
        }
      });
    } catch (error) {
      return json({
        error: "上游模型服务连接失败",
        detail: String(error && error.message || error)
      }, 502, origin.headers);
    }
  }

  return json({ error: "Not found" }, 404, origin.headers);
}
