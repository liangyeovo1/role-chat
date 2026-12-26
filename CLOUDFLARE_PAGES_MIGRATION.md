# Cloudflare Pages 迁移测试

此分支用于把静态聊天网站与 AI API 放在同一个 Cloudflare Pages 项目中测试。当前 `main` 分支、GitHub Pages 网站和现有 Cloudflare Worker 均不受影响。

## 本分支改动

- `functions/api/[[path]].js`：Pages Functions API，兼容 `/api/health`、`/api/models`、`/api/chat/completions`。
- `_routes.json`：只让 `/api/*` 调用 Functions，其他网站文件继续作为静态资源提供。
- `wrangler.toml`：Pages 项目配置，静态输出目录为仓库根目录。
- `cloudflare/wrangler.worker.toml`：备份原有 Worker 的 Wrangler 配置。
- 前端 AI 接入设置提示已改为 Cloudflare Pages 地址格式。

## 在 Cloudflare 创建测试项目

1. 登录 Cloudflare 控制台，进入 **Workers & Pages**。
2. 选择创建应用，选择 **Pages**，再选择连接 Git 仓库。
3. 授权并选择仓库 `liangyeovo1/role-chat`。
4. Production branch 选择 `cloudflare-pages-migration`。
5. Framework preset 选择 **None**。Build command 填 `exit 0`；Build output directory 填 `.`（仓库根目录）。Cloudflare 对不需要构建步骤的静态项目建议使用 `exit 0`。
6. 创建并等待首次部署完成。不要修改或删除现有 Worker。

## 配置服务端变量

在新 Pages 项目中打开 **Settings → Variables and Secrets**，为 Production 环境添加：

| 名称 | 类型 | 值 |
| --- | --- | --- |
| `UPSTREAM_API_KEY` | Secret | 从原 Worker 的 Secrets 中自行复制原上游 API Key |
| `APP_ACCESS_TOKEN` | Secret | 使用原 Worker 的访问口令，或生成新的高强度随机口令 |
| `UPSTREAM_BASE_URL` | Variable | `https://www.ygxnhzy.cn/v1` |

保存后重新部署项目。不要把任何 Secret 发给别人，也不要写进 GitHub 文件或网页代码。

## 测试

部署成功后，Pages 会生成一个 `https://项目名.pages.dev` 测试网址。

1. 在网站的 AI 接入设置里，把后端代理地址填写为 `https://项目名.pages.dev/api`。
2. 填入 Pages 项目的访问口令。
3. 测试连接，再获取模型列表并保存模型 ID。
4. 分别在不开 VPN 的 Wi-Fi 和手机流量下测试网站打开、模型列表、AI 发消息。
5. 只有全部测试成功后，才考虑切换正式网址。测试期间保留 GitHub Pages 和旧 Worker。

## 安全与限制

- 上游 API Key 只存放在 Pages 的服务端 Secret 中；浏览器会保存 Pages 地址、模型 ID 和应用访问口令。应用访问口令会出现在浏览器本地存储中，因此它不是上游 API Key，也不能视为完全防盗用的强身份验证；真正需要保密的上游 API Key 始终留在服务端。
- 同源请求默认允许；跨域请求必须显式配置允许来源，不使用通配符。
- CORS 不是身份验证，API 仍要求独立访问口令。
- Pages Functions 的可用请求额度取决于 Cloudflare 账户计划；部署完成后需在控制台观察用量。
- 使用 `.pages.dev` 不保证在所有网络环境下都能直连。最终以实际关闭 VPN 的测试结果为准。
