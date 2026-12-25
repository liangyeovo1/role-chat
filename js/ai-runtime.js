/* Strict AI card selection + editable local memory. The model never writes user-facing reply text. */
(function () {
  const CONFIG_KEY = 'milk_ai_card_config_v1';
  const MEMORY_KEY = 'milk_ai_memory_v1';
  const $ = id => document.getElementById(id);
  const defaults = () => ({
    fixedRules: '角色只能使用现有字卡回复。不得改写、续写或创造字卡内容；无法找到合适字卡时可以不回复。固定人设和用户明确要求优先于自动总结。',
    longTerm: [],
    state: { userMood: '', roleMood: '', relationship: '', recentEvents: '' },
    settings: { shortRounds: 15, compactEvery: 30, maxLongTerm: 10, autoUpdate: true },
    stats: { pendingMessages: 0, lastMessageCount: null, lastCompactionAt: '', compactedMessages: 0 }
  });
  function readMemory() {
    const base = defaults();
    try {
      const saved = JSON.parse(localStorage.getItem(MEMORY_KEY) || '{}');
      return {
        ...base, ...saved,
        state: { ...base.state, ...(saved.state || {}) },
        settings: { ...base.settings, ...(saved.settings || {}) },
        stats: { ...base.stats, ...(saved.stats || {}) },
        longTerm: Array.isArray(saved.longTerm) ? saved.longTerm : []
      };
    } catch (_) { return base; }
  }
  function saveMemory(mem) {
    localStorage.setItem(MEMORY_KEY, JSON.stringify(mem));
    return mem;
  }
  function config() {
    try {
      const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
      if (saved.apiKey) { delete saved.apiKey; localStorage.setItem(CONFIG_KEY, JSON.stringify(saved)); }
      return saved;
    } catch (_) { return {}; }
  }
  function workerUrl() { return String(config().workerUrl || '').trim().replace(/\/+$/, ''); }
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return 'card_' + (h >>> 0).toString(16);
  }
  function availableCards() {
    const disabled = new Set();
    try { JSON.parse(localStorage.getItem('disabledReplyItems') || '[]').forEach(x => disabled.add(x)); } catch (_) {}
    (window.customReplyGroups || []).forEach(g => { if (g.disabled && Array.isArray(g.items)) g.items.forEach(x => disabled.add(x)); });
    const source = (typeof customReplies !== 'undefined' && Array.isArray(customReplies)) ? customReplies : [];
    const seen = new Set();
    return source.map(text => String(text || '').trim()).filter(text => text && !disabled.has(text)).map(text => {
      let id = hash(text), suffix = 1;
      while (seen.has(id)) id = hash(text + '#' + suffix++);
      seen.add(id);
      return { id, text };
    });
  }
  function recentContext(rounds) {
    const source = (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
    return source.slice(-Math.max(2, rounds * 2)).map(m => ({
      role: m.sender === 'user' ? 'user' : 'assistant',
      content: String(m.text || '').slice(0, 1500)
    })).filter(m => m.content);
  }
  function recentAssistantReplies(limit) {
    const source = (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
    return source.filter(m => m.sender !== 'user' && String(m.text || '').trim())
      .slice(-Math.max(1, limit || 8))
      .map(m => String(m.text || '').trim().slice(0, 500));
  }
  function dailyStatus() {
    if (typeof settings === 'undefined' || !settings.dailyLifeEnabled) return '角色日常状态未启用。';
    const hour = new Date().getHours();
    const routine = settings.dailyLifeRoutine || 'standard';
    const activity = hour < 7 ? '休息中' : hour < 10 ? '刚起床或准备开始一天' : hour < 12 ? '忙碌中' : hour < 14 ? '午间休息' : hour < 18 ? '忙碌中' : hour < 22 ? '自由时间' : '准备休息';
    const visible = id => { const el = $(id); return el ? el.textContent.trim() : ''; };
    const liveActivity = visible('daily-life-current');
    const liveMood = visible('daily-life-mood');
    const liveEvent = visible('daily-life-event');
    return '角色日常：' + (liveActivity || activity) + '；作息类型：' + routine + '；当前心情：' + (liveMood || (settings.dailyLifeMoodEnabled === false ? '未启用' : '待读取')) + '；今日事件：' + (liveEvent || '无') + '；日常分享：' + (settings.dailyLifeShareEnabled ? '允许' : '关闭');
  }
  async function callModel(messagesPayload, maxTokens, temperature) {
    const url = workerUrl();
    if (!url) throw new Error('尚未填写 Cloudflare Worker 后端代理地址。');
    const cfg = config();
    const response = await fetch(url + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (cfg.accessToken || '') },
      body: JSON.stringify({ model: cfg.model || '', messages: messagesPayload, temperature: Number.isFinite(temperature) ? temperature : 0.1, max_tokens: maxTokens || 700 })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data.error && data.error.message) || data.detail || data.error || ('HTTP ' + response.status));
    const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('模型没有返回有效内容。');
    return content.trim();
  }
  function parseJson(text) {
    const clean = String(text).replace(/^﻿/, '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const start = clean.indexOf('{'), end = clean.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('模型返回格式不是 JSON，已拦截，未发送回复。');
    return JSON.parse(clean.slice(start, end + 1));
  }
  function hideTyping() {
    const wrap = $('typing-indicator-wrapper');
    if (wrap) wrap.style.display = 'none';
  }
  function showTyping() {
    if (typeof settings !== 'undefined' && settings.typingIndicatorEnabled === false) return;
    const wrap = $('typing-indicator-wrapper'), label = $('typing-indicator-label');
    if (label) label.textContent = (settings.partnerName || '对方') + ' 正在输入';
    if (wrap) { if (typeof positionTypingIndicator === 'function') positionTypingIndicator(); wrap.style.display = 'block'; }
  }
  function notify(text, type) {
    if (typeof showNotification === 'function') showNotification(text, type || 'info', 4500);
  }
  function updateState(state) {
    if (!state || typeof state !== 'object') return;
    const mem = readMemory();
    ['userMood','roleMood','relationship','recentEvents'].forEach(k => {
      if (typeof state[k] === 'string' && state[k].trim()) mem.state[k] = state[k].trim().slice(0, 500);
    });
    saveMemory(mem);
  }
  async function compactMemory(mem) {
    const cfg = config();
    const context = recentContext(30);
    if (!context.length) return;
    const system = '你是对话记忆整理器。只根据提供的对话事实整理长期记忆，不推测、不补全、不编造。保留重要偏好、明确约定、关系进展、持续事项。合并重复信息，删除过时内容。固定规则绝不可改写。只返回 JSON：{"long_term":["..."],"user_mood":"...","role_mood":"...","relationship":"...","recent_events":"..."}。long_term 最多 ' + mem.settings.maxLongTerm + ' 条，每条简洁且可核实。';
    const prompt = JSON.stringify({ fixed_rules: mem.fixedRules, previous_memories: mem.longTerm, current_state: mem.state, conversation: context });
    const raw = await callModel([{ role: 'system', content: system }, { role: 'user', content: prompt }], 900);
    const parsed = parseJson(raw);
    if (!Array.isArray(parsed.long_term)) throw new Error('记忆整理结果缺少 long_term 数组。');
    const cleanedMemories = parsed.long_term.filter(x => typeof x === 'string' && x.trim()).slice(0, mem.settings.maxLongTerm).map(x => x.trim().slice(0, 600));
    if (cleanedMemories.length) mem.longTerm = cleanedMemories;
    ['user_mood','role_mood','relationship','recent_events'].forEach((k, i) => {
      const key = ['userMood','roleMood','relationship','recentEvents'][i];
      if (typeof parsed[k] === 'string' && parsed[k].trim()) mem.state[key] = parsed[k].trim().slice(0, 500);
    });
    mem.stats.lastCompactionAt = new Date().toISOString();
    mem.stats.compactedMessages += mem.stats.pendingMessages;
    mem.stats.pendingMessages = 0;
    saveMemory(mem);
  }
  async function reply() {
    if (window._simulateReplyInProgress) return;
    window._simulateReplyInProgress = true;
    let completed = false;
    try {
      if (typeof messages !== 'undefined') {
        let changed = false;
        messages.forEach(m => { if (m.sender === 'user' && m.status !== 'read') { m.status = 'read'; changed = true; } });
        if (changed && typeof _updateReadReceiptsDOM === 'function') _updateReadReceiptsDOM();
      }
      const cards = availableCards();
      if (!cards.length) throw new Error('当前没有可用字卡。请先检查自定义回复库及禁用分组。');
      const mem = readMemory();
      const cfg = config();
      if (!cfg.model) throw new Error('请先在 AI 接入设置中选择模型。');
      if (mem.stats.lastMessageCount === null) mem.stats.lastMessageCount = (typeof messages !== 'undefined' ? messages.length : 0);
      const maxCount = Math.max(1, Math.min(10, parseInt(settings.maxReplyMessages, 10) || 3));
      const defaultCountWeights = [60, 25, 10, 3, 1, 0.5, 0.3, 0.1, 0.05, 0.05];
      const configuredWeights = Array.isArray(settings.replyCountProbabilities) ? settings.replyCountProbabilities : defaultCountWeights;
      const countWeights = Array.from({ length: maxCount }, (_, i) => {
        const value = Number(configuredWeights[i]);
        return Number.isFinite(value) && value > 0 ? value : 0;
      });
      let weightTotal = countWeights.reduce((sum, value) => sum + value, 0);
      if (!weightTotal) {
        for (let i = 0; i < maxCount; i++) countWeights[i] = defaultCountWeights[i];
        weightTotal = countWeights.reduce((sum, value) => sum + value, 0);
      }
      let roll = Math.random() * weightTotal;
      let targetCount = maxCount;
      for (let i = 0; i < countWeights.length; i++) {
        roll -= countWeights[i];
        if (roll < 0) { targetCount = i + 1; break; }
      }
      const system = [
        '你是一个高理解力的字卡选择器。先理解最近对话主题、用户最新一句的真实意图和语气，再从本次提供的完整可用字卡库中挑选。',
        '字卡库是表达素材库，不是固定快捷回复栏。不要总盯着少数通用短句，例如“嗯”“我在”“让我想想”；要认真检索整个候选库，找最贴合当前语境的卡。',
        '先判断当前轮属于提问、回应、安慰、调侃、撒娇、抱怨、认真讨论、解释设置、确认或其他意图。优先回应用户最新一句，同时结合前文判断话题。',
        '必须检查 recent_assistant_replies：避免连续几轮重复相同字卡，也避免换了字面却重复同一种意思或对话功能。用户指出重复、追问原因或讨论设置时，不要继续用“嗯/我在/让我捋捋”一类无关万能回应。',
        '近期用过的字卡不是永久禁用。如果当前情境确实需要同一句安慰、确认或陪伴，可以再次选择；只有在重复明显合适时，才把该 ID 放入 repeat_ids，表示这是有意识且符合语境的重复。',
        '不要为了显得聪明而只挑长句或高信息量内容。短句、两三条连续回复都可以，只要自然、合适且彼此不重复；不必凑满数量。',
        '本轮按用户设置的条数概率抽取，目标回复条数为 ' + targetCount + ' 条（最大上限 ' + maxCount + ' 条）。除非确实找不到足够贴切的字卡，否则尽量选择目标条数；可以少于目标数，但绝不能超过目标数。多条回复必须像同一轮自然连续发出的消息，不能堆叠同义句。',
        '绝对禁止创作、改写、润色、拼接、续写或引用字卡库之外的任何回复文本。最终只能返回字卡 ID；每个 ID 必须来自本次 available_cards。',
        '只返回 JSON，格式：{"card_ids":["card_x"],"repeat_ids":[],"state":{"userMood":"","roleMood":"","relationship":"","recentEvents":""}}。repeat_ids 只能包含本次 card_ids 中确实需要重复使用的 ID。',
        '不要把玩笑、质疑或技术讨论误判成需要安慰；当前明确意图优先于泛化的人设套路。',
        '固定规则、长期记忆、近期上下文有冲突时，用户明确提出的当前要求优先。'
      ].join('\\n');
      const payload = {
        partner: settings.partnerName || '角色',
        fixed_rules: mem.fixedRules,
        long_term_memory: mem.longTerm,
        current_state: mem.state,
        daily_life: dailyStatus(),
        conversation: recentContext(mem.settings.shortRounds),
        recent_assistant_replies: recentAssistantReplies(8),
        target_reply_count: targetCount,
        available_cards: cards
      };
      showTyping();
      const raw = await callModel([{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(payload) }], 900, 0.35);
      const result = parseJson(raw);
      if (!Array.isArray(result.card_ids)) throw new Error('模型没有返回 card_ids，已拦截本轮回复。');
      updateState(result.state);
      const cardMap = new Map(cards.map(c => [c.id, c.text]));
      const deliberateRepeats = new Set(Array.isArray(result.repeat_ids) ? result.repeat_ids : []);
      const recentReplyTexts = new Set(recentAssistantReplies(8));
      const chosen = [];
      for (const id of result.card_ids) {
        if (typeof id !== 'string' || !cardMap.has(id) || chosen.includes(id) || chosen.length >= targetCount) continue;
        const text = cardMap.get(id);
        // Exact recent repeats are blocked unless the selector explicitly marks them as contextually intentional.
        if (recentReplyTexts.has(text) && !deliberateRepeats.has(id)) continue;
        chosen.push(id);
      }
      if (!chosen.length) {
        const currentCount = (typeof messages !== 'undefined' ? messages.length : mem.stats.lastMessageCount);
        const delta = Math.max(0, currentCount - (mem.stats.lastMessageCount === null ? currentCount : mem.stats.lastMessageCount));
        mem.stats.pendingMessages += delta;
        mem.stats.lastMessageCount = currentCount;
        saveMemory(mem);
        if (mem.settings.autoUpdate && mem.stats.pendingMessages >= mem.settings.compactEvery) {
          try { await compactMemory(mem); notify('长期记忆已自动整理。', 'success'); }
          catch (e) { console.warn('[AI memory] 自动整理失败：', e); }
        }
        notify('AI 判断暂时没有合适的现有字卡，因此本轮没有发送。', 'info');
        completed = true;
        return;
      }
      for (let i = 0; i < chosen.length; i++) {
        const min = Math.max(0, Number(settings.replyDelayMin) || 0);
        const max = Math.max(min, Number(settings.replyDelayMax) || min);
        const delay = i === 0 ? Math.min(1800, min) : min + Math.random() * (max - min);
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        const text = cardMap.get(chosen[i]);
        if (!text || !cards.some(c => c.id === chosen[i] && c.text === text)) continue;
        const userMsgs = (typeof messages !== 'undefined' ? messages : []).filter(m => m.sender === 'user' && m.text);
        const lastUser = userMsgs[userMsgs.length - 1];
        addMessage({
          id: Date.now() + i, sender: settings.partnerName || '对方', text,
          timestamp: new Date(), status: 'received', favorited: false, note: null,
          replyTo: i === 0 && lastUser && settings.replyEnabled ? { id: lastUser.id, text: lastUser.text, sender: lastUser.sender } : null,
          image: null, type: 'normal'
        });
        if (typeof window._sendPartnerNotification === 'function') window._sendPartnerNotification(settings.partnerName || '对方', text);
        if (typeof playSound === 'function') playSound('message');
      }
      completed = true;
      const latest = readMemory();
      const currentCount = (typeof messages !== 'undefined' ? messages.length : latest.stats.lastMessageCount);
      const delta = Math.max(0, currentCount - (latest.stats.lastMessageCount || currentCount));
      latest.stats.pendingMessages += delta;
      latest.stats.lastMessageCount = currentCount;
      saveMemory(latest);
      if (latest.settings.autoUpdate && latest.stats.pendingMessages >= latest.settings.compactEvery) {
        try { await compactMemory(latest); notify('长期记忆已自动整理。', 'success'); }
        catch (e) { console.warn('[AI memory] 自动整理失败：', e); notify('本轮回复完成，但自动整理记忆失败：' + e.message, 'warning'); }
      }
    } catch (error) {
      console.error('[AI card selection]', error);
      notify('AI 本轮没有发送回复：' + (error.message || '未知错误') + '（未启用随机字卡兜底）', 'warning');
    } finally {
      hideTyping();
      window._simulateReplyInProgress = false;
    }
  }
  function renderMemory() {
    const mem = readMemory();
    const modal = $('ai-memory-modal');
    if (!modal) return;
    $('ai-memory-fixed').value = mem.fixedRules || '';
    $('ai-memory-user-mood').value = mem.state.userMood || '';
    $('ai-memory-role-mood').value = mem.state.roleMood || '';
    $('ai-memory-relationship').value = mem.state.relationship || '';
    $('ai-memory-events').value = mem.state.recentEvents || '';
    $('ai-memory-short-rounds').value = mem.settings.shortRounds;
    $('ai-memory-interval').value = mem.settings.compactEvery;
    $('ai-memory-limit').value = mem.settings.maxLongTerm;
    $('ai-memory-auto').checked = !!mem.settings.autoUpdate;
    const list = $('ai-memory-list');
    list.innerHTML = '';
    mem.longTerm.forEach((item, index) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;margin:8px 0;';
      const input = document.createElement('textarea');
      input.value = item; input.dataset.index = index;
      input.style.cssText = 'flex:1;min-height:58px;resize:vertical;border:1px solid var(--border-color);border-radius:9px;padding:8px;background:var(--primary-bg);color:var(--text-primary);font:inherit;font-size:12px;';
      const del = document.createElement('button');
      del.className = 'modal-btn modal-btn-secondary'; del.textContent = '删除'; del.dataset.delete = index;
      row.append(input, del); list.appendChild(row);
    });
    $('ai-memory-stats').textContent = '待整理消息：' + mem.stats.pendingMessages + ' 条 · 累计整理：' + mem.stats.compactedMessages + ' 条 · 最近整理：' + (mem.stats.lastCompactionAt ? new Date(mem.stats.lastCompactionAt).toLocaleString() : '尚未整理');
  }
  function saveMemoryUI() {
    const mem = readMemory();
    mem.fixedRules = $('ai-memory-fixed').value.trim();
    mem.state = {
      userMood: $('ai-memory-user-mood').value.trim(),
      roleMood: $('ai-memory-role-mood').value.trim(),
      relationship: $('ai-memory-relationship').value.trim(),
      recentEvents: $('ai-memory-events').value.trim()
    };
    mem.settings.shortRounds = Math.max(1, Math.min(50, Number($('ai-memory-short-rounds').value) || 15));
    mem.settings.compactEvery = Math.max(5, Math.min(200, Number($('ai-memory-interval').value) || 30));
    mem.settings.maxLongTerm = Math.max(1, Math.min(20, Number($('ai-memory-limit').value) || 10));
    mem.settings.autoUpdate = $('ai-memory-auto').checked;
    mem.longTerm = Array.from($('ai-memory-list').querySelectorAll('textarea')).map(x => x.value.trim()).filter(Boolean).slice(0, mem.settings.maxLongTerm);
    saveMemory(mem);
    notify('记忆设置已保存。', 'success');
    renderMemory();
  }
  function initMemoryUI() {
    if ($('ai-memory-modal')) return;
    const modal = document.createElement('div');
    modal.className = 'modal'; modal.id = 'ai-memory-modal'; modal.style.zIndex = '10040';
    modal.innerHTML = `<div class="modal-content" style="max-width:520px;max-height:88vh;overflow:auto;">
      <div class="modal-title"><i class="fas fa-brain"></i><span>AI 记忆管理</span></div>
      <div style="font-size:11px;line-height:1.6;color:var(--text-secondary);margin:-4px 0 12px;">这些内容会随真实 AI 请求一起发送。固定规则不会被自动整理覆盖；长期记忆可手动编辑或删除。</div>
      <label class="ai-config-label">固定规则 / 人设补充</label><textarea id="ai-memory-fixed" class="modal-textarea" style="min-height:90px;"></textarea>
      <div class="settings-section-title" style="margin-top:12px;">当前状态</div>
      <label class="ai-config-label">用户心情</label><input id="ai-memory-user-mood" class="modal-input" style="width:100%;box-sizing:border-box;">
      <label class="ai-config-label">角色心情</label><input id="ai-memory-role-mood" class="modal-input" style="width:100%;box-sizing:border-box;">
      <label class="ai-config-label">关系状态</label><input id="ai-memory-relationship" class="modal-input" style="width:100%;box-sizing:border-box;">
      <label class="ai-config-label">最近重要事件</label><textarea id="ai-memory-events" class="modal-textarea" style="min-height:65px;"></textarea>
      <div class="settings-section-title" style="margin-top:14px;">长期记忆 <button id="ai-memory-add" class="modal-btn modal-btn-secondary" style="float:right;padding:4px 9px;">+ 添加</button></div>
      <div id="ai-memory-list"></div>
      <div class="settings-section-title" style="margin-top:14px;">记忆规则</div>
      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
        <label style="font-size:11px;color:var(--text-secondary);">短期轮数<input id="ai-memory-short-rounds" type="number" min="1" max="50" class="modal-input" style="width:100%;box-sizing:border-box;"></label>
        <label style="font-size:11px;color:var(--text-secondary);">整理间隔<input id="ai-memory-interval" type="number" min="5" max="200" class="modal-input" style="width:100%;box-sizing:border-box;"></label>
        <label style="font-size:11px;color:var(--text-secondary);">长期上限<input id="ai-memory-limit" type="number" min="1" max="20" class="modal-input" style="width:100%;box-sizing:border-box;"></label>
      </div>
      <div class="setting-pill-row" id="ai-memory-auto-row" style="margin-top:8px;"><span class="setting-pill-label">自动整理长期记忆</span><label class="ai-switch"><input id="ai-memory-auto" type="checkbox"><span></span></label></div>
      <div id="ai-memory-stats" style="font-size:11px;line-height:1.6;color:var(--text-secondary);padding:9px;background:var(--secondary-bg);border-radius:9px;margin-top:10px;"></div>
      <div class="modal-buttons" style="flex-wrap:wrap;">
        <button class="modal-btn modal-btn-secondary" id="ai-memory-close">关闭</button>
        <button class="modal-btn modal-btn-secondary" id="ai-memory-compact">立即整理</button>
        <button class="modal-btn modal-btn-primary" id="ai-memory-save">保存记忆</button>
      </div></div>`;
    document.body.appendChild(modal);
    $('ai-memory-close').addEventListener('click', () => hideModal(modal));
    $('ai-memory-save').addEventListener('click', saveMemoryUI);
    $('ai-memory-add').addEventListener('click', () => {
      const mem = readMemory();
      if (mem.longTerm.length >= mem.settings.maxLongTerm) { notify('已达到长期记忆数量上限，请先编辑或删除。', 'warning'); return; }
      mem.longTerm.push(''); saveMemory(mem); renderMemory();
      const inputs = $('ai-memory-list').querySelectorAll('textarea'); if (inputs.length) inputs[inputs.length - 1].focus();
    });
    $('ai-memory-list').addEventListener('click', e => {
      const index = e.target.dataset.delete;
      if (index === undefined) return;
      const mem = readMemory(); mem.longTerm.splice(Number(index), 1); saveMemory(mem); renderMemory();
    });
    $('ai-memory-compact').addEventListener('click', async () => {
      saveMemoryUI();
      const button = $('ai-memory-compact'); button.disabled = true; button.textContent = '整理中…';
      try { await compactMemory(readMemory()); notify('长期记忆整理完成。', 'success'); renderMemory(); }
      catch (e) { notify('整理失败：' + e.message, 'warning'); }
      finally { button.disabled = false; button.textContent = '立即整理'; }
    });
  }
  window.openAiMemoryManager = function () { initMemoryUI(); renderMemory(); showModal($('ai-memory-modal')); };
  window.aiCardRuntime = {
    isEnabled: () => !!config().enabled,
    reply,
    compact: () => compactMemory(readMemory()),
    getMemory: readMemory
  };
  document.addEventListener('DOMContentLoaded', () => {
    const panel = $('cs-panel-chat');
    if (panel && !$('open-ai-memory')) {
      const card = document.createElement('div');
      card.className = 'cs-card'; card.style.marginTop = '12px';
      card.innerHTML = '<div class="setting-pill-row" id="open-ai-memory" onclick="window.openAiMemoryManager()"><span class="setting-pill-icon"><i class="fas fa-brain"></i></span><span class="setting-pill-label">AI 记忆管理 <span style="font-size:11px;color:var(--text-secondary);font-weight:400;">固定设定、长期记忆与情绪状态</span></span><i class="fas fa-chevron-right" style="color:var(--text-secondary);font-size:12px;"></i></div>';
      panel.appendChild(card);
    }
  });
})();
