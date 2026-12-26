// One short line over the mini-player («Добавлено в Медиатеку»), for things that finish without
// opening a screen. It goes away by itself.
import { create } from 'zustand';

export const useNotice = create<{ text: string | null }>(() => ({ text: null }));

let timer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string) {
  clearTimeout(timer);
  useNotice.setState({ text });
  timer = setTimeout(() => useNotice.setState({ text: null }), 2200);
}
