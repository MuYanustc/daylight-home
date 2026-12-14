import { key, pad } from "./model.ts";
// Vault-relative segments: non-empty, not hidden, no illegal characters.
export function validAttachmentPath(path: string) {
  return (
    path === "" ||
    path
      .split("/")
      .every((s) => s && !s.startsWith(".") && s.trim() === s && !/[\\:*?"<>|#^[\]\x00-\x1f]/.test(s))
  );
}
export function validMemoPath(path: string) {
  return /\.md$/i.test(path) && validAttachmentPath(path);
}
export interface Memo {
  id: string;
  day: string;
  time: string;
  title?: string;
  text: string;
  raw: string;
}
export function memos(text: string): Memo[] {
  const entries: Memo[] = [];
  const pattern =
    /^<!-- daylight:([a-f0-9]{24}) (\d{4}-\d\d-\d\d)( titled)? -->\r?\n- (\d\d:\d\d) ([\s\S]*?)\r?\n<!-- \/daylight:\1 -->/gm;
  for (const match of text.matchAll(pattern)) {
    const [raw, id, day, titled, time, source] = match;
    const parts = titled ? /^\*\*([^\n]+)\*\*(?:\r?\n  ([\s\S]*))?$/.exec(source) : null;
    const body = parts ? (parts[2] ?? "") : source;
    entries.push({
      raw,
      id,
      day,
      time,
      ...(parts ? { title: parts[1] } : {}),
      text: body.replace(/\r?\n  /g, "\n"),
    });
  }
  return entries;
}
export function writeMemo(
  source: string,
  id: string,
  text: string,
  original?: Memo,
  now = new Date(),
  title = "",
) {
  title = title.trim().replace(/[\r\n]+/g, " ");
  const value = (title ? "**" + title + "**" + (text.trim() ? "\n" : "") : "") + text.trim();
  const day = original?.day ?? key(now),
    time = original?.time ?? pad(now.getHours()) + ":" + pad(now.getMinutes());
  const raw =
    "<!-- daylight:" +
    id +
    " " +
    day +
    (title ? " titled" : "") +
    " -->\n- " +
    time +
    " " +
    value.replace(/\r?\n/g, "\n  ") +
    "\n<!-- /daylight:" +
    id +
    " -->";
  if (original) {
    const matches = memos(source).filter((n) => n.id === original.id);
    if (id !== original.id || matches.length !== 1 || matches[0].raw !== original.raw)
      throw Error("速记已被修改，请重新打开确认。");
    return source.replace(original.raw, () => (value ? raw : ""));
  }
  if (!value) throw Error("请输入速记内容");
  const header = "## " + day;
  const base = source || "# 灵感速记\n";
  const first = base.match(/^## \d{4}-\d\d-\d\d\r?$/m);
  if (first && first[0].trim() === header) {
    const pos = first.index! + first[0].length;
    return base.slice(0, pos) + "\n\n" + raw + "\n" + base.slice(pos);
  }
  const pos = first?.index ?? base.length;
  return base.slice(0, pos).trimEnd() + "\n\n" + header + "\n\n" + raw + "\n\n" + base.slice(pos);
}

export function annualPath(base: string, year = new Date().getFullYear()) {
  return base.replace(/\.md$/i, "-" + year + ".md");
}
export function memoArchives(base: string, files: string[]) {
  const prefix = base.slice(0, -3) + "-";
  return files
    .filter((p) => p === base || (p.startsWith(prefix) && /^\d{4}\.md$/.test(p.slice(prefix.length))))
    .sort((a, b) => (a === base ? 1 : b === base ? -1 : b.localeCompare(a)));
}
