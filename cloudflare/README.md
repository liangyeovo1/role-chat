# role-chat AI 后端部署

网站前端托管在 GitHub Pages，不能安全保存模型 API Key。本目录的 Cloudflare Worker 负责把请求转发到模型服务，密钥只保存在 Cloudflare 的 Secret 中。

## 首次部署（只需做一次）

1. 登录 Cloudflare，打开 **Workers & Pages**，创建一个 Worker，名称可用 `role-chat-ai-proxy`。
2. 将本仓库的 `cloudflare/worker.js` 内容复制到 Worker 的代码编辑器并部署；或者在电脑安装 Wrangler 后，在仓库根目录运行 `npx wrangler deploy`。
3. 在 Worker 的 **Settings → Variables and Secrets** 中添加：
   - Secret：`UPSTREAM_API_KEY`，值为你在模型服务商处的 API Key。\n   - Secret：`APP_ACCESS_TOKEN`，设置一段足够长的随机访问口令（不要与 API Key 相同）。
   - Variable：`UPSTREAM_BASE_URL`，值为 `https://www.ygxnhzy.cn/v1`。
   - Variable：`ALLOWED_ORIGIN`，值为 `https://liangyeovo1.github.io`。
4. 保存并重新部署。复制 Worker 的 `https://xxxx.workers.dev` 地址。

## 网站内配置

进入网站「设置 → AI 接入设置」，将 Worker 地址粘贴到「后端代理地址」，把同一段访问口令填入「Worker 访问口令」，点击测试连接、获取模型列表，选择服务商实际返回的模型 ID，保存后再开启 AI 智能选卡。

## 安全说明

- 不要把 API Key 填进网页，也不要提交到 GitHub。
- 若 API Key 曾经粘贴到公开仓库、聊天记录或不可信网页，请在服务商后台撤销旧 Key 并创建新 Key。
- Worker 只允许配置的站点 Origin 跨域访问，并且要求独立访问口令；不提供任意 URL 代理。
- GitHub Pages 仍负责网站静态文件；Worker 单独提供 AI API。
