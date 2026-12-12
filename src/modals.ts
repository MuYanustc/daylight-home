import { Modal, Notice } from "obsidian";
import Daylight, { getJson } from "./main.ts";
import { type Habit, type Todo, type Look, fresh, icons } from "./model.ts";
import { searchCities } from "./weather.ts";
import { el, btn, box } from "./dom.ts";

function modal(p: Daylight, title: string) {
  const m = new Modal(p.app);
  m.open();
  m.titleEl.textContent = title;
  m.contentEl.classList.add("dh-options", "dh-" + p.look);
  return m;
}
export function editTodo(p: Daylight, item: Todo) {
  const m = modal(p, "编辑待办");
  const field = el(m.contentEl, "input", "dh-name");
  field.type = "text";
  field.maxLength = 240;
  field.value = item.title;
  field.setAttribute("aria-label", "待办内容");
  const row = box(m.contentEl, "dh-actions");
  const commit = (remove = false) => {
    const current = p.data.todos.find((t) => t.id === item.id);
    if (!current || current.title !== item.title) {
      new Notice("待办已在其他设备更新，请重新打开。");
    } else {
      if (!remove && !field.value.trim()) return field.focus();
      p.history.saveTodo(item.id, remove ? null : { ...current, title: field.value.trim() });
    }
    m.close();
  };
  const del = btn(
    row,
    "删除",
    () => {
      if (del.dataset.confirm) return commit(true);
      del.dataset.confirm = "true";
      del.textContent = "确认删除";
      del.setAttribute("aria-label", "确认删除");
    },
    "dh-danger dh-delete-todo",
  );
  btn(row, "取消", () => m.close());
  btn(row, "保存", () => commit(), "dh-primary");
  field.onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") {
      e.preventDefault();
      commit();
    }
  };
  field.focus();
}
export function confirmReset(p: Daylight, yes: () => void) {
  const m = modal(p, "放弃本次计时？");
  box(m.contentEl, "dh-muted", "这段时间将不计入专注。如果需要保留，请取消后点击结束并保存。");
  const row = box(m.contentEl, "dh-actions");
  btn(row, "取消", () => m.close());
  btn(
    row,
    "放弃计时",
    () => {
      yes();
      m.close();
    },
    "dh-danger",
  );
}
function confirmHabitDeletion(p: Daylight, habit: Habit, after: () => void) {
  const current = () => p.data.habits.find((h) => h.id === habit.id);
  const h = current();
  if (!h) {
    new Notice("这个习惯已被删除。");
    after();
    return;
  }
  const m = modal(p, "永久删除习惯？");
  const completedDays = () => Object.values(p.data.days).filter((d) => d.marks[habit.id] === 2).length;
  const count = completedDays();
  box(m.contentEl, "dh-delete-name", "「" + h.name + "」" + (h.archived ? "（已归档）" : ""));
  box(
    m.contentEl,
    "dh-muted",
    "将删除这个习惯和全部打卡记录（已完成 " + count + " 天）。同步后其他设备也会删除，无法撤销。",
  );
  if (!h.archived) box(m.contentEl, "dh-muted", "想保留历史记录，可以取消后选择归档。");
  const actions = box(m.contentEl, "dh-actions");
  const cancel = btn(actions, "取消", () => m.close());
  btn(
    actions,
    "确认永久删除",
    () => {
      const latest = current();
      if (
        latest &&
        (latest.name !== h.name || !!latest.archived !== !!h.archived || completedDays() !== count)
      ) {
        m.close();
        new Notice("习惯已在其他设备更新，请重新确认。");
        return;
      }
      if (latest) p.history.deleteHabit(h.id);
      m.close();
      after();
    },
    "dh-danger dh-soft",
  );
  cancel.focus();
}
export function habitEditor(p: Daylight, h?: Habit) {
  const m = modal(p, h ? "编辑习惯" : "添加习惯"),
    root = m.contentEl;
  const field = el(root, "input", "dh-name");
  field.value = h?.name ?? "";
  field.placeholder = "例如，阅读 20 分钟";
  field.maxLength = 36;
  field.setAttribute("aria-label", "习惯名称");
  let selected = h?.icon ?? icons[0];
  const choices = box(root, "dh-choices");
  const choose = () => {
    choices.replaceChildren();
    icons.forEach((ic, i) => {
      const b = btn(
        choices,
        ["阅读", "运动", "写作", "饮水", "睡眠", "步行", "音乐", "自然"][i],
        () => {
          selected = ic;
          choose();
        },
        "dh-symbol dh-i" + i,
        ic,
        true,
      );
      b.setAttribute("aria-pressed", String(ic === selected));
    });
  };
  choose();
  const actions = box(root, "dh-actions");
  if (h)
    btn(
      actions,
      "归档",
      () => {
        p.history.edit({ ...h, archived: true });
        m.close();
      },
      "dh-soft",
    );
  const save = () => {
    const name = field.value.trim();
    if (!name) {
      field.focus();
      return;
    }
    if (p.data.habits.some((x) => !x.archived && x.id !== h?.id && x.name === name)) {
      new Notice("已有同名习惯");
      return;
    }
    p.history.edit({
      id:
        h?.id ??
        "h" + Date.now().toString(36) + "-" + crypto.getRandomValues(new Uint32Array(1))[0].toString(36),
      name,
      icon: selected,
    });
    m.close();
  };
  btn(actions, "取消", () => m.close());
  btn(actions, "保存", save, "dh-primary");
  if (h) {
    const danger = box(root, "dh-delete-row");
    btn(danger, "永久删除", () => confirmHabitDeletion(p, h, () => m.close()), "dh-danger", "trash-2");
  }
  field.onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") save();
  };
  field.focus();
}
export function weatherEditor(p: Daylight, after?: () => void) {
  const m = modal(p, "天气城市"),
    root = m.contentEl,
    s = p.data.settings;
  if (s.city) {
    box(root, "dh-current", s.city.name);
    const row = box(root, "dh-actions");
    btn(row, "关闭天气", () => {
      delete s.city;
      p.cityChanged();
      p.save();
      after?.();
      m.close();
    });
    btn(
      row,
      "立即刷新",
      () => {
        void p.updateWeather(true);
        m.close();
      },
      "dh-primary",
    );
  }
  box(root, "dh-muted", "搜索会将城市名发送给 Open-Meteo。选定后，只用城市坐标查询天气。");
  const group = box(root, "dh-search"),
    field = el(group, "input", "dh-name");
  field.placeholder = "输入城市名或拼音";
  field.maxLength = 80;
  field.setAttribute("aria-label", "城市名");
  const go = btn(group, "搜索", () => void search(), "dh-primary");
  const results = box(root, "dh-results");
  async function search() {
    if (!field.value.trim() || go.disabled) return;
    go.disabled = true;
    results.textContent = "正在搜索…";
    try {
      const list = await searchCities(field.value, getJson);
      results.textContent = list.length ? "" : "未找到城市，请尝试拼音或英文。";
      for (const c of list)
        btn(
          results,
          c.name,
          () => {
            s.city = c;
            p.cityChanged();
            p.save();
            after?.();
            m.close();
          },
          "",
          "map-pin",
        );
    } catch {
      results.textContent = "暂时无法连接天气服务，请稍后重试。";
    } finally {
      go.disabled = false;
    }
  }
  field.onkeydown = (e) => {
    if (!e.isComposing && e.key === "Enter") void search();
  };
  const a = el(root, "a", "dh-source", "天气数据由 Open-Meteo 提供");
  a.href = "https://open-meteo.com/";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  if (!s.city) field.focus();
}
export function preferences(p: Daylight) {
  settings(modal(p, "主页设置").contentEl, p);
}
export function settings(root: HTMLElement, p: Daylight) {
  root.classList.add("dh-options", "dh-" + p.look);
  const s = p.data.settings;
  const row = (text: string) => {
    const r = el(root, "label", "dh-option");
    el(r, "span", "", text);
    return r;
  };
  const startup = el(row("启动时打开主页"), "input");
  startup.type = "checkbox";
  startup.checked = s.startup;
  startup.onchange = () => {
    s.startup = startup.checked;
    p.save();
  };
  const look = el(row("界面风格"), "select", "dropdown");
  for (const [v, t] of Object.entries({
    auto: "跟随系统",
    mac: "macOS",
    windows: "Windows",
    android: "Android",
  })) {
    const option = el(look, "option", "", t);
    option.value = v;
  }
  look.value = s.look;
  look.onchange = () => {
    s.look = look.value as Look;
    p.save();
  };
  for (const mode of ["focus", "break"] as const) {
    const field = el(row(mode === "focus" ? "番茄时长（分钟）" : "休息时长（分钟）"), "input");
    field.type = "number";
    field.min = "1";
    field.max = "180";
    field.value = String(s[mode]);
    field.onchange = () => {
      s[mode] = Math.max(1, Math.min(180, Math.round(Number(field.value) || s[mode])));
      field.value = String(s[mode]);
      if (!p.busy) {
        p.timer = fresh(p.timer.mode, s);
        p.persistTimer();
      }
      p.save();
    };
  }
  box(root, "dh-muted", "单次专注满 10 分钟才计入统计，暂停和休息不计入。");
  if (p.busy) box(root, "dh-muted", "修改时长会在下次计时生效。");
  const city = btn(root, "", () => weatherEditor(p, update), "dh-location", "cloud-sun");
  function update() {
    city.lastElementChild!.textContent = s.city?.name ?? "设置天气城市";
  }
  update();
  const sync = box(root, "dh-sync");
  el(sync, "strong", "", "历史同步");
  box(
    sync,
    "dh-muted",
    "计时只在本机运行。达标专注、习惯打卡和待办内容保存在库内的 Daylight 文件夹，由坚果云同步。",
  );
  const visibility = row("在文件列表中隐藏 Daylight 文件夹");
  sync.append(visibility);
  const hide = el(visibility, "input");
  hide.type = "checkbox";
  hide.checked = s.hideHistoryFolder;
  hide.onchange = () => {
    s.hideHistoryFolder = hide.checked;
    p.updateExplorer();
    p.save();
  };
  box(
    sync,
    "dh-muted",
    "仅在 Obsidian 文件列表中隐藏库根目录的 Daylight 及其全部内容，不影响历史读写和同步。",
  );
  const detail = box(sync, "dh-muted");
  detail.setAttribute("role", "status");
  const describe = () => {
    detail.textContent = p.history.failed
      ? "历史文件读写失败。已保留本机更改，将自动重试。"
      : p.history.pending
        ? "正在写入本机历史文件…"
        : p.history.count
          ? "本地已读取 " + p.history.count + " 份历史文件。"
          : "首次保存专注、习惯或待办时自动创建文件。";
  };
  describe();
  btn(
    sync,
    "重新读取本地历史文件",
    async () => {
      await p.history.reload(true);
      describe();
    },
    "dh-soft",
    "rotate-ccw",
  );
  const archived = p.data.habits.filter((h) => h.archived);
  if (archived.length) {
    box(root, "dh-muted", "已归档的习惯");
    const redraw = () => {
      root.replaceChildren();
      settings(root, p);
    };
    for (const h of archived) {
      const actions = box(root, "dh-archived");
      btn(
        actions,
        "恢复 " + h.name,
        () => {
          p.history.edit({ ...h, archived: false });
          redraw();
        },
        "dh-location",
        "archive-restore",
      );
      btn(
        actions,
        "永久删除 " + h.name,
        () => confirmHabitDeletion(p, h, redraw),
        "dh-square dh-danger",
        "trash-2",
        true,
      );
    }
  }
}
