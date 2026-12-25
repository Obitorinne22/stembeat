/** Digits in the letter (Supabase default, Authentication → Email → OTP length). */
export const CODE_LENGTH = 6;

/**
 * The code out of whatever was typed, pasted or filled in: «123456», «123 456», or a whole line of
 * the letter. A lone group of exactly six digits wins, so a date or a time next to it does not mix in.
 */
export function extractCode(text: string): string {
  const exact = text.match(/(?<!\d)\d{6}(?!\d)/) ?? text.match(/(?<!\d)\d{3}[\s-]\d{3}(?!\d)/);
  return (exact ? exact[0] : text).replace(/\D/g, '').slice(0, CODE_LENGTH);
}
