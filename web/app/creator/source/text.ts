export function validateProse(text: unknown, multiline = false): asserts text is string {
  if (typeof text !== "string" || text.length > 4000) throw new Error("文本必须是至多四千字的字符串");
  if ((!multiline && /[\r\n]/.test(text)) || /[\r\x00-\x08\x0b-\x1f\x7f\u2028\u2029]/.test(text)) throw new Error("单条文本不能含换行或控制字符");
  const plain = text.replaceAll("{玩家}", "").replaceAll("{角色}", "");
  if (/[{}%\\;<>]/.test(plain)) throw new Error("文本含代码符号；称呼请使用 {玩家} 或 {角色}");
  if (multiline && text.split("\n").length > 20) throw new Error("每条编辑最多追加二十行");
}
export function formatProse(text: string): string {
  return text.replaceAll("{玩家}", "%CALLNAME:MASTER%").replaceAll("{角色}", "%CALLNAME:TARGET%");
}

/** Manual graph edits may retain exact authored interpolation tokens. New
 * expressions are still forbidden; the AI candidate route stays prose-only. */
export function validateAuthoredProse(text: string, original: string): void {
  const tokens = original.match(/%[^%\r\n]+%|\{[^{}\r\n]*\}|\\@[^\r\n]*?@\\/g) ?? [];
  let prose = text;
  for (const token of tokens) prose = prose.replace(token, "");
  validateProse(prose, true);
}
