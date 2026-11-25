// A screen body that fills the screen and stays still. It only scrolls when the content truly does
// not fit (small phone, open keyboard), so a form never «floats» when there is room for it.
import { useState, type ReactNode } from 'react';
import { ScrollView, type StyleProp, type ViewStyle } from 'react-native';

export function FitScroll({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const fits = content <= box + 1;
  return (
    <ScrollView
      onLayout={(e) => setBox(e.nativeEvent.layout.height)}
      onContentSizeChange={(_w, h) => setContent(h)}
      scrollEnabled={!fits}
      bounces={!fits}
      showsVerticalScrollIndicator={!fits}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[{ flexGrow: 1 }, style]}
    >
      {children}
    </ScrollView>
  );
}
