/* Keep the mobile editor inside the visual viewport. */
(() => {
  const root = document.documentElement;
  const mobile = window.matchMedia('(max-width: 768px)');
  const viewport = window.visualViewport;
  const editable = 'input:not([type]), input[type="text"], input[type="search"], input[type="number"], ' +
    'input[type="email"], input[type="url"], input[type="password"], input[type="tel"], textarea, [contenteditable="true"]';
  let normalHeight = 0;
  let previousWidth = 0;
  let keyboardOpen = false;
  let frame = 0;
  let settleUntil = 0;
  let scrollGuardActive = false;
  let scrollGesture;

  function isEditing(field = document.activeElement) {
    return Boolean(field && field.matches(editable) && !field.readOnly && !field.disabled);
  }

  function isScrollable(panel) {
    return panel.scrollHeight > panel.clientHeight + 1 && /^(auto|scroll)$/.test(getComputedStyle(panel).overflowY);
  }

  function keepFieldVisible(field) {
    // Scroll the editing panel only. scrollIntoView can also pan the WebView itself.
    for (let panel = field.parentElement; panel && panel !== document.body; panel = panel.parentElement) {
      if (!isScrollable(panel)) continue;
      const area = panel.getBoundingClientRect();
      const box = field.getBoundingClientRect();
      if (box.top < area.top + 6) panel.scrollTop -= area.top + 6 - box.top;
      else if (box.bottom > area.bottom - 6) panel.scrollTop += box.bottom - area.bottom + 6;
    }
  }

  function preventPageScroll(event, delta) {
    // While typing, native scrolling can escape a panel even when the page has overflow:hidden.
    for (let panel = event.target; panel instanceof Element && panel !== document.body; panel = panel.parentElement) {
      if (!isScrollable(panel)) continue;
      const remaining = panel.scrollHeight - panel.clientHeight - panel.scrollTop;
      if (delta > 0 ? remaining > 1 : panel.scrollTop > 1) return;
    }
    if (event.cancelable) event.preventDefault();
  }

  function startScrollGesture(event) {
    const touch = event.touches.length === 1 && event.touches[0];
    scrollGesture = touch && { x: touch.clientX, y: touch.clientY, lastY: touch.clientY };
  }

  function guardTouchScroll(event) {
    if (!scrollGesture || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const delta = scrollGesture.lastY - touch.clientY;
    scrollGesture.lastY = touch.clientY;
    if (delta && Math.abs(touch.clientY - scrollGesture.y) > Math.abs(touch.clientX - scrollGesture.x)) {
      preventPageScroll(event, delta);
    }
  }

  function guardWheelScroll(event) {
    if (!event.ctrlKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) preventPageScroll(event, event.deltaY);
  }

  function setScrollGuard(active) {
    if (active === scrollGuardActive) return;
    scrollGuardActive = active;
    if (active) {
      document.addEventListener('touchstart', startScrollGesture, { passive: true, capture: true });
      document.addEventListener('touchmove', guardTouchScroll, { passive: false, capture: true });
      document.addEventListener('wheel', guardWheelScroll, { passive: false, capture: true });
    } else {
      document.removeEventListener('touchstart', startScrollGesture, true);
      document.removeEventListener('touchmove', guardTouchScroll, true);
      document.removeEventListener('wheel', guardWheelScroll, true);
      scrollGesture = null;
    }
  }

  function sync() {
    frame = 0;
    const field = document.activeElement;
    const editing = isEditing(field);
    const zoomed = viewport && Math.abs(viewport.scale - 1) > .05;
    // Browser zoom still needs the smaller visible height, even when page gestures stay enabled.
    const height = Math.floor(viewport?.height || window.innerHeight);
    const width = root.clientWidth;
    // Keep the pre-focus height through animation and focus changes. Reset on rotation.
    if (width !== previousWidth || (!editing && !keyboardOpen)) normalHeight = height;
    normalHeight = Math.max(normalHeight, height);
    previousWidth = width;
    const loss = Math.max(normalHeight, window.innerHeight) - height;
    keyboardOpen = mobile.matches && !zoomed && (editing || keyboardOpen) && loss >= 72;
    setScrollGuard(mobile.matches && !zoomed && (editing || keyboardOpen));
    root.classList.toggle('mobile-keyboard-open', keyboardOpen);
    root.style.setProperty('--mobile-viewport-height', height + 'px');

    // pageTop includes layout scroll. On WKWebView, offsetTop can lag behind keyboard panning.
    const pageTop = viewport?.pageTop ?? viewport?.offsetTop ?? 0;
    const top = mobile.matches
      ? Math.max(0, Math.round(pageTop - Math.max(0, window.scrollY))) : 0;
    const bodyTop = mobile.matches ? Math.round(document.body.getBoundingClientRect().top) : 0;
    root.style.setProperty('--mobile-viewport-offset', top + 'px');
    root.style.setProperty('--mobile-editor-top', (top - bodyTop) + 'px');
    if (keyboardOpen && editing) keepFieldVisible(field);
    if (performance.now() < settleUntil) queue();
  }

  function queue() {
    if (!frame) frame = requestAnimationFrame(sync);
  }

  function onFocusChange() {
    if (!mobile.matches) return;
    // Keep sampling through the native keyboard animation, including focus switches between fields.
    settleUntil = performance.now() + 500;
    queue();
  }

  window.addEventListener('resize', queue);
  window.addEventListener('scroll', queue, { passive: true });
  if (viewport) {
    viewport.addEventListener('resize', queue);
    viewport.addEventListener('scroll', queue);
  }
  document.addEventListener('focusin', onFocusChange);
  document.addEventListener('focusout', onFocusChange);
  document.addEventListener('input', event => {
    if (mobile.matches && event.target instanceof Element && event.target.matches(editable)) queue();
  });
  sync();
})();
