// Status-bar inset that also works inside iOS full-screen modals (track, processing), where
// safe-area insets can come back as 0 and the top buttons end up under the clock.
import { initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';

export function useTopInset() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.top, initialWindowMetrics?.insets.top ?? 0);
}
