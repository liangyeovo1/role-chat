/* Mobile viewport handling.
   Prefer Chromium's resize-content keyboard mode. The app shell follows the
   visible viewport, while the composer is anchored at bottom: 0 (no second
   keyboard-height compensation). */
(function () {
    const root = document.documentElement;
    let raf = 0;
    let settleTimers = [];
    let chatScrollTimers = [];

    function scrollChatToLatest() {
        if (!document.body || document.activeElement?.id !== 'message-input') return;
        const container = document.getElementById('chat-container');
        if (!container) return;

        // Wait for the keyboard-driven viewport resize and layout to settle,
        // then keep the newest message visible without scrolling the page.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (document.activeElement?.id !== 'message-input') return;
                const previousBehavior = container.style.scrollBehavior;
                container.style.scrollBehavior = 'auto';
                container.scrollTop = container.scrollHeight;
                requestAnimationFrame(() => {
                    container.scrollTop = container.scrollHeight;
                    container.style.scrollBehavior = previousBehavior;
                });
            });
        });
    }

    function scheduleChatBottom() {
        chatScrollTimers.forEach(clearTimeout);
        chatScrollTimers = [80, 220, 420, 650, 900].map(delay =>
            setTimeout(scrollChatToLatest, delay)
        );
        scrollChatToLatest();
    }

    function updateViewport() {
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
            raf = 0;
            const vv = window.visualViewport;
            const height = vv && vv.height > 0 ? vv.height : window.innerHeight;
            const top = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
            root.style.setProperty('--app-viewport-height', Math.max(1, height) + 'px');
            root.style.setProperty('--app-viewport-top', Math.max(0, top) + 'px');

            // interactive-widget=resizes-content resizes the layout viewport
            // with the keyboard. Never apply a second bottom-inset offset.
            root.style.setProperty('--app-keyboard-bottom-inset', '0px');

            const layoutHeight = Math.max(window.innerHeight, root.clientHeight || 0);
            const keyboardVisible = !!vv && (
                layoutHeight - vv.height > 120 ||
                window.innerHeight - vv.height > 120
            );
            if (document.body) document.body.classList.toggle('keyboard-open', keyboardVisible);
        });
    }

    function scheduleViewportUpdate() {
        settleTimers.forEach(clearTimeout);
        settleTimers = [80, 220, 420].map(delay => setTimeout(updateViewport, delay));
        updateViewport();
    }

    updateViewport();
    window.addEventListener('resize', function () {
        scheduleViewportUpdate();
        scheduleChatBottom();
    }, { passive: true });
    window.addEventListener('orientationchange', function () {
        scheduleViewportUpdate();
        scheduleChatBottom();
    }, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', function () {
            scheduleViewportUpdate();
            scheduleChatBottom();
        }, { passive: true });
        window.visualViewport.addEventListener('scroll', updateViewport, { passive: true });
    }
    document.addEventListener('focusin', function (event) {
        if (event.target && event.target.matches('textarea, input, [contenteditable="true"]')) {
            scheduleViewportUpdate();
        }
        if (event.target && event.target.id === 'message-input') {
            scheduleChatBottom();
        }
    });
    document.addEventListener('focusout', scheduleViewportUpdate);
})();