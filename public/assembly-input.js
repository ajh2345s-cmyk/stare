const assemblyInput = (() => {
    const colors = ['빨강', '노랑', '초록', '파랑', '보라', '청록', '주황', '분홍'];
    const marks = ['●', '◆', '▲', '■', '✦'];

    function node(tag, className, label) {
        const element = document.createElement(tag);
        element.className = className;
        if (tag === 'button') element.type = 'button';
        if (label) element.setAttribute('aria-label', label);
        return element;
    }

    function attachDrag(root, { enabled, pick, makeGhost, move, drop, clearPreview }) {
        let gesture = null;
        let ghost = null;
        let suppressClick = false;
        const targetAt = event => document.elementFromPoint(event.clientX, event.clientY);

        function clear() {
            if (ghost) {
                ghost.remove();
                clearPreview();
            }
            ghost = null;
            gesture = null;
        }

        root.addEventListener('click', event => {
            if (!suppressClick || !event.isTrusted || event.detail === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            suppressClick = false;
        }, true);
        root.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0) return;
            clear();
            suppressClick = false;
            if (!enabled()) return;
            const item = pick(event);
            const button = event.pointerType === 'touch' ? event.target.closest('button:not(:disabled)') : null;
            if (item || button) gesture = { item, button, id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
        });
        root.addEventListener('pointermove', event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            if (!ghost) {
                if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 8) return;
                gesture.moved = true;
                if (!gesture.item) return;
                root.setPointerCapture(event.pointerId);
                ghost = makeGhost(gesture.item);
                ghost.classList.add('assembly-drag-ghost');
                root.appendChild(ghost);
            }
            move(gesture.item, ghost, event, targetAt(event));
        });
        root.addEventListener('pointerup', event => {
            if (!gesture || gesture.id !== event.pointerId) return;
            if (ghost) {
                suppressClick = true;
                if (enabled()) drop(gesture.item, event, targetAt(event));
            } else if (gesture.button && !gesture.moved && enabled() && targetAt(event)?.closest('button') === gesture.button) {
                // A tablet can omit its native click when a tap immediately follows a drag.
                suppressClick = true;
                gesture.button.click();
            }
            clear();
        });
        root.addEventListener('pointercancel', event => {
            if (gesture?.id === event.pointerId) clear();
        });
        root.addEventListener('lostpointercapture', event => {
            if (event.target === root && gesture?.id === event.pointerId) clear();
        });
    }

    return { colors, marks, node, attachDrag };
})();
