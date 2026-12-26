/* AI settings: browser stores only the proxy URL/model, never the provider API key. */
(function () {
  const STORE_KEY = 'milk_ai_card_config_v1';
  const $ = id => document.getElementById(id);
  const read = () => { try { const c=JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); if(c.apiKey){delete c.apiKey;localStorage.setItem(STORE_KEY,JSON.stringify(c));} return c; } catch (_) { return {}; } };
  const status = (message, type) => { const el=$('ai-connection-status'); if(el){el.textContent=message;el.dataset.state=type||'info';} };
  const cleanUrl = value => String(value||'').trim().replace(/\/+$/,'');
  function renderModels(models, selected) {
    const input=$('ai-model-name'), listEl=$('ai-model-options'); if(!input||!listEl)return;
    listEl.innerHTML='';
    const list=Array.from(new Set((models||[]).filter(Boolean)));
    if(selected&&!list.includes(selected))list.unshift(selected);
    list.forEach(m=>{const o=document.createElement('option');o.value=m;listEl.appendChild(o);});
    if(selected)input.value=selected;
    else if(!input.value&&list.length)input.value=list[0];
  }
  function openPanel() {
    const c=read();
    $('ai-worker-url').value=c.workerUrl||'';
    $('ai-worker-token').value=c.accessToken||'';
    renderModels(c.models||[],c.model||'');
    $('ai-card-mode').checked=!!c.enabled;
    renderPersonaSettings();
    status(c.workerUrl?'已载入后端配置。先测试连接，再开启智能选卡。':'请先部署 Cloudflare Pages 版本，并填写以 /api 结尾的地址。');
    showModal($('ai-connection-modal'));
  }
  const PERSONA_KEY = 'milk_ai_persona_settings_v1';
  const personaFields = ['core','speaking','relationship','autonomy','extra'];
  function currentRoleName() {
    return String((typeof settings !== 'undefined' && settings.partnerName) || window.settings?.partnerName || '当前角色').trim();
  }
  function readPersonaMap() {
    try { const value=JSON.parse(localStorage.getItem(PERSONA_KEY)||'{}'); return value&&typeof value==='object'?value:{}; } catch (_) { return {}; }
  }
  function renderPersonaSettings() {
    const role=currentRoleName(), saved=readPersonaMap()[role]||{};
    const label=$('ai-persona-current'); if(label)label.textContent='当前角色：'+role;
    personaFields.forEach(key=>{const el=$('ai-persona-'+key);if(el)el.value=typeof saved[key]==='string'?saved[key]:'';});
    const state=$('ai-persona-status'); if(state){state.textContent=Object.values(saved).some(v=>String(v||'').trim())?'已载入该角色的人物设置。':'该角色尚无自定义补充，将使用原始人设与默认行为规则。';state.dataset.state='info';}
  }
  function savePersonaSettings() {
    const role=currentRoleName(), map=readPersonaMap(), value={};
    personaFields.forEach(key=>{const el=$('ai-persona-'+key);value[key]=el?el.value.trim():'';});
    map[role]=value;
    localStorage.setItem(PERSONA_KEY,JSON.stringify(map));
    const state=$('ai-persona-status');if(state){state.textContent='「'+role+'」的人物设置已保存，并会影响后续 AI 选卡。';state.dataset.state='success';}
  }
  function resetPersonaSettings() {
    const role=currentRoleName(),map=readPersonaMap();
    if(!confirm('确定清除「'+role+'」的自定义人物设置，并恢复默认吗？'))return;
    delete map[role];localStorage.setItem(PERSONA_KEY,JSON.stringify(map));renderPersonaSettings();
    const state=$('ai-persona-status');if(state)state.textContent='已恢复该角色默认设置。';
  }
  function switchTab(tab) {
    const persona=tab==='persona';
    $('ai-connection-pane').style.display=persona?'none':'block';
    $('ai-persona-pane').style.display=persona?'block':'none';
    $('ai-tab-connection').classList.toggle('active',!persona);
    $('ai-tab-persona').classList.toggle('active',persona);
    $('ai-tab-connection').setAttribute('aria-selected',String(!persona));
    $('ai-tab-persona').setAttribute('aria-selected',String(persona));
    if(persona)renderPersonaSettings();
  }
  window.switchAISettingsTab = function(tab) {
    try { switchTab(tab); }
    catch (error) { console.error('AI settings tab switch failed:', error); }
  };
  async function testConnection() {
    const url=cleanUrl($('ai-worker-url').value);
    if(!url){status('请填写后端代理地址。','error');return;}
    status('正在检查后端代理…');
    try{
      const token=$('ai-worker-token').value.trim()||read().accessToken||'';
      const r=await fetch(url+'/health',{headers:{'Accept':'application/json','Authorization':'Bearer '+token}});
      const d=await r.json();
      if(!r.ok||!d.ok)throw new Error(d.error||('HTTP '+r.status));
      if(!d.configured)throw new Error('后端已运行，但尚未配置上游 API Key、访问口令或接口地址。');
      status('后端连接成功，密钥配置正常。现在可以获取模型列表。','success');
    }catch(e){status('连接失败：'+e.message,'error');}
  }
  async function fetchModels() {
    const url=cleanUrl($('ai-worker-url').value);
    if(!url){status('请先填写后端代理地址。','error');return;}
    const btn=$('fetch-ai-models');btn.disabled=true;btn.textContent='获取中…';
    try{
      const token=$('ai-worker-token').value.trim()||read().accessToken||'';
      const r=await fetch(url+'/models',{headers:{'Accept':'application/json','Authorization':'Bearer '+token}});
      const raw=await r.text();
      let d={};
      try{d=raw?JSON.parse(raw):{};}catch(_){d={raw};}
      if(!r.ok){
        const message=(d.error&&d.error.message)||d.error||d.message||d.detail||d.raw||('HTTP '+r.status);
        const detail=d.detail&&d.detail!==message?'；详情：'+d.detail:'';
        throw new Error('HTTP '+r.status+'：'+String(message)+detail);
      }
      const models=Array.isArray(d.data)?d.data.map(x=>typeof x==='string'?x:x&&(x.id||x.name)).filter(Boolean):[];
      if(!models.length)throw new Error('服务商没有返回模型列表；请检查 Cloudflare Pages 服务端配置。');
      renderModels(models,$('ai-model-name').value);
      const c=read();c.models=models;localStorage.setItem(STORE_KEY,JSON.stringify(c));
      status('成功读取 '+models.length+' 个模型。请选择真实模型 ID。','success');
    }catch(e){status('获取模型失败：'+e.message,'error');}
    finally{btn.disabled=false;btn.textContent='获取模型列表';}
  }
  function save() {
    const old=read(), worker=cleanUrl($('ai-worker-url').value), token=$('ai-worker-token').value.trim()||old.accessToken||'', model=$('ai-model-name').value.trim();
    if(!worker||!/^https:\/\//i.test(worker)){status('请填写有效的 HTTPS 后端代理地址（Cloudflare Pages 地址需以 /api 结尾）。','error');return false;}
    if(!token){status('请填写 后端访问口令。','error');return false;}
    if(!model){status('请先选择模型 ID。','error');return false;}
    const cfg={workerUrl:worker,accessToken:token,model,models:old.models||[],enabled:$('ai-card-mode').checked};
    localStorage.setItem(STORE_KEY,JSON.stringify(cfg));
    // Remove any legacy browser-stored provider key from the previous prototype.
    if(old.apiKey){delete old.apiKey;localStorage.setItem(STORE_KEY,JSON.stringify(cfg));}
    status('已保存。API Key 不保存在浏览器中。','success');
    return true;
  }
  function initAiSettings() {
    const connectionTab=$('ai-tab-connection'), personaTab=$('ai-tab-persona');
    if (connectionTab && !connectionTab.dataset.bound) {
      connectionTab.dataset.bound='1';
      connectionTab.addEventListener('click',()=>switchTab('connection'));
    }
    if (personaTab && !personaTab.dataset.bound) {
      personaTab.dataset.bound='1';
      personaTab.addEventListener('click',()=>switchTab('persona'));
      // Delegated fallback also covers mobile taps and DOM replacement.
      personaTab.addEventListener('pointerup',e=>{e.preventDefault();switchTab('persona');});
    }
    $('open-ai-connection')?.addEventListener('click',openPanel);
    $('save-ai-persona')?.addEventListener('click',savePersonaSettings);
    $('reset-ai-persona')?.addEventListener('click',resetPersonaSettings);
    $('close-ai-connection')?.addEventListener('click',()=>hideModal($('ai-connection-modal')));
    $('test-ai-connection')?.addEventListener('click',testConnection);
    $('fetch-ai-models')?.addEventListener('click',fetchModels);
    $('save-ai-connection')?.addEventListener('click',save);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',initAiSettings,{once:true});
  else initAiSettings();
})();
