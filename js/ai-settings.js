/* AI 字卡选择器连接设置：当前版本负责保存连接参数与测试接口 */
(function () {
  const STORE_KEY = 'milk_ai_card_config_v1';
  const $ = (id) => document.getElementById(id);
  const readConfig = () => {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); }
    catch (_) { return {}; }
  };
  const setStatus = (message, type = 'info') => {
    const el = $('ai-connection-status');
    if (!el) return;
    el.textContent = message;
    el.dataset.state = type;
  };
  const normalizeEndpoint = (value) => value.trim().replace(/\/+$/, '');
  function openPanel() {
    const cfg = readConfig();
    $('ai-api-url').value = cfg.baseUrl || 'https://api.deepseek.com';
    $('ai-api-key').value = cfg.apiKey || '';
    $('ai-model-name').value = cfg.model || 'deepseek-chat';
    $('ai-card-mode').checked = !!cfg.enabled;
    $('ai-key-visibility').textContent = '显示';
    $('ai-api-key').type = 'password';
    setStatus(cfg.apiKey ? '已保存连接配置。可以先测试连接。' : '尚未配置 API，请填写接口地址和密钥。', 'info');
    showModal($('ai-connection-modal'));
  }
  function saveConfig() {
    const old = readConfig();
    const enteredKey = $('ai-api-key').value.trim();
    const cfg = {
      baseUrl: normalizeEndpoint($('ai-api-url').value || 'https://api.deepseek.com'),
      apiKey: enteredKey || old.apiKey || '',
      model: $('ai-model-name').value.trim() || 'deepseek-chat',
      enabled: $('ai-card-mode').checked
    };
    if (!cfg.baseUrl || !cfg.model) { setStatus('请填写 API 地址和模型名称。', 'error'); return false; }
    localStorage.setItem(STORE_KEY, JSON.stringify(cfg));
    setStatus('配置已保存在当前浏览器。', 'success');
    return true;
  }
  async function testConnection() {
    const baseUrl = normalizeEndpoint($('ai-api-url').value || 'https://api.deepseek.com');
    const apiKey = $('ai-api-key').value.trim() || readConfig().apiKey || '';
    const model = $('ai-model-name').value.trim() || 'deepseek-chat';
    if (!apiKey) { setStatus('请先填写 API Key。', 'error'); return; }
    setStatus('正在连接模型服务…', 'info');
    try {
      const response = await fetch(baseUrl + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: '请只回复：连接成功' }], max_tokens: 20, stream: false })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data.error && data.error.message) || data.message || ('HTTP ' + response.status));
      const answer = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      setStatus('连接成功！模型响应：' + (answer || '已收到响应'), 'success');
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
        setStatus('浏览器无法直接连接接口（可能是跨域限制或网络问题）。这不一定代表密钥错误；正式使用建议配置安全后端代理。', 'error');
      } else {
        setStatus('连接失败：' + msg, 'error');
      }
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    const openBtn = $('open-ai-connection');
    if (openBtn) openBtn.addEventListener('click', openPanel);
    const closeBtn = $('close-ai-connection');
    if (closeBtn) closeBtn.addEventListener('click', () => hideModal($('ai-connection-modal')));
    const saveBtn = $('save-ai-connection');
    if (saveBtn) saveBtn.addEventListener('click', saveConfig);
    const testBtn = $('test-ai-connection');
    if (testBtn) testBtn.addEventListener('click', testConnection);
    const eyeBtn = $('ai-key-visibility');
    if (eyeBtn) eyeBtn.addEventListener('click', () => {
      const input = $('ai-api-key');
      input.type = input.type === 'password' ? 'text' : 'password';
      eyeBtn.textContent = input.type === 'password' ? '显示' : '隐藏';
    });
  });
})();
