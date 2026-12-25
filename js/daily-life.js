/* Role daily-life prototype: persistent preferences + time-based status preview. */
(function () {
    const defaults = {
        dailyLifeEnabled: false,
        dailyLifeVisible: true,
        dailyLifeMoodEnabled: true,
        dailyLifeEventsEnabled: true,
        dailyLifeShareEnabled: false,
        dailyLifeRoutine: 'standard'
    };
    const moods = ['心情不错', '平静', '有些烦躁', '略感疲惫', '心情愉快', '想独处一会儿'];
    const events = [
        '今天碰到了一件有点意思的小事',
        '今天有件事情进展得比预想顺利',
        '今天遇到一个让人不太愉快的小插曲',
        '今天发现了一样自己感兴趣的东西',
        '今天的安排比平时稍微忙了一些',
        '今天暂时没什么特别的事，过得比较平常',
        '今天有件小事一直记在心上'
    ];
    const schedules = {
        standard: [[7,'休息中'],[9,'刚起床'],[12,'忙碌中'],[14,'午间休息'],[18,'忙碌中'],[22,'自由时间'],[24,'准备休息']],
        student: [[7,'休息中'],[8,'准备出门'],[12,'上课 / 学习中'],[14,'午间休息'],[18,'学习中'],[22,'自由时间'],[24,'准备休息']],
        worker: [[7,'休息中'],[9,'通勤 / 准备工作'],[12,'工作中'],[14,'午间休息'],[18,'工作中'],[23,'自由时间'],[24,'准备休息']],
        nightowl: [[5,'准备休息'],[12,'刚起床'],[16,'自由时间'],[22,'忙自己的事情'],[24,'夜间活动中']],
        '自由作息': [[6,'休息中'],[11,'刚起床'],[15,'自由时间'],[19,'忙自己的事情'],[23,'夜间活动中'],[24,'准备休息']]
    };
    function daySeed(suffix) {
        const d = new Date();
        const key = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + '-' + suffix;
        let h = 2166136261;
        for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
        return (h >>> 0) / 4294967295;
    }
    function currentActivity() {
        const routine = settings.dailyLifeRoutine || 'standard';
        const hour = new Date().getHours();
        const rows = schedules[routine] || schedules.standard;
        for (const row of rows) if (hour < row[0]) return row[1];
        return '休息中';
    }
    function currentMood() {
        return moods[Math.floor(daySeed('mood') * moods.length)];
    }
    function currentEvent() {
        return events[Math.floor(daySeed('event') * events.length)];
    }
    function updateView() {
        const activity = currentActivity();
        const mood = settings.dailyLifeMoodEnabled === false ? '心情状态未启用' : currentMood();
        const event = settings.dailyLifeEventsEnabled === false ? '今日生活小事已关闭' : currentEvent();
        const current = document.getElementById('daily-life-current');
        const moodEl = document.getElementById('daily-life-mood');
        const eventEl = document.getElementById('daily-life-event');
        if (current) current.textContent = settings.dailyLifeEnabled ? activity : '日常状态暂未启用';
        if (moodEl) moodEl.textContent = settings.dailyLifeEnabled ? mood : '开启后会根据作息显示状态';
        if (eventEl) eventEl.textContent = settings.dailyLifeEnabled ? (settings.dailyLifeEventsEnabled === false ? event : '今日小事 · ' + event) : '开启后可生成角色当天的生活小事';
        const headerStatus = document.getElementById('partner-daily-status');
        if (headerStatus) {
            headerStatus.textContent = settings.dailyLifeEnabled && settings.dailyLifeVisible !== false ? ' · ' + activity : '';
            headerStatus.style.display = settings.dailyLifeEnabled && settings.dailyLifeVisible !== false ? 'inline' : 'none';
        }
        const preview = document.getElementById('daily-life-preview');
        if (preview) preview.style.opacity = settings.dailyLifeEnabled ? '1' : '.7';
    }
    function setToggle(id, key) {
        const row = document.getElementById(id);
        if (!row) return;
        row.classList.toggle('active', !!settings[key]);
        row.addEventListener('click', () => {
            settings[key] = !settings[key];
            row.classList.toggle('active', !!settings[key]);
            if (typeof throttledSaveData === 'function') throttledSaveData();
            updateView();
        });
    }
    function init() {
        if (typeof settings === 'undefined' || !settings || !Object.keys(settings).length) {
            setTimeout(init, 250);
            return;
        }
        Object.keys(defaults).forEach(k => {
            if (settings[k] === undefined) settings[k] = defaults[k];
        });
        const header = document.getElementById('partner-status');
        if (header && !document.getElementById('partner-daily-status')) {
            const tag = document.createElement('span');
            tag.id = 'partner-daily-status';
            tag.style.cssText = 'font-size:10px;color:var(--text-secondary);margin-left:3px;';
            header.appendChild(tag);
        }
        const card = document.getElementById('daily-life-settings');
        const modal = document.getElementById('daily-life-modal');
        if (card && modal) card.addEventListener('click', () => {
            ['daily-life-enabled-row','daily-life-visible-row','daily-life-mood-row','daily-life-events-row','daily-life-share-row'].forEach((id, i) => {
                const keys = ['dailyLifeEnabled','dailyLifeVisible','dailyLifeMoodEnabled','dailyLifeEventsEnabled','dailyLifeShareEnabled'];
                const row = document.getElementById(id);
                if (row) row.classList.toggle('active', !!settings[keys[i]]);
            });
            const select = document.getElementById('daily-life-routine');
            if (select) select.value = settings.dailyLifeRoutine || 'standard';
            updateView();
            // Open this panel independently so another modal's stacking/animation
            // state cannot leave only the dark backdrop visible on mobile browsers.
            modal.style.display = 'flex';
            modal.style.visibility = 'visible';
            modal.style.opacity = '1';
            modal.style.zIndex = '10030';
            const content = modal.querySelector('.modal-content');
            if (content) {
                content.style.display = 'flex';
                content.style.visibility = 'visible';
                content.style.opacity = '1';
                content.style.transform = 'translateY(0) scale(1)';
            }
        });
        setToggle('daily-life-enabled-row', 'dailyLifeEnabled');
        setToggle('daily-life-visible-row', 'dailyLifeVisible');
        setToggle('daily-life-mood-row', 'dailyLifeMoodEnabled');
        setToggle('daily-life-events-row', 'dailyLifeEventsEnabled');
        setToggle('daily-life-share-row', 'dailyLifeShareEnabled');
        const select = document.getElementById('daily-life-routine');
        if (select) select.addEventListener('change', e => {
            settings.dailyLifeRoutine = e.target.value;
            if (typeof throttledSaveData === 'function') throttledSaveData();
            updateView();
        });
        const close = document.getElementById('daily-life-close');
        function closeDailyLifeModal() {
            modal.style.display = 'none';
            modal.style.visibility = 'hidden';
            modal.style.opacity = '0';
        }
        if (close) close.addEventListener('click', closeDailyLifeModal);
        if (modal) modal.addEventListener('click', e => {
            if (e.target === modal) closeDailyLifeModal();
        });
        const refresh = document.getElementById('daily-life-refresh');
        if (refresh) refresh.addEventListener('click', updateView);
        updateView();
        setInterval(updateView, 60000);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else setTimeout(init, 0);
})();