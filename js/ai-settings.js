/* AI 字卡选择器连接设置：保存连接参数、获取模型列表与测试接口 */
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
  const normalizeEndpoint = (value) => {
    let url = (value || '').trim().replace(/\\/+$/, '');
    url = url.replace(/\\/v1\\/chat\\/completions$/i, '').replace(/\\/chat\\/completions$/i, '');
    return url;
  };
  const getModelsEndpoint = (baseUrl) => normalizeEndpoint(baseUrl) + '/models';

  function renderModels(models, selectedModel) {
    const select = $('ai-model-name');
    if (!select) return;
    select.innerHTML = '';
    const list = Array.from(new Set((models || []).filter(Boolean)));
    if (!list.length) {
      const option = document.createElement('option');
      option.value = '';
      option.textContent = '未获取到模型，请尝试手动输入';
      select.appendChild(option);
      return;
    }
    list.sort((a, b) => a.localeCompare(b));
    list.forEach((model) => {
      const option = document.createElement('option');
      option.value = model;
      option.textContent = model;
      select.appendChild(option);
    });
    if (selectedModel && list.includes(selectedModel)) select.value = selectedModel;
    else if (selectedModel) {
      const option = document.createElement('option');
      option.value = selectedModel;
      option.textContent = selectedModel + '（当前已保存）';
      select.insertBefore(option, select.firstChild);
      select.value = selectedModel;
    }
  }

  function openPanel() {
    const cfg = readConfig();
    $('ai-api-url').value = cfg.baseUrl || 'https://api.deepseek.com';
    $('ai-api-key').value = cfg.apiKey || '';
    renderModels(cfg.model ? [cfg.model] : ['deepseek-chat'], cfg.model || 'deepseek-chat');
    $('ai-card-mode').checked = !!cfg.enabled;
    $('ai-key-visibility').textContent = '显示';
    $('ai-api-key').type = 'password';
    setStatus(cfg.apiKey ? '已保存连接配置。可以获取模型列表或测试连接。' : '请填写 API 地址和密钥，再获取模型列表。', 'info');
    showModal($('ai-connection-modal'));
  }

  async function fetchModels() {
    const baseUrl = normalizeEndpoint($('ai-api-url').value);
    const apiKey = $('ai-api-key').value.trim() || readConfig().apiKey || '';
    if (!baseUrl) { setStatus('请先填写 API 接口地址。', 'error'); return; }
    if (!apiKey) { setStatus('请先填写 API Key。', 'error'); return; }
    const button = $('fetch-ai-models');
    if (button) { button.disabled = true; button.textContent = '获取中…'; }
    setStatus('正在读取该接口支持的模型列表…', 'info');
    try {
      const response = await fetch(getModelsEndpoint(baseUrl), {
        method: 'GET',
        headers: { 'Authorization': 'Bearer ' + apiKey, 'Accept': 'application/json' }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data.error && data.error.message) || data.message || ('HTTP ' + response.status));
      const models = Array.isArray(data.data) ? data.data.map(item => typeof item === 'string' ? item : item && (item.id || item.name)).filter(Boolean) : [];
      if (!models.length) throw new Error('接口已响应，但没有返回可识别的模型列表。');
      renderModels(models, $('ai-model-name').value);
      setStatus('成功获取 ' + models.length + ' 个模型，请在下拉列表中选择。', 'success');
    } catch (error) {
      const msg = error && error.message ? error.message : String(error);
      if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
        setStatus('获取失败：浏览器可能拦截了跨域请求，或该服务不开放模型列表接口。可尝试手动输入模型名称。', 'error');
      } else {
        setStatus('获取模型失败：' + msg + '。可尝试手动输入模型名称。', 'error');
      }
    } finally {
      if (button) { button.disabled = false; button.textContent = '获取模型列表'; }
    }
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
    if (!cfg.baseUrl || !cfg.model) { setStatus('请填写 API 地址并选择模型名称。', 'error'); return false; }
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
    const fetchBtn = $('fetch-ai-models');
    if (fetchBtn) fetchBtn.addEventListener('click', fetchModels);
    const eyeBtn = $('ai-key-visibility');
    if (eyeBtn) eyeBtn.addEventListener('click', () => {
      const input = $('ai-api-key');
      input.type = input.type === 'password' ? 'text' : 'password';
      eyeBtn.textContent = input.type === 'password' ? '显示' : '隐藏';
    });
  });
})();
