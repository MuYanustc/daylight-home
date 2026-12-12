import { detailMotion } from "./motion.ts";
import { setIcon } from "obsidian";

export function el<K extends keyof HTMLElementTagNameMap>(
  p: HTMLElement,
  tag: K,
  cls = "",
  text?: string,
) {
  const e = p.ownerDocument.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  p.append(e);
  return e;
}
export function box(p: HTMLElement, cls: string, text?: string) {
  return el(p, "div", cls, text);
}
export function icon(p: HTMLElement, name: string, cls = "") {
  const node = el(p, "span", "dh-icon " + cls);
  node.setAttribute("aria-hidden", "true");
  setIcon(node, name);
  return node;
}
export function btn(
  p: HTMLElement,
  label: string,
  action: () => void,
  cls = "",
  symbol?: string,
  only = false,
) {
  const b = el(p, "button", "dh-btn " + cls);
  b.type = "button";
  b.setAttribute("aria-label", label);
  if (symbol) icon(b, symbol);
  if (!only) el(b, "span", "", label);
  else b.title = label;
  b.onclick = action;
  return b;
}
export function svg<K extends keyof SVGElementTagNameMap>(
  p: Element,
  name: K,
  attrs: Record<string, string | number>,
) {
  const e = p.ownerDocument.createElementNS("http://www.w3.org/2000/svg", name);
  Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, String(v)));
  p.append(e);
  return e;
}

// A layered alpine skyline; the sky and silhouettes follow the active palette.
export function landscape(p: HTMLElement) {
  const s = svg(p, "svg", {
    viewBox: "0 0 800 170",
    preserveAspectRatio: "xMaxYMid slice",
    class: "dh-art",
    "aria-hidden": "true",
  });
  for (const r of [77, 57, 35])
    svg(s, "circle", { cx: 555, cy: 80, r, fill: "#fff7d8", opacity: r === 35 ? 1 : 0.23 });
  const path = (d: string, fill: string) => svg(s, "path", { d, fill });
  path(
    "M0 143L130 107 149 112 221 83 245 91 300 72 334 83 381 62 412 81 431 78 511 114 560 107 630 74 666 61 686 66 723 42 773 61 800 44V170H0Z",
    "var(--dh-far)",
  );
  path(
    "M0 138L134 89 165 99 231 77 262 88 300 81 328 98 371 93 407 113 464 115 515 128 597 101 632 98 675 75 700 83 766 63 800 68V170H0Z",
    "var(--dh-mid)",
  );
  path(
    "M0 133Q90 122 193 135T366 126L430 127 480 135 570 127 632 115 700 99 759 85 800 73V170H0Z",
    "var(--dh-near)",
  );
  path("M0 139Q160 123 327 151T602 146L704 128 800 99V170H0Z", "var(--dh-tree)");
  for (let i = 0; i < 96; i++) {
    const x = 800 - i * 3.36,
      y = 110 + i * 0.79 - (i > 26 ? (i - 26) * 0.23 : 0);
    const h = (0.31 + 0.69 * Math.pow(0.5 + 0.5 * Math.sin(i * 73.74), 3)) * (54 - i * 0.49);
    path(
      "M" +
        x +
        " " +
        y +
        "l" +
        -h * 0.18 +
        " 0 " +
        h * 0.11 +
        " " +
        -h * 0.36 +
        " " +
        -h * 0.06 +
        " 0 " +
        h * 0.13 +
        " " +
        -h * 0.64 +
        " " +
        h * 0.13 +
        " " +
        h * 0.64 +
        " " +
        -h * 0.06 +
        " 0 " +
        h * 0.11 +
        " " +
        h * 0.36 +
        "Z",
      "var(--dh-tree)",
    );
  }
  svg(s, "path", {
    d: "M395 45q6 -1 9 4q4 -7 10 -7M427 30q4 0 6 3q2 -5 7 -5M444 52q4 0 7 3q2 -5 6 -5",
    fill: "none",
    stroke: "var(--dh-near)",
    "stroke-width": 1.8,
    "stroke-linecap": "round",
  });
}

export function detailGesture(
  button: HTMLElement,
  look: "windows" | "mac" | "android",
  edit: () => void,
) {
  let hold: number | undefined,
    pressed = false,
    touch = false,
    x = 0,
    y = 0;
  const mobile = look === "android";
  const { hover, leave, toggle, close } = detailMotion(button, look);
  const cancel = () => {
    window.clearTimeout(hold);
  };
  button.onpointerenter = (e) => {
    if (!mobile && e.pointerType === "mouse") hover();
  };
  button.onpointerleave = () => {
    cancel();
    leave();
  };
  button.onpointerdown = (e) => {
    cancel();
    pressed = false;
    touch = e.pointerType === "touch";
    if (!(mobile || touch) || e.button !== 0) return;
    x = e.clientX;
    y = e.clientY;
    hold = window.setTimeout(() => {
      if (button.isConnected) {
        pressed = true;
        close();
        edit();
      }
    }, 500);
  };
  button.onpointermove = (e) => {
    if (Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel();
  };
  button.onpointerup = button.onpointercancel = cancel;
  button.oncontextmenu = (e) => {
    if (mobile || touch) e.preventDefault();
  };
  button.onclick = (e) => {
    if (pressed && e.detail) {
      pressed = false;
      return;
    }
    if (e.detail && (mobile || touch)) toggle();
    else {
      close();
      edit();
    }
  };
}
