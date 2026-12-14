import { annualPath, validMemoPath, validAttachmentPath } from "./memo-format.ts";
import { Modal, Notice } from "obsidian";
import Daylight, { getJson } from "./main.ts";
import {
  type Habit,
  type Todo,
  type Look,
  type Timer,
  fresh,
  icons,
  duration,
  elapsed,
  key,
  date,
  pad,
  taskTime,
  reminderText,
  visibleTodos,
} from "./model.ts";
import { uid } from "./journal.ts";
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
  field.setAttribute("aria-label", "待办标题");
  field.placeholder = "待办标题";
  const content = el(m.contentEl, "textarea", "dh-body-input");
  content.setAttribute("aria-label", "待办内容");
  content.placeholder = "补充内容（可选）";
  content.value = item.content ?? "";
  let remindAt = item.remindAt;
  if (!item.completed) {
    const update = () => {
      bell.lastElementChild!.textContent = remindAt ? reminderText(remindAt) : "设置提醒";
    };
    const bell = btn(
      m.contentEl,
      "设置提醒",
      () =>
        pickReminder(p, remindAt, (t) => {
          remindAt = t;
          update();
        }),
      "dh-soft",
      "bell",
    );
    update();
  }
  const row = box(m.contentEl, "dh-actions");
  const commit = (remove = false) => {
    const current = p.data.todos.find((t) => t.id === item.id);
    if (
      !current ||
      current.title !== item.title ||
      current.content !== item.content ||
      current.remindAt !== item.remindAt ||
      current.completed !== item.completed
    ) {
      new Notice("待办已在其他设备更新，请重新打开。");
    } else {
      if (!remove && !field.value.trim()) return field.focus();
      if (remove && p.busy && p.timer.mode !== "break" && p.timer.taskId === item.id) {
        m.close();
        confirmSwitch(p, "删除待办并结束专注？", () => {
          const latest = p.data.todos.find((t) => t.id === current.id);
          if (
            !latest ||
            latest.title !== item.title ||
            latest.content !== item.content ||
            latest.remindAt !== item.remindAt ||
            latest.completed !== item.completed
          ) {
            new Notice("待办已变更，请重新打开。");
            return;
          }
          p.stop();
          p.history.saveTodo(current.id, null);
        });
        return;
      }
      p.history.saveTodo(
        item.id,
        remove
          ? null
          : {
              ...current,
              title: field.value.trim(),
              content: content.value.trim() || undefined,
              remindAt,
            },
      );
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
async function confirmHabitDeletion(p: Daylight, habit: Habit, after: () => void) {
  const release = await p.fullHistory();
  const current = () => p.data.habits.find((h) => h.id === habit.id);
  const h = current();
  if (!h) {
    release();
    new Notice("这个习惯已被删除。");
    after();
    return;
  }
  const m = modal(p, "永久删除习惯？");
  m.onClose = release;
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
        p.timer = { ...fresh(p.timer.mode, s), taskId: p.timer.taskId };
        p.persistTimer();
      }
      p.save();
    };
  }
  box(root, "dh-muted", "单次专注满 10 分钟才计入统计，暂停和休息不计入。");
  if (p.busy) box(root, "dh-muted", "修改时长会在下次计时生效。");
  const defaultMode = el(row("默认计时模式"), "select", "dropdown");
  el(defaultMode, "option", "", "番茄钟").value = "focus";
  el(defaultMode, "option", "", "正计时").value = "free";
  defaultMode.value = s.defaultMode ?? "focus";
  defaultMode.onchange = () => {
    s.defaultMode = defaultMode.value as "focus" | "free";
    p.save();
  };
  const autoBreak = el(row("番茄完成后自动开始休息"), "input");
  autoBreak.type = "checkbox";
  autoBreak.checked = !!s.autoBreak;
  autoBreak.onchange = () => {
    s.autoBreak = autoBreak.checked;
    p.save();
  };
  box(root, "dh-muted", "只在番茄倒计时正常走完时自动开始；提前结束或重置不会自动开始。");
  const autoNext = el(row("休息结束后自动开始下一轮"), "input");
  autoNext.type = "checkbox";
  autoNext.checked = !!s.autoNext;
  autoNext.onchange = () => {
    s.autoNext = autoNext.checked;
    p.save();
  };
  box(root, "dh-muted", "只在休息倒计时正常走完时自动开始；跳过休息不会自动开始。");
  const cleanup = el(row("待办清理时间（点）"), "input");
  cleanup.type = "number";
  cleanup.min = "0";
  cleanup.max = "23";
  cleanup.value = String(s.cleanupHour ?? 6);
  cleanup.onchange = () => {
    const hour = Math.round(Number(cleanup.value));
    s.cleanupHour = Number.isFinite(hour) ? Math.max(0, Math.min(23, hour)) : (s.cleanupHour ?? 6);
    cleanup.value = String(s.cleanupHour);
    p.save();
  };
  box(
    root,
    "dh-muted",
    "每天到达该时刻后，之前完成的待办移出首页；凌晨完成的保留到该时刻；未完成不受影响。",
  );
  const interval = el(row("计时进度保存间隔"), "select", "dropdown");
  for (const seconds of [5, 15, 30, 60, 120, 300]) {
    const label = seconds < 60 ? seconds + " 秒" : seconds / 60 + " 分钟";
    el(interval, "option", "", label).value = String(seconds);
  }
  interval.value = String(s.checkpointSeconds);
  interval.onchange = () => {
    s.checkpointSeconds = Number(interval.value);
    p.save();
  };
  box(root, "dh-muted", "进度只保存在本机。意外退出后，按最后保存的进度结算。");
  const chime = el(row("应用内通知提示音"), "input");
  chime.type = "checkbox";
  chime.checked = !!s.chime;
  chime.onchange = () => {
    s.chime = chime.checked;
    if (s.chime) p.alerts.tone();
    p.save();
  };
  box(root, "dh-muted", "提醒只在应用内显示。回到前台时会汇总错过的待办。");
  const path = el(row("速记基础文件名"), "input", "dh-memo-path");
  path.type = "text";
  path.value = s.memoPath || "00_Inbox/灵感速记.md";
  const memoHint = box(root, "dh-muted", "");
  const updateHint = () => {
    memoHint.textContent = "按年保存至 " + annualPath(path.value) + "。图片按月存放，达到 5 MB 时提示。";
  };
  updateHint();
  path.onchange = () => {
    const v = path.value.trim();
    if (!validMemoPath(v)) {
      path.value = s.memoPath || "00_Inbox/灵感速记.md";
      new Notice("请输入库内的 Markdown 文件路径");
      return;
    }
    s.memoPath = v;
    updateHint();
    p.save();
  };
  const attachments = el(row("图片附件目录"), "input", "dh-attachment-path");
  attachments.type = "text";
  attachments.value = s.attachmentPath ?? "";
  attachments.placeholder = "留空跟随速记文件所在目录";
  attachments.onchange = () => {
    const v = attachments.value.trim();
    if (!validAttachmentPath(v)) {
      attachments.value = s.attachmentPath ?? "";
      new Notice("请输入库内的附件目录路径");
      return;
    }
    s.attachmentPath = v;
    p.save();
  };
  box(root, "dh-muted", "新图片按月子文件夹存放；留空跟随速记文件所在目录。已插入的图片不受影响。");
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
    "计时只在本机运行。请同步整个 Daylight 文件夹。各设备单独写入，专注、打卡和已完成待办按月存放。",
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

export function confirmSwitch(p: Daylight, title: string, action: () => void) {
  const old = p.timer;
  const m = modal(p, title);
  box(
    m.contentEl,
    "dh-muted",
    elapsed(old, Date.now()) >= 600000
      ? old.taskId
        ? "本次专注将结束，已投入的时间会计入原任务。"
        : "本次自由专注将结束，时长会计入统计。"
      : "本次专注不足 10 分钟，现在结束将不计入统计。",
  );
  const row = box(m.contentEl, "dh-actions");
  btn(row, "取消", () => m.close());
  btn(
    row,
    "结束并继续",
    () => {
      m.close();
      if (old === p.timer) action();
    },
    "dh-primary",
  );
}
export function pickTask(p: Daylight) {
  const m = modal(p, "关联待办");
  const list = box(m.contentEl, "dh-target-list");
  const option = (title: string, id?: string) => {
    const b = btn(
      list,
      title,
      () => {
        m.close();
        p.chooseTask(id);
      },
      "dh-select-task",
      p.timer.taskId === id ? "check" : "circle-check",
    );
    b.setAttribute("aria-pressed", String(p.timer.taskId === id));
  };
  option("自由专注");
  for (const t of visibleTodos(p.data.todos, new Date(), p.data.settings.cleanupHour ?? 6))
    if (!t.completed) option(t.title, t.id);
  const row = box(m.contentEl, "dh-compose");
  const input = el(row, "input", "dh-new-todo");
  input.placeholder = "新建并关联待办";
  input.maxLength = 240;
  input.setAttribute("aria-label", input.placeholder);
  const create = () => {
    if (!input.value.trim()) return input.focus();
    const id = p.history.createTodo(input.value);
    m.close();
    p.chooseTask(id);
  };
  btn(row, "新建并关联", create, "dh-square", "plus", true);
  input.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing) create();
  };
}
export function backfillFocus(p: Daylight) {
  const m = modal(p, "补记专注"),
    root = m.contentEl,
    today = key();
  const dayRow = el(root, "label", "dh-option");
  el(dayRow, "span", "", "日期");
  const dayField = el(dayRow, "input", "dh-name");
  dayField.type = "date";
  dayField.value = today;
  dayField.max = today;
  dayField.setAttribute("aria-label", "补记日期");
  const timeRow = el(root, "label", "dh-option");
  el(timeRow, "span", "", "时长（分钟）");
  const minutes = el(timeRow, "input", "dh-name");
  minutes.type = "number";
  minutes.min = "10";
  minutes.max = "1440";
  minutes.value = "25";
  minutes.setAttribute("aria-label", "补记时长（分钟）");
  const quick = box(root, "dh-choices");
  for (const n of [25, 45, 60, 90])
    btn(quick, n + " 分钟", () => (minutes.value = String(n)), "dh-soft");
  const taskRow = el(root, "label", "dh-option");
  el(taskRow, "span", "", "关联待办");
  const task = el(taskRow, "select", "dropdown");
  el(task, "option", "", "自由专注").value = "";
  for (const t of visibleTodos(p.data.todos, new Date(), p.data.settings.cleanupHour ?? 6).filter(
    (t) => !t.completed,
  ))
    el(task, "option", "", t.title).value = t.id;
  box(root, "dh-muted", "补记计入所选日期的专注时长，不增加番茄轮数，满 10 分钟才能保存。");
  const error = box(root, "dh-sync-alert");
  const row = box(root, "dh-actions");
  const save = () => {
    const day = dayField.value;
    if (
      !/^\d{4}-\d\d-\d\d$/.test(day) ||
      day < "1900-01-01" ||
      key(date(day)) !== day ||
      day > today
    ) {
      error.textContent = "请选择今天或更早的日期";
      return;
    }
    const value = Number(minutes.value);
    if (!Number.isInteger(value) || value < 10 || value > 1440) {
      error.textContent = "时长需在 10 到 1440 分钟之间";
      return;
    }
    const t: Timer = {
      mode: "free",
      start: null,
      limit: 0,
      parts: { [day]: value * 60000 },
      taskId: task.value || undefined,
    };
    p.history.saveFocus(uid(), t);
    p.pinMonth(day);
    new Notice("已补记 " + duration(value * 60000) + "专注");
    m.close();
  };
  btn(row, "取消", () => m.close());
  btn(row, "保存", save, "dh-primary");
}
export function pickReminder(p: Daylight, at: number | undefined, save: (at?: number) => void) {
  const m = modal(p, "设置提醒");
  const now = new Date();
  const choices = box(m.contentEl, "dh-time-grid");
  const when = (days: number, h: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h).getTime();
  const use = (ms?: number) => {
    if (ms !== undefined && (!Number.isFinite(ms) || ms <= Date.now())) {
      error.textContent = "请选择未来的提醒时间";
      return;
    }
    save(ms);
    m.close();
  };
  for (const n of [10, 30, 60])
    btn(choices, n === 60 ? "1 小时后" : n + " 分钟后", () => use(Date.now() + n * 60000), "dh-soft");
  if (when(0, 20) > Date.now()) btn(choices, "今晚 20:00", () => use(when(0, 20)), "dh-soft");
  btn(choices, "明早 09:00", () => use(when(1, 9)), "dh-soft");
  btn(choices, "明晚 20:00", () => use(when(1, 20)), "dh-soft");
  const label = el(m.contentEl, "label", "dh-muted", "自定义日期和时间");
  const field = el(label, "input", "dh-name");
  field.type = "datetime-local";
  const d = new Date(at && at > Date.now() ? at : Date.now() + 3600000);
  field.value = key(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
  const error = box(m.contentEl, "dh-sync-alert");
  const row = box(m.contentEl, "dh-actions");
  if (at) btn(row, "取消提醒", () => use(), "dh-danger dh-delete-todo");
  btn(row, "确定", () => use(new Date(field.value).getTime()), "dh-primary");
}
export function timeDetail(p: Daylight, task: Todo) {
  const m = modal(p, "专注时间");
  box(m.contentEl, "dh-task-detail", task.title);
  const time = taskTime(p.data, task.id);
  for (const [title, ms] of [
    ["今日", time.today],
    ["累计", time.total],
  ] as const) {
    const r = box(m.contentEl, "dh-option");
    el(r, "span", "", title);
    el(r, "strong", "", duration(ms));
  }
  box(m.contentEl, "dh-muted", "统计已结束且满 10 分钟的专注。");
}
