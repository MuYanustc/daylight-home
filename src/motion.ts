import type { Look } from "./model.ts";

type Platform = Exclude<Look, "auto">;
const motion = {
  windows: { duration: 245, ease: "cubic-bezier(.1,.9,.2,1)", travel: 14 },
  mac: { duration: 380, ease: "cubic-bezier(.22,.78,.18,1)", travel: 100 },
  android: { duration: 320, ease: "cubic-bezier(.2,0,0,1)", travel: 10 },
};
function allowed(node: HTMLElement) {
  const doc = node.ownerDocument;
  return (
    !!node.animate &&
    !doc.body.classList.contains("reduce-motion") &&
    !doc.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}
function exit(old: HTMLElement, frames: Keyframe[], duration: number, easing = "ease-out") {
  old.setAttribute("inert", "");
  old.setAttribute("aria-hidden", "true");
  old.classList.add("dh-leaving");
  for (const a of old.getAnimations()) a.cancel();
  const a = old.animate(frames, { duration, easing, fill: "forwards" });
  a.onfinish = a.oncancel = () => old.remove();
}
const home = { opacity: 1, transform: "translate(0,0) scale(1)" };
export function moveCalendar(
  prev: HTMLElement,
  next: HTMLElement,
  from: string,
  to: string,
  look: Platform,
) {
  if (!allowed(next)) return;
  const dir = to > from ? 1 : -1;
  const { duration, ease, travel } = motion[look];
  const opt = { duration, easing: ease };
  const selected = next.querySelector<HTMLElement>('.dh-date[aria-pressed="true"]')!;
  if (from.slice(0, 7) !== to.slice(0, 7)) {
    const grid = next.querySelector<HTMLElement>(".dh-grid")!;
    const old = prev.querySelector<HTMLElement>(".dh-grid:not(.dh-leaving)")!;
    const material = look === "android";
    grid.parentElement!.append(old);
    // Keep the weekday labels stationary. On macOS both pages move as one;
    // in fade-through transitions digits disappear before the next set arrives.
    const slide = look === "mac";
    const move = (distance: number) =>
      "translateX(" + distance + "%) scale(" + (material ? 0.92 : 1) + ")";
    exit(
      old,
      [home, { opacity: slide ? 0.4 : 0, transform: move(-dir * travel) }],
      slide ? duration : duration * 0.32,
      slide ? ease : "ease-out",
    );
    grid.animate([{ opacity: slide ? 0.72 : 0, transform: move(dir * travel) }, home], {
      ...opt,
      delay: slide ? 0 : duration * 0.31,
      fill: "backwards",
    });
    next
      .querySelector("h2")!
      .animate([{ opacity: 0, transform: "translateY(" + dir * 8 + "px)" }, home], opt);
  } else {
    const before = next.querySelector<HTMLElement>('.dh-date[aria-label="' + from + '"]');
    if (before) {
      const a = before.getBoundingClientRect(),
        b = selected.getBoundingClientRect();
      // Move only the backdrop. The dates and their hit targets stay in place.
      const marker = next.ownerDocument.createElement("span");
      marker.className = "dh-date-marker";
      const layer = next.querySelector<HTMLElement>(".dh-month-viewport")!;
      const bounds = layer.getBoundingClientRect();
      Object.assign(marker.style, {
        left: b.x - bounds.x + "px",
        top: b.y - bounds.y + "px",
        width: b.width + "px",
        height: b.height + "px",
      });
      layer.prepend(marker);
      selected.animate([{ color: "var(--dh-ink)" }, { color: "var(--text-on-accent, white)" }], opt);
      selected.classList.add("dh-moving");
      const anim = marker.animate(
        [
          {
            transform:
              "translate(" +
              (a.x - b.x) +
              "px," +
              (a.y - b.y) +
              "px) scale(" +
              (look === "android" ? 0.76 : 1) +
              ")",
          },
          { transform: "translate(0,0) scale(1)" },
        ],
        opt,
      );
      anim.onfinish = anim.oncancel = () => {
        marker.remove();
        selected.classList.remove("dh-moving");
      };
    }
  }
  next
    .querySelector(".dh-summary")!
    .animate([{ opacity: 0.45, transform: "translateY(4px)" }, home], opt);
}

export function moveTimer(prev: HTMLElement, next: HTMLElement, look: Platform) {
  if (!allowed(next)) return;
  const { duration, ease } = motion[look];
  const thumb = next.querySelector<HTMLElement>(".dh-thumb")!;
  const slot = (card: HTMLElement) =>
    Array.from(card.querySelectorAll(".dh-segment button")).findIndex(
      (b) => b.getAttribute("aria-pressed") === "true",
    );
  const delta = slot(prev) - slot(next),
    dir = Math.sign(delta);
  const frames: Keyframe[] = [{ transform: "translateX(" + delta * 100 + "%)" }];
  if (look === "mac") frames.push({ transform: "translateX(" + -dir * 3.2 + "%)", offset: 0.74 });
  if (look === "android")
    frames.push({ transform: "translateX(" + delta * 40 + "%) scaleX(1.22)", offset: 0.47 });
  frames.push({ transform: "translateX(0)" });
  thumb.animate(frames, { duration, easing: look === "mac" ? "cubic-bezier(.28,.68,.44,1)" : ease });
  const face = next.querySelector<HTMLElement>(".dh-face")!;
  const old = prev.querySelector<HTMLElement>(".dh-face:not(.dh-leaving)")!;
  old.querySelector(".dh-clock")!.classList.replace("dh-clock", "dh-old-clock");
  face.parentElement!.append(old);
  const offset = (n: number) =>
    look === "mac"
      ? "translateY(" + n * 37 + "%)"
      : look === "android"
        ? "scale(.82)"
        : "translateX(" + n * 18 + "%)";
  exit(old, [home, { opacity: 0, transform: offset(dir) }], duration * 0.34);
  face.animate([{ opacity: 0, transform: offset(-dir) }, home], {
    duration: duration * 0.82,
    delay: duration * 0.32,
    easing: ease,
    fill: "backwards",
  });
  const ring = next.querySelector<SVGCircleElement>(".dh-progress")!;
  const stroke = (card: HTMLElement) =>
    card.querySelector(".dh-progress")!.getAttribute("stroke-dasharray")!;
  ring.animate([{ strokeDasharray: stroke(prev) }, { strokeDasharray: stroke(next) }], {
    duration,
    easing: ease,
  });
  next
    .querySelector(".dh-primary")!
    .animate([{ opacity: 0.7, transform: "scale(.97)" }, home], { duration, easing: ease });
}

export function tickTask(node: HTMLElement, look: Platform) {
  if (!allowed(node)) return;
  const { duration, ease } = motion[look];
  node.animate([{ transform: "scale(.75)" }, { transform: "scale(1.08)" }, home], {
    duration,
    easing: ease,
  });
}

// A top-layer preview never displaces the row under the pointer.
export function detailMotion(trigger: HTMLElement, look: Platform) {
  const win = trigger.ownerDocument.defaultView!;
  const label = trigger.firstElementChild as HTMLElement;
  const detail = trigger.querySelector<HTMLElement>(".dh-entry-content");
  const row = trigger.parentElement!;
  let delay: number | undefined, floating: HTMLElement | undefined, dismiss: AbortController | undefined;
  let fold: Animation | undefined,
    inlineHover = false;
  const state = (open: boolean) => trigger.setAttribute("aria-expanded", String(open));
  state(false);
  const leave = (immediate = false) => {
    win.clearTimeout(delay);
    dismiss?.abort();
    if (inlineHover) {
      inlineHover = false;
      trigger.classList.remove("dh-open");
      state(false);
    }
    const popup = floating;
    if (!popup) return;
    floating = undefined;
    state(false);
    trigger.classList.remove("dh-peeking");
    const opacity = win.getComputedStyle(popup).opacity;
    popup.getAnimations().forEach((a) => a.cancel());
    const remove = () => {
      if (floating !== popup) popup.remove();
    };
    if (immediate || !allowed(trigger)) return remove();
    const fade = popup.animate([{ opacity }, { opacity: 0, transform: "translateY(3px)" }], {
      duration: 110,
      easing: "ease-in",
      fill: "forwards",
    });
    fade.onfinish = fade.oncancel = remove;
  };
  const hover = () => {
    if (!detail && label.scrollWidth <= label.clientWidth) return;
    win.clearTimeout(delay);
    delay = win.setTimeout(
      () => {
        if (
          !trigger.isConnected ||
          !trigger.matches(":hover") ||
          floating ||
          trigger.classList.contains("dh-open")
        )
          return;
        if (!trigger.showPopover) {
          inlineHover = true;
          trigger.classList.add("dh-open");
          state(true);
          return;
        }
        const popup = trigger.ownerDocument.createElement("span");
        popup.className = "dh-peek dh-peek-" + look;
        popup.popover = "manual";
        popup.setAttribute("aria-hidden", "true");
        const name = trigger.ownerDocument.createElement("strong");
        name.textContent = label.textContent;
        popup.append(name);
        if (detail) {
          const copy = detail.cloneNode(true) as HTMLElement;
          popup.append(copy);
        }
        trigger.append(popup);
        popup.showPopover();
        floating = popup;
        const rect = row.getBoundingClientRect(),
          target = trigger.getBoundingClientRect();
        const w = popup.offsetWidth,
          h = popup.offsetHeight,
          gap = 12;
        const right = rect.right + gap + w <= win.innerWidth - gap,
          left = rect.left - gap - w >= gap;
        const side = right || left,
          above = target.bottom + gap + h > win.innerHeight - gap;
        const x = right
          ? rect.right + gap
          : left
            ? rect.left - gap - w
            : Math.max(gap, Math.min(target.left, win.innerWidth - w - gap));
        const y = side
          ? target.top + (target.height - h) / 2
          : above
            ? target.top - h - gap
            : target.bottom + gap;
        const dx = side ? (right ? -1 : 1) : 0,
          dy = side ? 0 : above ? 1 : -1;
        Object.assign(popup.style, {
          left: x + "px",
          top: Math.max(gap, Math.min(win.innerHeight - gap - h, y)) + "px",
          transformOrigin: side
            ? right
              ? "left center"
              : "right center"
            : above
              ? "left bottom"
              : "left top",
        });
        trigger.classList.add("dh-peeking");
        state(true);
        const events = (dismiss = new win.AbortController());
        const opts = { signal: events.signal, capture: true };
        const observer = new win.MutationObserver(() => {
          if (!trigger.isConnected || !popup.matches(":popover-open")) leave(true);
        });
        observer.observe(trigger.ownerDocument.body, { childList: true, subtree: true });
        events.signal.addEventListener("abort", () => observer.disconnect());
        win.addEventListener("scroll", () => leave(true), opts);
        win.addEventListener("resize", () => leave(true), opts);
        win.addEventListener("blur", () => leave(true), { signal: events.signal });
        win.addEventListener(
          "keydown",
          (e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              leave(true);
            }
          },
          opts,
        );
        if (!allowed(trigger)) return;
        const mac = look === "mac";
        const start = {
          opacity: 0,
          transform: "translate(" + dx * 9 + "px," + dy * 9 + "px) scale(" + (mac ? 0.935 : 1) + ")",
        };
        popup.animate(
          mac ? [start, { opacity: 1, transform: "scale(1.012)", offset: 0.68 }, home] : [start, home],
          {
            duration: mac ? 330 : 190,
            easing: mac ? "cubic-bezier(.25,.74,.28,1)" : motion.windows.ease,
          },
        );
      },
      look === "mac" ? 230 : 165,
    );
  };
  const toggle = () => {
    leave(true);
    const open = trigger.getAttribute("aria-expanded") !== "true";
    const before = trigger.getBoundingClientRect().height;
    fold?.cancel();
    detail?.getAnimations().forEach((a) => a.cancel());
    state(open);
    trigger.classList.toggle("dh-open", open);
    const after = trigger.getBoundingClientRect().height;
    if (!allowed(trigger) || before === after) return;
    const duration = open ? 315 : 215;
    if (!open) trigger.classList.add("dh-open");
    fold = trigger.animate(
      [before, after].map((h) => ({ height: h + "px", overflow: "hidden", minHeight: 0 })),
      { duration, easing: motion.android.ease },
    );
    if (!open) {
      fold.onfinish = () => trigger.classList.remove("dh-open");
      detail?.animate([home, { opacity: 0, transform: "translateY(-4px)" }], {
        duration: 125,
        fill: "forwards",
      });
    }
    if (open && detail)
      detail.animate([{ opacity: 0, transform: "translateY(-5px)" }, home], {
        duration: 205,
        delay: 65,
        fill: "backwards",
        easing: "ease-out",
      });
  };
  return { hover, leave, toggle, close: () => leave(true) };
}
