export const STATUS_LIMIT = 12;

const graphemes = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko") : null;
const controls = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

export function normalizeStatus(message: string): string {
  return message
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}]/gu, "")
    .trim()
    .replace(/\s+/gu, " ");
}

export function statusLength(message: string): number {
  return graphemes ? Array.from(graphemes.segment(message)).length : Array.from(message).length;
}

export function isValidStatus(message: string): boolean {
  if (controls.test(message)) return false;
  const text = normalizeStatus(message);
  // Empty text removes the bubble. Keep joined emoji, but reject invisible-only
  // content and bound pathological runs of combining marks within one grapheme.
  return (
    text === "" ||
    (text.length <= 240 &&
      /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{Mark}]/u.test(text) &&
      statusLength(text) <= STATUS_LIMIT)
  );
}
