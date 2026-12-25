export const NICKNAME_LIMIT = 12;
const reserved = /^(관리자|운영자|운영진|시스템|admin|system|moderator|사용자|게스트|guest)\d*$/i;

// Both the editor and the API validate the NFC form, including pasted Hangul.
export function nicknameError(name: string): string {
  if (name.length < 2 || name.length > NICKNAME_LIMIT)
    return `닉네임은 2~${NICKNAME_LIMIT}자로 입력해 주세요.`;
  if (/[^가-힣a-zA-Z0-9_]/.test(name))
    return "공백 없이 한글, 영문, 숫자, 밑줄(_)만 사용할 수 있어요.";
  if (!/[가-힣a-zA-Z]/.test(name)) return "한글이나 영문을 한 글자 이상 넣어 주세요.";
  if (/^_|_$|__/.test(name)) return "밑줄은 글자 사이에 하나씩만 사용할 수 있어요.";
  if (reserved.test(name.replaceAll("_", ""))) return "사용할 수 없는 닉네임이에요.";
  return "";
}
