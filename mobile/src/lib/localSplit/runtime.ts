// The native side of splitting in the phone: ONNX Runtime (MIT) and the bundled graphs. Runs each
// segment on ONNX Runtime's own worker thread (its JSI binding is asynchronous), so the JS thread
// only slices and adds arrays between segments.
import { Asset } from 'expo-asset';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

import { MODEL_ASSETS } from './models.generated';

export type LocalModel = keyof typeof MODEL_ASSETS;

type Ort = typeof import('onnxruntime-react-native');
type Session = import('onnxruntime-react-native').InferenceSession;

let ort: Ort | null | undefined;

/** The ONNX Runtime module, or null in Expo Go, on the web, or when its native part is missing. */
function runtime(): Ort | null {
  if (ort !== undefined) return ort;
  ort = null;
  if (Platform.OS === 'web' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return ort;
  try {
    // Required lazily: importing it where the native part is missing throws.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ort = require('onnxruntime-react-native') as Ort;
  } catch {
    ort = null;
  }
  return ort;
}

/** Whether this build can split in the phone with `model`: the runtime and the graph are both in it. */
export function canSplitLocally(model: LocalModel = 'scnet'): boolean {
  return MODEL_ASSETS[model] != null && runtime() != null;
}

/** Plain CPU (all its cores) or the phone's own accelerator where ONNX Runtime has one. */
export type Accel = 'cpu' | 'npu';

const sessions = new Map<string, Promise<Session>>();

export function openSession(model: LocalModel, accel: Accel = 'cpu'): Promise<Session> {
  const key = `${model}:${accel}`;
  let s = sessions.get(key);
  if (!s) {
    s = (async () => {
      const o = runtime();
      const mod = MODEL_ASSETS[model];
      if (!o || mod == null) throw new Error('local split unavailable');
      const asset = Asset.fromModule(mod);
      await asset.downloadAsync();
      const uri = asset.localUri ?? asset.uri;
      const path = uri.replace(/^file:\/\//, '');
      const providers = accel === 'npu' ? [Platform.OS === 'ios' ? 'coreml' : 'nnapi', 'cpu'] : ['cpu'];
      return o.InferenceSession.create(path, {
        executionProviders: providers,
        // Activation memory goes back after each run instead of staying pooled: a weak phone has
        // little to spare (an Android app with htdemucs peaked at 5 GB pooled, 2.2 GB without).
        enableCpuMemArena: false,
        enableMemPattern: false,
        graphOptimizationLevel: 'all',
      });
    })();
    sessions.set(key, s);
    s.catch(() => sessions.delete(key));
  }
  return s;
}

/** Frees a graph's memory (tens to hundreds of MB) when splitting is over. */
export async function closeSessions() {
  const all = [...sessions.values()];
  sessions.clear();
  for (const s of all) {
    try {
      await (await s).release();
    } catch {
      // already gone
    }
  }
}

/** One segment through the graph: C planes of L samples in, 4·C planes out. */
export async function runSegment(session: Session, input: Float32Array, channels: number, length: number): Promise<Float32Array> {
  const o = runtime()!;
  const feeds = { [session.inputNames[0]]: new o.Tensor('float32', input, [1, channels, length]) };
  const out = await session.run(feeds);
  return out[session.outputNames[0]].data as Float32Array;
}
