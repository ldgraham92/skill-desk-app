// The carousel owns its current index until the containing page changes.
// Only paint the selected cover, its immediate neighbors and a bounded scrubber.
(() => {
  function mount(element, options) {
    const {
      entries,
      selected,
      label,
      icon,
      cover,
      select,
      open,
      edit,
      copy,
      add,
      blocked,
      reduced,
      tone = () => '#d86937',
    } = options;
    const count = entries.length;
    const controller = new AbortController();
    const { signal } = controller;
    const root = document.createElement('section');
    root.className = 'sl-shelf';
    root.setAttribute('aria-label', 'Skill covers');
    element.replaceChildren(root);

    if (!count) {
      root.innerHTML = `<div class="sl-empty">
        <h2>Your library is empty</h2>
        <p>Add a skill to see its cover here.</p>
        <button type="button" class="sd-btn sd-strong">${icon('plus')}Add skill</button></div>`;
      root.querySelector('button').addEventListener('click', () => add(), { signal });
      return () => controller.abort();
    }

    root.setAttribute('aria-roledescription', 'carousel');
    const arrow = (step, name, glyph) =>
      count > 1
        ? `<button type="button" class="sl-arrow" data-step="${step}" aria-label="${name} skill">${icon(glyph)}</button>`
        : '';
    root.innerHTML = `
      <div class="sl-halo" aria-hidden="true"></div>
      <div class="sl-records"></div>
      <div class="sl-caption">
        ${arrow(-1, 'Previous', 'chevron-left')}
        <div class="sl-current">
          <div class="sl-title" aria-live="polite" aria-atomic="true">
            <button type="button"></button>
          </div>
          <div class="sl-actions">
            <button type="button" class="sl-copy sd-btn sd-strong"></button>
            <button type="button" class="sl-edit sd-btn">${icon('pen-line')}</button>
          </div>
        </div>
        ${arrow(1, 'Next', 'chevron-right')}
      </div>`;
    const records = root.querySelector('.sl-records');
    const title = root.querySelector('.sl-title button');
    const copyButton = root.querySelector('.sl-copy');
    const editButton = root.querySelector('.sl-edit');
    const ticks = [];
    if (count > 1) {
      const rail = document.createElement('nav');
      rail.className = 'sl-index';
      rail.setAttribute('aria-label', 'Jump to skill');
      for (let i = 0; i < Math.min(count, 17); i++) {
        const tick = document.createElement('button');
        tick.type = 'button';
        tick.appendChild(document.createElement('span'));
        ticks.push(tick);
        rail.appendChild(tick);
      }
      root.appendChild(rail);
    }

    let at = Math.max(
      0,
      entries.findIndex((entry) => entry.id === selected?.id),
    );
    let notice,
      swipe,
      skipClick = false;
    const wrap = (n) => (n + count) % count;
    const copyLabel = icon('copy') + 'Copy';
    const name = (index) => label(entries[index]);
    const unavailable = () => signal.aborted || !root.isConnected || blocked();

    function makeCover(index, moving) {
      const entry = entries[index];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sl-sleeve';
      button.dataset.index = index;
      button.style.setProperty('--sl-tone', tone(entry));
      button.innerHTML =
        '<span class="sl-ghost"></span><span class="sl-shadow"></span>' + cover(entry);
      const art = button.querySelector('.sd-cover');
      const reflection = art.cloneNode(true);
      art.classList.add('sl-print');
      reflection.classList.add('sl-reflect');
      reflection.setAttribute('aria-hidden', 'true');
      button.appendChild(reflection);
      if (moving) button.classList.add('sl-arrive');
      records.appendChild(button);
      return button;
    }

    function paint(moving) {
      const current = entries[at];
      const animate = moving && !reduced();
      root.classList.toggle('sl-still', reduced());
      root.style.setProperty('--sl-glow', tone(current));
      const refocus = records.contains(document.activeElement);
      const old = new Map();
      for (const child of Array.from(records.children)) {
        if (child.classList.contains('sl-depart')) child.remove();
        else old.set(Number(child.dataset.index), child);
      }

      // Reuse the same nodes as their roles change. An outer cover that wraps
      // around a three-item collection should re-enter at the opposite edge.
      const offsets = count === 1 ? [0] : count === 2 ? [0, at ? -1 : 1] : [-1, 0, 1];
      for (const offset of offsets) {
        const index = wrap(at + offset);
        let button = old.get(index);
        if (button && Math.abs(Number(button.dataset.offset) - offset) < 2) {
          old.delete(index);
          button.classList.remove('sl-arrive');
        } else button = makeCover(index, animate);
        button.classList.toggle('sl-main', offset === 0);
        button.classList.toggle('sl-wing', offset !== 0);
        button.dataset.offset = offset;
        button.tabIndex = offset ? -1 : 0;
        button.title = offset ? name(index) : 'Open skill details';
        button.setAttribute('aria-label', (offset ? 'Show ' : 'Open ') + name(index));
      }
      if (refocus) records.querySelector('.sl-main').focus({ preventScroll: true });
      for (const button of old.values()) {
        if (!animate) {
          button.remove();
          continue;
        }
        button.className = 'sl-sleeve sl-depart';
        button.tabIndex = -1;
        button.setAttribute('aria-hidden', 'true');
        button.addEventListener('animationend', () => button.remove(), { once: true });
      }

      clearTimeout(notice);
      copyButton.innerHTML = copyLabel;
      title.title = title.textContent = name(at);
      title.classList.toggle('sl-long', title.textContent.length > 16);
      editButton.disabled = !!current.linked;
      editButton.title = current.linked
        ? 'Edit this linked skill in its original folder.'
        : current.readOnly
          ? 'Edit a copy'
          : 'Edit skill';
      editButton.setAttribute('aria-label', editButton.title);
      if (animate)
        title.animate(
          [
            { opacity: 0.25, transform: 'translateY(4px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 170, easing: 'ease-out' },
        );

      // Never repeat a skill just to fill an empty tick. For large libraries
      // keep a small sliding window centered around the selected record.
      const first = count > ticks.length ? at - 8 : 0;
      const focusTick = ticks.includes(document.activeElement);
      ticks.forEach((tick, i) => {
        const index = wrap(first + i);
        tick.dataset.index = index;
        tick.title = name(index);
        tick.setAttribute('aria-label', name(index) + ', ' + (index + 1) + ' of ' + count);
        tick.style.opacity =
          index === at ? '1' : String(Math.max(0.25, 0.62 - Math.abs(first + i - at) * 0.05));
        if (index === at) tick.setAttribute('aria-current', 'true');
        else tick.removeAttribute('aria-current');
        tick.tabIndex = index === at ? 0 : -1;
        if (focusTick && index === at) tick.focus({ preventScroll: true });
      });
    }

    function jump(index) {
      if (unavailable() || index === at) return;
      at = index;
      paint(true);
      select(entries[at]);
    }

    root.addEventListener(
      'click',
      async (event) => {
        const button = event.target.closest('button');
        if (!button || unavailable() || (skipClick && event.detail && records.contains(button)))
          return;
        const current = entries[at];
        if (button === copyButton) {
          if ((await copy(current)) && !signal.aborted && current === entries[at]) {
            copyButton.innerHTML = icon('check') + 'Copied';
            clearTimeout(notice);
            notice = setTimeout(() => {
              copyButton.innerHTML = copyLabel;
            }, 1400);
          }
        } else if (button === editButton) edit(current);
        else if (button === title || button.classList.contains('sl-main')) open(current);
        else if (button.dataset.step) jump(wrap(at + Number(button.dataset.step)));
        else if (button.dataset.index) jump(Number(button.dataset.index));
      },
      { signal },
    );

    window.addEventListener(
      'keydown',
      (event) => {
        if (
          event.defaultPrevented ||
          event.altKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.isComposing ||
          unavailable() ||
          event.target.closest?.('input,textarea,select,[contenteditable],dialog')
        )
          return;
        switch (event.key) {
          case 'ArrowRight':
            jump(wrap(at + 1));
            break;
          case 'ArrowLeft':
            jump(wrap(at - 1));
            break;
          case 'Home':
            jump(0);
            break;
          case 'End':
            jump(count - 1);
            break;
          case 'Enter':
            if (event.repeat || event.target.closest?.('button,a,summary')) return;
            open(entries[at]);
            break;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
      },
      { capture: true, signal },
    );

    records.addEventListener('dragstart', (event) => event.preventDefault(), { signal });
    records.addEventListener(
      'pointerdown',
      (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        skipClick = false;
        swipe = event;
      },
      { signal },
    );
    records.addEventListener(
      'pointercancel',
      () => {
        swipe = null;
      },
      { signal },
    );
    records.addEventListener(
      'pointerup',
      (event) => {
        if (!swipe || event.pointerId !== swipe.pointerId) return;
        const dx = event.clientX - swipe.clientX;
        const dy = event.clientY - swipe.clientY;
        swipe = null;
        if (Math.abs(dx) > Math.max(38, Math.abs(dy))) {
          skipClick = true;
          jump(wrap(at + (dx < 0 ? 1 : -1)));
        }
      },
      { signal },
    );

    let distance = 0,
      lastWheel = 0,
      lastStep = -Infinity;
    root.addEventListener(
      'wheel',
      (event) => {
        if (count < 2 || event.ctrlKey || event.metaKey || unavailable()) return;
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        if (!delta) return;
        event.preventDefault();
        const now = performance.now();
        if (now - lastWheel > 160 || delta * distance < 0) distance = 0;
        lastWheel = now;
        if (now - lastStep < 320) return;
        distance += delta * (event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 18 : 100);
        if (Math.abs(distance) >= 45) {
          jump(wrap(at + Math.sign(distance)));
          lastStep = now;
          distance = 0;
        }
      },
      { passive: false, signal },
    );

    paint(false);
    return () => {
      controller.abort();
      clearTimeout(notice);
    };
  }

  window.SleeveCovers = { mount };
})();
