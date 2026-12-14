import { Modal, Notice } from "obsidian";
import type Daylight from "./main.ts";
import { btn, box, el, icon, detailGesture } from "./dom.ts";
import { prepareImage } from "./memo-image.ts";
import { type Memo, validMemoPath, writeMemo, memos, annualPath, memoArchives } from "./memo-format.ts";
import { uid } from "./journal.ts";
import { key } from "./model.ts";

const DRAFT = "daylight-memo-draft";
async function ensureFolder(p: Daylight, path: string) {
  const vault = p.app.vault;
  let dir = "";
  for (const part of path.split("/").slice(0, -1)) {
    dir += (dir ? "/" : "") + part;
    if (!(await vault.adapter.exists(dir))) {
      try {
        await vault.createFolder(dir);
      } catch (err) {
        if (!(await vault.adapter.exists(dir))) throw err;
      }
    }
  }
}
async function change(p: Daylight, path: string, text: string, old?: Memo, title = "") {
  const v = p.app.vault;
  const id = old?.id ?? uid();
  if (!validMemoPath(path)) throw Error("请先设置有效的速记路径");
  const update = (raw: string) => writeMemo(raw, id, text, old, new Date(), title);
  if (!old && !(await v.adapter.exists(path))) {
    await ensureFolder(p, path);
    await v.create(path, update(""));
    return id;
  }
  const file = v.getFileByPath(path);
  if (!file) throw Error("找不到速记文件，请重新打开");
  await v.process(file, update);
  return id;
}
function excerpt(text: string) {
  return text
    .replace(/!\[\[[^\]]+\]\]/g, "[图片]")
    .replace(/\s+/g, " ")
    .trim();
}
const opened = new WeakSet<Daylight>();
export async function quickMemo(p: Daylight) {
  if (opened.has(p)) return;
  opened.add(p);
  const m = new Modal(p.app);
  const base = p.data.settings.memoPath || "00_Inbox/灵感速记.md";
  const v = p.app.vault;
  let active = true,
    saving = false,
    adding = false;
  type Located = Memo & { source: string };
  let editing: Located | undefined;
  const folder = base.includes("/") ? base.slice(0, base.lastIndexOf("/") + 1) : "";
  const archives = async () => {
    if (!validMemoPath(base)) throw Error("请先检查速记路径");
    if (folder && !(await v.adapter.exists(folder.slice(0, -1)))) return [];
    return memoArchives(base, (await v.adapter.list(folder ? folder.slice(0, -1) : "/")).files);
  };
  const viewport = window.visualViewport;
  const fit = () => {
    const h = viewport?.height ?? window.innerHeight;
    m.modalEl.style.setProperty("--dh-visible", h + "px");
    m.modalEl.style.setProperty(
      "--dh-lift",
      Math.max(0, window.innerHeight - h - (viewport?.offsetTop ?? 0)) + "px",
    );
    m.modalEl.classList.toggle("dh-compact-editor", h < 520);
  };
  viewport?.addEventListener("resize", fit);
  viewport?.addEventListener("scroll", fit);
  window.addEventListener("resize", fit);
  m.onClose = () => {
    viewport?.removeEventListener("resize", fit);
    viewport?.removeEventListener("scroll", fit);
    window.removeEventListener("resize", fit);
    active = false;
    opened.delete(p);
    p.refresh();
  };
  m.open();
  const root = m.contentEl;
  root.classList.add("dh-options", "dh-" + p.look, "dh-memo");
  m.modalEl.classList.add("dh-memo-modal", "dh-" + p.look);
  fit();
  icon(m.titleEl, "feather");
  el(m.titleEl, "span", "", "灵感速记");
  const wrap = box(root, "dh-paper");
  const title = el(wrap, "input", "dh-memo-title");
  title.placeholder = "标题（可选）";
  title.maxLength = 240;
  title.setAttribute("aria-label", "速记标题");
  title.value = p.app.loadLocalStorage(DRAFT + "-title") ?? "";
  const field = el(wrap, "textarea", "dh-capture");
  field.placeholder = "此刻有什么想法？";
  field.setAttribute("aria-label", "速记内容");
  field.value = p.app.loadLocalStorage(DRAFT) ?? "";
  const thumbs = box(wrap, "dh-attachments");
  const tools = box(wrap, "dh-paper-tools");
  const images = el(tools, "input");
  images.hidden = true;
  images.type = "file";
  images.accept = "image/png,image/jpeg,image/webp,image/gif";
  const insert = (str: string, back = 0) => {
    field.setRangeText(str, field.selectionStart, field.selectionEnd, "end");
    field.selectionStart = field.selectionEnd = field.selectionEnd - back;
    field.focus();
    field.dispatchEvent(new Event("input"));
  };
  btn(tools, "插入图片", () => images.click(), "dh-square", "image", true);
  btn(
    tools,
    "插入标签",
    () => insert((field.selectionStart ? " " : "") + "#"),
    "dh-square",
    "hash",
    true,
  );
  btn(tools, "插入双链", () => insert("[[]]", 2), "dh-square", "link-2", true);
  const hint = el(tools, "span", "dh-muted", p.look === "mac" ? "⌘ ↵" : "Ctrl ↵");
  const actions = box(tools, "dh-save-pair");
  const saveButton = btn(actions, "保存", () => void save(), "dh-primary");
  const both = btn(actions, "保存并待办", () => void save(true), "dh-soft");
  const convertMemo = (id: string, title: string, text: string) => {
    const current = p.data.todos.find((t) => t.id === id);
    const label = title.trim() || excerpt(text).slice(0, 32) || "灵感";
    p.history.saveTodo(id, {
      ...current,
      id,
      title: label,
      content: !title.trim() && text.trim() === label ? undefined : text.trim() || undefined,
      created: current?.created ?? Date.now(),
      completed: null,
    });
    return current ? "已更新原待办" : "已加入待办";
  };
  const back = box(root, "dh-memo-status");
  const status = box(root, "dh-memo-status");
  status.setAttribute("role", "status");
  const section = box(root, "dh-heading");
  el(section, "strong", "", "最近灵感");
  const all = btn(
    section,
    "查看全部",
    async () => {
      try {
        const files = await archives();
        if (!files.length) {
          status.textContent = "保存第一条灵感后即可查看文件";
          return;
        }
        const openFile = async (path: string) => {
          m.close();
          await p.app.workspace.openLinkText(path, "", true);
        };
        if (files.length === 1) return await openFile(files[0]);
        const picker = new Modal(p.app);
        picker.open();
        picker.contentEl.classList.add("dh-options", "dh-" + p.look);
        picker.titleEl.textContent = "按年份查看速记";
        for (const f of files)
          btn(
            picker.contentEl,
            f.split("/").pop()!,
            () => {
              picker.close();
              void openFile(f);
            },
            "dh-select-task",
            "file-text",
          );
      } catch {
        status.textContent = "无法打开速记，请检查文件路径";
      }
    },
    "dh-link",
    "arrow-up-right",
  );
  all.title = annualPath(base);
  const list = box(root, "dh-recent");
  const redraw = () => {
    thumbs.replaceChildren();
    for (const match of field.value.matchAll(/!\[\[([^\]]+\.(?:png|jpg|webp|gif))\]\]/gi)) {
      const attachment = v.getFileByPath(match[1]);
      if (!attachment) continue;
      const thumbnail = el(thumbs, "img");
      thumbnail.src = v.getResourcePath(attachment);
      thumbnail.alt = "已插入图片";
    }
    both.disabled = saveButton.disabled =
      !(title.value.trim() || field.value.trim()) || saving || adding;
  };
  title.oninput = () => {
    if (!editing) p.app.saveLocalStorage(DRAFT + "-title", title.value);
    redraw();
  };
  title.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      field.focus();
    }
  };
  field.oninput = () => {
    if (!editing) p.app.saveLocalStorage(DRAFT, field.value);
    status.textContent = "";
    redraw();
  };
  const attach = async (file: File) => {
    if (adding || saving) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      status.textContent = "请选择 PNG、JPEG、WebP 或 GIF 图片";
      return;
    }

    adding = true;
    redraw();
    try {
      if (!validMemoPath(base)) throw Error();
      let blob: Blob | null;
      try {
        blob = await prepareImage(p.app, file, p.look);
      } catch {
        status.textContent = "图片压缩失败，未写入附件。请缩小后再试或选择保留原图。";
        return;
      }
      if (!active || !blob) return;
      const custom = p.data.settings.attachmentPath;
      const asset =
        (custom ? custom.replace(/\/+$/, "") + "/" : folder + "附件/") +
        key().slice(0, 7) +
        "/" +
        uid() +
        "." +
        blob.type.split("/")[1].replace("jpeg", "jpg");
      await ensureFolder(p, asset);
      await v.createBinary(asset, await blob.arrayBuffer());
      if (active) insert((field.value ? "\n" : "") + "![[" + asset + "]]");
    } catch {
      status.textContent = "图片保存失败，请检查附件目录";
    } finally {
      adding = false;
      redraw();
    }
  };
  images.onchange = () => {
    if (images.files?.[0]) void attach(images.files[0]);
    images.value = "";
  };
  field.onpaste = (e) => {
    const f = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
    if (f) {
      e.preventDefault();
      void attach(f);
    }
  };
  async function save(asTodo = false) {
    if (!(title.value.trim() || field.value.trim()) || saving || adding) return;
    saving = true;
    title.readOnly = field.readOnly = true;
    redraw();
    try {
      const path = editing?.source ?? annualPath(base);
      const id = await change(p, path, field.value, editing, title.value);
      let message = "";
      if (asTodo) {
        try {
          message = convertMemo(id, title.value, field.value);
        } catch {
          message = "待办保存失败，请在最近灵感中重新转为待办";
        }
      }
      if (!editing && p.app.loadLocalStorage(DRAFT + "-title") === title.value)
        p.app.saveLocalStorage(DRAFT + "-title", "");
      if (!editing && p.app.loadLocalStorage(DRAFT) === field.value) p.app.saveLocalStorage(DRAFT, "");
      if (active) m.close();
      new Notice(
        asTodo ? "灵感已保存，" + message : editing ? "已更新灵感" : "已保存到 " + path.split("/").pop(),
      );
    } catch (err) {
      status.textContent = err instanceof Error ? err.message : "保存失败，请重试";
    } finally {
      saving = false;
      title.readOnly = field.readOnly = false;
      redraw();
    }
  }
  field.onkeydown = (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      void save();
    }
  };
  const draw = async () => {
    try {
      const recent: Located[] = [];
      for (const source of await archives()) {
        if (!active || recent.length >= 3) break;
        const entries = memos(await v.adapter.read(source)).slice(0, 3 - recent.length);
        recent.push(...entries.map((entry) => ({ ...entry, source })));
      }
      if (!active) return;
      list.replaceChildren();
      if (!recent.length) box(list, "dh-muted", "保存后，最近三条灵感会显示在这里。");
      for (const entry of recent) {
        const row = box(list, "dh-memo-row");
        const name = entry.title || excerpt(entry.text).slice(0, 32);
        const body = box(row, "dh-memo-body");
        body.setAttribute("role", "button");
        body.tabIndex = 0;
        box(body, "dh-memo-snippet", name);
        if (entry.text && (entry.title || name !== entry.text))
          box(body, "dh-entry-content", entry.text);
        detailGesture(body, p.look, () => edit());
        body.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            edit();
          }
        };
        box(
          body,
          "dh-muted",
          (entry.day === key() ? "今天" : entry.day.slice(5).replace("-", "/")) + "  " + entry.time,
        );
        const action = box(row, "dh-memo-actions");
        const menu = btn(
          row,
          "灵感操作",
          () => {
            const show = !row.classList.contains("expanded");
            for (const other of list.children) other.classList.remove("expanded");
            if (show) row.classList.add("expanded");
            for (const del of list.querySelectorAll<HTMLButtonElement>("[data-sure]")) {
              delete del.dataset.sure;
              del.textContent = "删除";
              del.setAttribute("aria-label", "删除");
            }
          },
          "dh-square",
          "ellipsis",
          true,
        );
        menu.title = "编辑、转为待办或删除";
        const edit = () => {
          if (saving || adding) return;
          if (editing) {
            status.textContent = "请先保存当前修改或返回新速记";
            return;
          }
          editing = entry;
          title.value = entry.title ?? "";
          root.scrollTop = m.modalEl.scrollTop = 0;
          field.value = entry.text;
          redraw();
          field.focus();
          hint.textContent = "编辑中";
          status.replaceChildren();
          back.replaceChildren();
          btn(
            back,
            "返回新速记",
            () => {
              editing = undefined;
              title.value = p.app.loadLocalStorage(DRAFT + "-title") ?? "";
              field.value = p.app.loadLocalStorage(DRAFT) ?? "";
              redraw();
              hint.textContent = p.look === "mac" ? "⌘ ↵" : "Ctrl ↵";
              back.replaceChildren();
              status.replaceChildren();
              field.focus();
            },
            "dh-link",
          );
          row.classList.remove("expanded");
        };
        btn(action, "编辑", edit);
        btn(action, "转为待办", () => {
          if (saving || adding || editing?.id === entry.id) return;
          status.textContent = convertMemo(entry.id, entry.title ?? "", entry.text) + "，原速记保留";
          row.classList.remove("expanded");
        });
        const remove = btn(
          action,
          "删除",
          async () => {
            if (saving || adding || editing?.id === entry.id) {
              status.textContent = "请先结束编辑";
              return;
            }
            if (!remove.dataset.sure) {
              remove.dataset.sure = "1";
              remove.textContent = "确认删除";
              remove.setAttribute("aria-label", "确认删除");
              return;
            }
            try {
              await change(p, entry.source, "", entry);
              await draw();
            } catch {
              status.textContent = "删除失败，请重新打开速记确认";
            }
          },
          "dh-danger",
        );
      }
    } catch {
      status.textContent = "无法读取最近速记，请检查文件路径";
    }
  };
  redraw();
  field.focus();
  void draw();
}
