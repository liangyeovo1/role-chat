/* Keep the app aligned to the actually visible mobile browser viewport.
   This handles Android keyboards and collapsing browser chrome (Edge/Chrome/etc.). */
(function () {
    const root = document.documentElement;
    let raf = 0;

    function updateViewport() {
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
            raf = 0;
            const vv = window.visualViewport;
            const height = vv && vv.height > 0 ? vv.height : window.innerHeight;
            const top = vv && Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0;
            // Android Edge may keep the layout viewport full-height while the
            // visual viewport is shortened by the keyboard. In that case the
            // composer must be lifted by exactly the uncovered bottom inset.
            const layoutHeight = Math.max(window.innerHeight, root.clientHeight || 0);
            const keyboardInset = vv
                ? Math.max(0, layoutHeight - (vv.height + top))
                : 0;
            root.style.setProperty('--app-viewport-height', Math.max(1, height) + 'px');
            root.style.setProperty('--app-viewport-top', Math.max(0, top) + 'px');
            root.style.setProperty('--app-keyboard-bottom-inset', keyboardInset + 'px');
            const keyboardVisible = !!vv && (
                keyboardInset > 80 ||
                layoutHeight - vv.height > 120
            );
            document.body && document.body.classList.toggle('keyboard-open', keyboardVisible);
        });
    }

    updateViewport();
    window.addEventListener('resize', updateViewport, { passive: true });
    window.addEventListener('orientationchange', function () {
        setTimeout(updateViewport, 120);
        setTimeout(updateViewport, 400);
    }, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', updateViewport, { passive: true });
        window.visualViewport.addEventListener('scroll', updateViewport, { passive: true });
    }
    document.addEventListener('focusin', function (event) {
        if (event.target && (event.target.matches('textarea, input, [contenteditable="true"]'))) {
            setTimeout(updateViewport, 80);
            setTimeout(updateViewport, 250);
        }
    });
    document.addEventListener('focusout', function () {
        setTimeout(updateViewport, 100);
        setTimeout(updateViewport, 350);
    });
})();
