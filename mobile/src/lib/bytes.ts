// Reads a local file (file:// uri) for an upload. Expo's fetch does not read local files reliably,
// so on the phone the bytes come from expo-file-system.
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

export async function localBytes(uri: string): Promise<ArrayBuffer> {
  if (Platform.OS === 'web') return (await fetch(uri)).arrayBuffer();
  const bytes = await new File(uri).bytes();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
