import { Modal, type App } from "obsidian";
import { box, btn } from "./dom.ts";

export async function prepareImage(app: App, file: File, look: string): Promise<Blob | null> {
  if (file.size < 5_000_000) return file;
  const canCompress = file.type === "image/png" || file.type === "image/jpeg";
  const choice = await new Promise<"original" | "compress" | null>((resolve) => {
    const m = new Modal(app);
    m.onClose = () => resolve(null);
    m.open();
    m.titleEl.textContent = "图片较大";
    m.contentEl.classList.add("dh-options", "dh-" + look);
    const size = (file.size / 1e6).toFixed(1) + " MB";
    box(
      m.contentEl,
      "dh-muted",
      "这张图片约 " +
        size +
        "，可能增加同步时间。" +
        (file.size >= 30_000_000 ? "已达到 30 MB，建议先缩小。" : ""),
    );
    if (canCompress)
      box(
        m.contentEl,
        "dh-muted",
        "压缩副本会转为静态 WebP，最长边 2048 像素。动图会失去动画，原文件不变。",
      );
    const buttons = box(m.contentEl, "dh-actions");
    buttons.style.flexWrap = "wrap";
    const cancel = btn(buttons, "取消", () => m.close());
    btn(buttons, "保留原图", () => {
      resolve("original");
      m.close();
    });
    if (canCompress)
      btn(
        buttons,
        "压缩副本",
        () => {
          resolve("compress");
          m.close();
        },
        "dh-primary",
      );
    cancel.focus();
  });
  if (!choice) return null;
  if (choice === "original") return file;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.84));
    if (!out || out.type !== "image/webp" || out.size >= file.size || out.size >= 30_000_000)
      throw Error();
    return out;
  } finally {
    bitmap.close();
  }
}
