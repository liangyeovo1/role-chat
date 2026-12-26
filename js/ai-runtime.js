/* Strict AI card selection + editable local memory. The model never writes user-facing reply text. */
(function () {
  const CONFIG_KEY = 'milk_ai_card_config_v1';
  const MEMORY_KEY = 'milk_ai_memory_v1';
  const DEBUG_KEY = 'milk_ai_card_debug_v1';
  const $ = id => document.getElementById(id);
  function getDebugLogs() {
    try { const value = JSON.parse(localStorage.getItem(DEBUG_KEY) || '[]'); return Array.isArray(value) ? value : []; }
    catch (_) { return []; }
  }
  function saveDebugLog(entry) {
    try {
      const logs = getDebugLogs();
      logs.push({ at: new Date().toISOString(), ...entry });
      localStorage.setItem(DEBUG_KEY, JSON.stringify(logs.slice(-30)));
      if ($('ai-card-debug-list')) renderDebugLogs();
    } catch (error) { console.warn('[AI card debug] 记录保存失败：', error); }
  }
  function renderDebugLogs() {
    const box = $('ai-card-debug-list');
    if (!box) return;
    const logs = getDebugLogs().slice(-10).reverse();
    box.textContent = logs.length ? logs.map(log => {
      const when = new Date(log.at).toLocaleString();
      return [when, '用户输入：' + (log.userInput || '（无）'), '本轮意图：' + (log.intent || '未返回'), '检索字卡：' + (log.availableCount ?? '未知') + ' 张', '重点考察：' + (log.consideredCardIds || []).join(', '), '模型返回：' + (log.modelCardIds || []).join(', '), '最终选中：' + (log.selectedCards || []).join('；'), '引用：' + (log.quoteText || '未引用'), '说明：' + (log.note || '无')].join('\n');
    }).join('\n\n────────────\n\n') : '还没有调试记录。完成几轮 AI 回复后，这里会显示选卡过程。';
  }
  function currentUserBatch() {
    const source = (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
    let start = source.length - 1;
    while (start >= 0 && source[start].sender === 'user') start--;
    return source.slice(start + 1).filter(m => m.sender === 'user' && String(m.text || '').trim());
  }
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
  function activePersona() {
    const pool = Array.isArray(partnerPersonas) ? partnerPersonas : [];
    const name = String((typeof settings !== 'undefined' && settings.partnerName) || '').trim();
    const found = pool.find(item => item && String(item.name || '').trim() === name);
    if (!found) return null;
    // Pass the selected persona's existing fields through without inventing or rewriting its profile.
    try { return JSON.parse(JSON.stringify(found)); } catch (_) { return { name: found.name || name }; }
  }
  function editablePersonaSettings() {
    const role = String((typeof settings !== 'undefined' && settings.partnerName) || '').trim();
    try {
      const all = JSON.parse(localStorage.getItem('milk_ai_persona_settings_v1') || '{}');
      const value = all && role && all[role] && typeof all[role] === 'object' ? all[role] : {};
      return Object.fromEntries(['core','speaking','relationship','autonomy','extra'].map(key => [key, String(value[key] || '').trim()]).filter(([, value]) => value));
    } catch (_) { return {}; }
  }
  function recentUserMessages(limit) {
    const source = (typeof messages !== 'undefined' && Array.isArray(messages)) ? messages : [];
    return source.filter(m => m.sender === 'user' && String(m.text || '').trim())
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
    if (!url) throw new Error('尚未填写后端代理地址。');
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
      const selectionTemperature = Math.max(0.1, Math.min(1.2, Number(settings.aiCardTemperature ?? 0.7) || 0.7));
      const divergence = Math.max(0, Math.min(100, Number(settings.aiCardDivergence ?? 50)));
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
        '你不是客服，也不是顺从用户的应答器。你负责模拟一个有稳定人格、独立判断、情绪连续性和关系立场的真实角色，并且只能通过挑选现有字卡来表达。',
        '先读 active_persona、editable_persona_settings 和 fixed_rules。角色设定是行为依据：保持其性格、价值观、说话习惯、关系态度和边界；不得把角色变成一味讨好、附和、道歉或哄人的工具。没有提供的人设细节不得自行伪造。',
        '每轮选卡前，先在内部判断：角色此刻的情绪是什么、他对用户这句话真实的看法是什么、他想推进/回避/反驳/调侃/追问/表达什么。允许角色不同意用户、吐槽、嘴硬、转移话题、主动表达自己的需求或观点；也允许沉默。不要把这份内部判断写成新台词或输出。',
        '用户说什么不等于角色应该重复什么。严禁把用户原句、近义复述或标签式复述当作回应，例如用户说“好冷漠”就回“很冷淡”。除非某张字卡在语境中确实是角色有意引用/反问，否则排除只是复述用户内容的卡。',
        '不要默认顺着用户的判断。用户抱怨、调侃或质疑时，结合角色人格判断他会认同、反驳、嘴硬、觉得好笑、感到不耐烦还是认真回应；不要每次都选道歉和安慰。',
        '思维发散度设置为 ' + divergence + '/100。' + (divergence <= 20 ? '优先直接回应用户最新一句，只检索最贴近当前话题的表达；除非有明确承接关系，否则不跨话题联想。' : divergence <= 45 ? '以直接回应和具体承接为主，允许少量跨分类寻找不同表达，但每张卡都必须有清楚的语境联系。' : divergence <= 70 ? '适度扩大联想，可考虑不同分类、互动功能和间接表达；先确认与当前话题的联系，不可仅凭情绪相似选卡。' : '较广泛探索不同分类、互动功能和间接表达方式，允许更有创意的联想路径；但最终每张卡仍须能具体回应或自然承接当前对话，绝不允许跳题或仅凭气氛相似选卡。') ,
        '字卡库是表达素材库，但选卡必须先满足当前对话相关性。先理解用户最新一句的字面意思、语气和交际目的，再结合上一轮角色说过什么，判断这句话是在称呼、提问、解释、追问、回应、调侃还是表达情绪。优先选择能直接回应当前这句话、并且接得上上一轮对话的字卡。跨类别联想只用于寻找不同表达方式，不能把“情绪相似”“气氛相似”当成相关；不能仅凭一个关键词就选卡。',
        '选卡采用严格递进策略：第一优先级是回应用户最新一句；第二优先级是承接上一轮角色与用户之间的具体话题；第三优先级才是寻找能自然延续当前互动的间接表达。每张候选卡都必须能说明它与“用户最新一句”或“上一轮对话”的明确联系。若只能解释为气氛相似、情绪相似或勉强能放进场景，就必须排除。宁可少发或不发，也不要用无关字卡填补空白。',
        '判断时要看整段对话，但不能因此忽略用户最后一句。尤其当用户是在追问角色刚才说过的话时，必须先回应这个追问或解释前一句，不能突然切换到别的情绪或话题。只有当上下文确实支持时，才回应潜台词；不得把普通称呼误判成命令、挑衅或要求，也不得把简单疑问误判成不耐烦或争执。',
        '必须检查 recent_assistant_replies 和 recent_user_messages：避免重复相同字卡、同义句、相同对话功能，也避免照抄用户刚说的话。用户指出重复或人机感时，应选择真正回应这个反馈且符合角色个性的卡，不要机械地回“我错了”“哄哄你”。',
        '情绪必须有变化和连续性。结合 current_state.roleMood、近期互动和角色设定判断，不要每轮都把角色重置成温柔、平静、体贴；可以表现出得意、烦躁、吃醋、尴尬、无奈、兴奋、冷淡、认真等不同态度，但不能无依据地强行戏剧化。',
        '角色要有主动性：如果对话自然允许，可以选择表达角色自身想法、提出问题、分享当前关注点或主动推进互动的字卡；但不能为了主动而生硬插入无关话题。',
        '不要为了显得有情绪而每句都撒娇、毒舌、吃醋或说情话。克制、自然、符合角色比夸张更重要。短句、长句均可，不必凑满数量。',
        '本轮按用户设置的条数概率抽取，目标回复条数为 ' + targetCount + ' 条（最大上限 ' + maxCount + ' 条）。尽量贴近目标，但上下文不适合时可以少发；绝不能超过目标数。多条必须是自然连续的不同表达，不能堆叠同义句。',
        '绝对禁止创作、改写、润色、拼接、续写或引用字卡库之外的任何回复文本。最终只能返回字卡 ID；每个 ID 必须来自本次 available_cards。',
        '引用用户消息不是每轮必做动作。只有 quote_allowed 为 true 且某条 quote_candidates 确实值得单独回应、澄清或反驳时，才返回其 id；否则 quote_message_id 必须为 null。若本轮只有一条用户消息，或最近几轮已经引用过，后台会禁止引用。不要为了引用而引用。',
        '请额外返回简短的 intent_summary（概括用户最新一轮的交际目的，不超过40字）、selection_note（简短说明选卡与上下文的对应关系，不超过60字）和 considered_card_ids（本轮实际重点考虑过的候选字卡 ID，最多12个，只能来自 available_cards），不得输出思维链。',
        '只返回 JSON，格式：{"card_ids":["card_x"],"repeat_ids":[],"considered_card_ids":[],"quote_message_id":null,"intent_summary":"","selection_note":"","state":{"userMood":"","roleMood":"","relationship":"","recentEvents":""}}。repeat_ids 只能包含本次 card_ids 中确实需要重复使用的 ID。considered_card_ids 只能包含 available_cards 中的 ID。quote_message_id 只能是 quote_candidates 中的 id，否则必须为 null。',
        '不要把玩笑、质疑或技术讨论误判成需要安慰；当前明确意图和角色自身立场优先于泛化的人设套路。',
        '固定规则、角色设定、长期记忆、近期上下文有冲突时，用户明确提出的当前要求优先；除此之外保持角色人格稳定。'
      ].join('\\n');
      const userBatch = currentUserBatch();
      const recentQuotedReplies = (typeof messages !== 'undefined' ? messages : []).filter(m => m.sender !== 'user').slice(-3).filter(m => m.replyTo);
      const quoteAllowed = !!settings.replyEnabled && userBatch.length >= 2 && recentQuotedReplies.length === 0;
      const quoteCandidates = quoteAllowed ? userBatch.map(m => ({ id: m.id, text: String(m.text || '').slice(0, 500) })) : [];
      const payload = {
        partner: settings.partnerName || '角色',
        active_persona: activePersona(),
        editable_persona_settings: editablePersonaSettings(),
        fixed_rules: mem.fixedRules,
        long_term_memory: mem.longTerm,
        current_state: mem.state,
        daily_life: dailyStatus(),
        conversation: recentContext(mem.settings.shortRounds),
        recent_assistant_replies: recentAssistantReplies(8),
        recent_user_messages: recentUserMessages(8),
        quote_candidates: quoteCandidates,
        quote_allowed: quoteAllowed,
        target_reply_count: targetCount,
        available_cards: cards
      };
      showTyping();
      const cardMap = new Map(cards.map(c => [c.id, c.text]));
      const recentReplyTexts = new Set(recentAssistantReplies(8));
      const selectCards = result => {
        if (!result || !Array.isArray(result.card_ids)) return [];
        const deliberateRepeats = new Set(Array.isArray(result.repeat_ids) ? result.repeat_ids : []);
        const selected = [];
        for (const id of result.card_ids) {
          if (typeof id !== 'string' || !cardMap.has(id) || selected.includes(id) || selected.length >= targetCount) continue;
          const text = cardMap.get(id);
          // Recent exact repeats are allowed only when the model explains them as intentional.
          if (recentReplyTexts.has(text) && !deliberateRepeats.has(id)) continue;
          selected.push(id);
        }
        return selected;
      };
      let raw = await callModel([{ role: 'system', content: system }, { role: 'user', content: JSON.stringify(payload) }], 900, selectionTemperature);
      let result = parseJson(raw);
      let chosen = selectCards(result);
      // One deliberate second pass prevents an overly cautious first pass from turning into silence.
      // It still selects only IDs from the same enabled card pool; no new text can be generated.
      if (!chosen.length) {
        const retrySystem = system + '\\n\\n第二轮只重新检查是否漏掉了真正相关的字卡，不得降低相关性标准，不得为了避免沉默而硬选。请先确认用户最新一句的真实意思，并优先承接上一轮角色说过的话；每张卡都必须与当前话题有明确、具体的联系。跨分类只是扩大检索范围，不代表允许跳题。若没有直接回应或自然承接当前对话的卡，继续返回空数组。仍然只能返回现有字卡 ID，绝不可创作台词。\\n\\n当前对话检验示例：如果用户只是亲昵称呼角色，不能选把它当成命令的卡；如果用户追问角色刚才说的某句话，不能选一条与解释、回应或承接无关的情绪卡。';
        raw = await callModel([
          { role: 'system', content: retrySystem },
          { role: 'user', content: JSON.stringify({ ...payload, retry_reason: '首轮未选出有效字卡。请扩大语义和互动功能联想范围，不要仅按关键词匹配。' }) }
        ], 900, selectionTemperature);
        result = parseJson(raw);
        chosen = selectCards(result);
      }
      if (Array.isArray(result.card_ids)) updateState(result.state);
      const quoteId = quoteAllowed && quoteCandidates.some(item => String(item.id) === String(result.quote_message_id)) ? result.quote_message_id : null;
      const quoteMessage = quoteId === null ? null : userBatch.find(item => String(item.id) === String(quoteId));
      saveDebugLog({
        userInput: userBatch.map(m => String(m.text || '')).join('\n').slice(0, 1600),
        intent: String(result.intent_summary || '').slice(0, 80),
        availableCount: cards.length,
        modelCardIds: Array.isArray(result.card_ids) ? result.card_ids.slice(0, 10) : [],
        consideredCardIds: Array.isArray(result.considered_card_ids) ? result.considered_card_ids.filter(id => cardMap.has(id)).slice(0, 12) : [],
        selectedCards: chosen.map(id => cardMap.get(id)).filter(Boolean).slice(0, 10),
        quoteText: quoteMessage ? String(quoteMessage.text || '').slice(0, 300) : '',
        note: String(result.selection_note || '').slice(0, 120) || (!chosen.length ? '未找到通过校验的相关字卡' : '')
      });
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
        notify('经过两轮扩展检索，仍没有找到自然合适的现有字卡，因此本轮没有发送。', 'info');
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
          replyTo: i === 0 && quoteMessage ? { id: quoteMessage.id, text: quoteMessage.text, sender: quoteMessage.sender } : null,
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
      saveDebugLog({ userInput: currentUserBatch().map(m => String(m.text || '')).join('\n').slice(0, 1600), note: '本轮处理失败：' + (error.message || '未知错误') });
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
    renderDebugLogs();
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
      <div class="settings-section-title" style="margin-top:14px;">选卡过程调试记录 <button id="ai-card-debug-clear" class="modal-btn modal-btn-secondary" style="float:right;padding:4px 9px;">清空</button></div>
      <pre id="ai-card-debug-list" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:230px;overflow:auto;font-family:inherit;font-size:11px;line-height:1.6;color:var(--text-secondary);padding:10px;background:var(--secondary-bg);border-radius:9px;"></pre>
      <div class="modal-buttons" style="flex-wrap:wrap;">
        <button class="modal-btn modal-btn-secondary" id="ai-memory-close">关闭</button>
        <button class="modal-btn modal-btn-secondary" id="ai-memory-compact">立即整理</button>
        <button class="modal-btn modal-btn-primary" id="ai-memory-save">保存记忆</button>
      </div></div>`;
    document.body.appendChild(modal);
    $('ai-memory-close').addEventListener('click', () => hideModal(modal));
    $('ai-memory-save').addEventListener('click', saveMemoryUI);
    $('ai-card-debug-clear').addEventListener('click', () => { localStorage.removeItem(DEBUG_KEY); renderDebugLogs(); notify('选卡调试记录已清空。', 'success'); });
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
    getMemory: readMemory,
    getDebugLogs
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
