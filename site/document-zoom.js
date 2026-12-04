(() => {
  'use strict';
  window.AXDDocumentZoom = ({ viewport, canvas, onZoom, enabled = () => true, minZoom = () => 1, maxZoom = () => 4 }) => {
    let scale = null, touch, gesture, drag, zoomedOnFirstClick = false;
    const currentScale = () => Math.max(minZoom(), scale ?? 0);
    const isFitted = () => scale === null || scale <= minZoom();
    const point = (x, y) => {
      const rect = canvas.getBoundingClientRect();
      return { x: (x - rect.left) / Math.max(1, rect.width), y: (y - rect.top) / Math.max(1, rect.height) };
    };
    const center = () => {
      const rect = viewport.getBoundingClientRect();
      return { x: rect.left + viewport.clientWidth / 2, y: rect.top + viewport.clientHeight / 2 };
    };
    function zoom(value, x = center().x, y = center().y, anchor = point(x, y)) {
      if (!enabled()) return;
      const minimum = minZoom();
      const next = Math.max(minimum, Math.min(maxZoom(), value));
      scale = next <= minimum ? null : next;
      onZoom(next);
      viewport.dataset.zoomed = String(!isFitted());
      // Preserve the selected anchor, including when centered pages
      // become wider than the viewport. Page gaps scale with the document.
      const rect = canvas.getBoundingClientRect();
      viewport.scrollLeft += rect.left + anchor.x * rect.width - x;
      viewport.scrollTop += rect.top + anchor.y * rect.height - y;
    }
    // Discrete zoom keeps equal space or clipping on either side. Keep the
    // reading position vertically, without pulling the sheet toward the click.
    const zoomCentered = (value, y = center().y) => {
      const { x } = center();
      zoom(value, x, y, { ...point(x, y), x: .5 });
    };
    viewport.addEventListener('wheel', event => {
      if (!enabled() || (!event.ctrlKey && !event.metaKey)) return;
      event.preventDefault();
      event.stopPropagation();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
      zoom(currentScale() * Math.exp(-pixels * .008), event.clientX, event.clientY);
    }, { passive: false });
    const plainClick = event => enabled() && event.button === 0 &&
      !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
      !event.target?.closest?.('a');
    viewport.addEventListener('click', event => {
      if (event.detail !== 1) return;
      zoomedOnFirstClick = false;
      if (!plainClick(event) || !isFitted() || !event.target?.closest?.('.library-page img')) return;
      zoomedOnFirstClick = true;
      zoomCentered(2, event.clientY);
    });
    viewport.addEventListener('dblclick', event => {
      if (!plainClick(event)) return;
      event.preventDefault();
      // A double click that started at fit already zoomed on its first click.
      if (!zoomedOnFirstClick) zoomCentered(isFitted() ? 2 : minZoom(), event.clientY);
      zoomedOnFirstClick = false;
    });
    viewport.addEventListener('keydown', event => {
      if (!enabled() || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!['+', '=', '-', '0'].includes(event.key)) return;
      event.preventDefault();
      zoomCentered(event.key === '0' ? minZoom() : currentScale() * (event.key === '-' ? 1 / 1.25 : 1.25));
    });
    const fingers = touches => ({
      x: (touches[0].clientX + touches[1].clientX) / 2,
      y: (touches[0].clientY + touches[1].clientY) / 2,
      distance: Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY),
    });
    viewport.addEventListener('touchstart', event => {
      if (!enabled() || event.touches.length !== 2) return;
      event.preventDefault();
      const middle = fingers(event.touches);
      touch = { ...middle, scale: currentScale(), anchor: point(middle.x, middle.y) };
    }, { passive: false });
    viewport.addEventListener('touchmove', event => {
      if (!touch || event.touches.length !== 2) return;
      event.preventDefault();
      const middle = fingers(event.touches);
      zoom(touch.scale * middle.distance / Math.max(1, touch.distance), middle.x, middle.y, touch.anchor);
    }, { passive: false });
    const endTouch = event => { if (event.touches.length < 2) touch = null; };
    viewport.addEventListener('touchend', endTouch);
    viewport.addEventListener('touchcancel', () => { touch = null; });
    // Safari trackpads expose gesture events instead of Control-wheel.
    viewport.addEventListener('gesturestart', event => {
      if (!enabled()) return;
      event.preventDefault();
      if (!touch) gesture = { scale: currentScale(), anchor: point(event.clientX ?? center().x, event.clientY ?? center().y) };
    }, { passive: false });
    viewport.addEventListener('gesturechange', event => {
      if (!gesture || touch) return;
      event.preventDefault();
      zoom(gesture.scale * event.scale, event.clientX ?? center().x, event.clientY ?? center().y, gesture.anchor);
    }, { passive: false });
    viewport.addEventListener('gestureend', () => { gesture = null; });
    viewport.addEventListener('pointerdown', event => {
      if (!enabled() || event.pointerType !== 'mouse' || event.button !== 0) return;
      if (event.target?.closest('a')) return;
      viewport.focus({ preventScroll: true });
      if (isFitted()) return;
      event.preventDefault();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
      viewport.setPointerCapture(event.pointerId);
      viewport.dataset.dragging = 'true';
    });
    viewport.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      viewport.scrollLeft = drag.left + drag.x - event.clientX;
      viewport.scrollTop = drag.top + drag.y - event.clientY;
    });
    const endDrag = () => { drag = null; delete viewport.dataset.dragging; };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);
    viewport.addEventListener('lostpointercapture', endDrag);
    return {
      get scale() { return currentScale(); },
      get fitted() { return isFitted(); },
      set: zoomCentered,
      reset() {
        scale = null; touch = null; gesture = null; zoomedOnFirstClick = false; endDrag();
        viewport.dataset.zoomed = 'false';
        onZoom(currentScale());
      },
    };
  };
})();
