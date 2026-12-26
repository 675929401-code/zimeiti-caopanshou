/** Keep the visible result available even when account history is offline. */
export function downloadToolText(name: "排版结果" | "分段结果", text: string) {
  if (!text.trim()) throw new Error("请先生成结果。");
  const url = URL.createObjectURL(new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name + ".txt";
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
