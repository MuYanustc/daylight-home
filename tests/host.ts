// A minimal browser host for the real plugin view. Preview never reads the user's vault.
import { initial, day, mark, key, shift } from "../src/model.ts";
declare const symbols: Record<string, any>;
export const Platform = { isMobile: true, isAndroidApp: false, isMacOS: false, isIosApp: false };
export function setIcon(e: HTMLElement, name: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const [type, attrs] of symbols[name]) {
    const child = document.createElementNS(svg.namespaceURI, type);
    for (const k in attrs) child.setAttribute(k, attrs[k]);
    svg.append(child);
  }
  e.append(svg);
}
export class Notice {
  constructor(text: string) {
    const toast = document.createElement("output");
    toast.textContent = text;
    document.body.append(toast);
    setTimeout(() => toast.remove(), 2300);
  }
}
export class Modal {
  dlg = document.createElement("dialog");
  modalEl = this.dlg;
  onClose() {}
  titleEl = document.createElement("h2");
  contentEl = document.createElement("div");
  open() {
    const close = document.createElement("button");
    close.className = "close";
    close.textContent = "×";
    close.setAttribute("aria-label", "关闭");
    close.onclick = () => this.close();
    this.dlg.onclose = () => {
      this.onClose();
      this.dlg.remove();
    };
    this.dlg.append(close, this.titleEl, this.contentEl);
    document.body.append(this.dlg);
    this.dlg.showModal();
  }
  close() {
    this.dlg.close();
  }
}
export class PluginSettingTab {}
export class ItemView {
  contentEl = document.querySelector("#preview");
}
class MemoryVault {
  files = new Map<string, string>();
  folders = new Set(["Daylight"]);
  images = new Map<string, string>();
  async createFolder(path: string) {
    this.folders.add(path);
  }
  async createBinary(path: string, data: ArrayBuffer) {
    const mime = "image/" + path.split(".").pop()!.replace("jpg", "jpeg");
    const uri = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(new Blob([data], { type: mime }));
    });
    this.images.set(path, uri);
    return { path };
  }
  getResourcePath(file: { path: string }) {
    return this.images.get(file.path) || "";
  }

  on() {}
  adapter = {
    exists: async (path: string) =>
      this.folders.has(path) ||
      this.files.has(path) ||
      [...this.files.keys()].some((f) => f.startsWith(path + "/")),
    list: async (path: string) => {
      const prefix = path && path !== "/" ? path + "/" : "";
      const paths = [...this.files.keys()].filter((p) => p.startsWith(prefix));
      return {
        files: paths.filter((p) => !p.slice(prefix.length).includes("/")),
        folders: [
          ...new Set(
            paths
              .filter((p) => p.slice(prefix.length).includes("/"))
              .map((p) => prefix + p.slice(prefix.length).split("/")[0]),
          ),
        ],
      };
    },
    stat: async (path: string) => ({ mtime: 0, size: this.files.get(path)?.length }),
    read: async (path: string) => this.files.get(path),
  };
  getFileByPath(path: string) {
    return this.files.has(path) || this.images.has(path) ? { path } : null;
  }
  async create(path: string, text: string) {
    if (this.files.has(path)) throw Error("File exists");
    this.files.set(path, text);
  }
  async process(file: { path: string }, fn: (text: string) => string) {
    const text = fn(this.files.get(file.path)!);
    this.files.set(file.path, text);
    return text;
  }
}
export class Plugin {
  local = new Map();
  factory: any;
  panel: any;
  stored: any;
  registerEvent() {}
  app = {
    vault: new MemoryVault(),
    loadLocalStorage: (k: string) =>
      location.hash === "#test-sync"
        ? JSON.parse(sessionStorage.getItem(k) ?? "null")
        : this.local.get(k),
    saveLocalStorage: (k: string, v: any) =>
      location.hash === "#test-sync"
        ? sessionStorage.setItem(k, JSON.stringify(v))
        : this.local.set(k, v),
    workspace: {
      openLinkText: async (path: string) => {
        const m = new Modal();
        m.open();
        m.titleEl.textContent = path;
        const raw = this.app.vault.files.get(path) ?? "";
        const pre = document.createElement("pre");
        pre.className = "dh-md-preview";
        pre.textContent = raw.replace(/<!-- [^>]+ -->\n?/g, "");
        const download = document.createElement("button");
        download.textContent = "导出 Markdown";
        download.onclick = () => {
          let contents = raw;
          for (const [name, uri] of this.app.vault.images)
            contents = contents.replaceAll("![[" + name + "]]", "![图片](" + uri + ")");
          const a = document.createElement("a");
          a.download = path.split("/").pop()!;
          a.href = URL.createObjectURL(new Blob([contents], { type: "text/markdown;charset=utf-8" }));
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        };
        m.contentEl.append(pre, download);
      },
      onLayoutReady: (fn: any) => fn(),
      on: (name: string, fn: () => void) => window.addEventListener("mock-" + name, fn),
      getLeavesOfType: (type: string) =>
        type === "file-explorer"
          ? Array.from(document.querySelectorAll('[data-type="file-explorer"]'), (containerEl) => ({
              view: { containerEl },
            }))
          : this.panel
            ? [this.panel]
            : [],
      getLeaf: () => ({
        setViewState: async () => {
          this.panel = this.factory({});
          await this.panel.onOpen();
        },
      }),
      revealLeaf: async () => {},
    },
  };
  registerView(_name: string, fn: any) {
    this.factory = fn;
  }
  addRibbonIcon() {}
  addCommand() {}
  addSettingTab() {}
  registerInterval() {}
  registerDomEvent(el: Document, name: string, cb: any) {
    el.addEventListener(name, cb);
  }
  async loadData() {
    if (this.stored) return this.stored;
    const d = initial();
    d.settings.city = { name: "杭州 · 示例", lat: 30, lon: 120 };
    if (location.hash === "#test-sync") return d;
    for (let i = 0; i < 365; i++) {
      const k = shift(key(), -i);
      if (i === 9 || i === 13 || (i > 5 && ((i * 43 + 3) % 17 < 4 || i % 29 === 20))) continue;
      d.habits.forEach((h, j) => {
        if ((i + 3 * j) % 5 !== 2 && !(i === 0 && j === 1)) mark(d, k, h.id, 2);
      });
      const entry = day(d, k);
      entry.rounds =
        i === 0
          ? 2
          : 1 +
            Math.floor(8 * Math.pow(Math.sin(i * 4.15) * 0.28 + Math.cos(i * 0.61) * 0.27 + 0.48, 2));
      entry.ms = (entry.rounds * 25 + 12 + ((i * 17) % 25)) * 60000;
      if (i === 0) {
        entry.ms -= 25 * 60000;
        entry.rounds--;
      }
      d.days[k] = entry;
    }
    return d;
  }
  async saveData(d: any) {
    this.stored = d;
  }
}
export async function requestUrl({ url }: { url: string }) {
  const query = new URL(url).searchParams;
  return {
    json: query.has("name")
      ? { results: [{ name: query.get("name"), country: "示例", latitude: 31, longitude: 120 }] }
      : {
          current: { temperature_2m: 18, weather_code: 2, is_day: 1 },
          daily: { temperature_2m_max: [22], temperature_2m_min: [13] },
        },
  };
}
