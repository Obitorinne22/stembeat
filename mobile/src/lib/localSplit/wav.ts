// Stems split in the phone are written as they come out, segment by segment, as 16-bit WAV: the
// whole song's stems never sit in memory at once (four stereo stems of a 4-minute song in float
// are 340 MB, too much for a weak phone).
import { File, type FileHandle } from 'expo-file-system';

export class WavWriter {
  private handle: FileHandle;
  private frames = 0;

  constructor(
    readonly file: File,
    private readonly channels: number,
    private readonly rate: number,
  ) {
    if (file.exists) file.delete();
    file.create();
    this.handle = file.open();
    this.handle.writeBytesSync(this.header(0));
  }

  /** Appends samples, channel planes of equal length. */
  async write(planes: Float32Array[]) {
    const n = planes[0].length;
    const C = this.channels;
    const bytes = new Uint8Array(n * C * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0, o = 0; i < n; i++)
      for (let c = 0; c < C; c++, o += 2) {
        const v = Math.max(-1, Math.min(1, planes[c][i]));
        view.setInt16(o, v < 0 ? v * 32768 : v * 32767, true);
      }
    await this.handle.writeBytes(bytes);
    this.frames += n;
  }

  /** Writes the sizes into the header and closes the file. */
  close() {
    this.handle.offset = 0;
    this.handle.writeBytesSync(this.header(this.frames));
    this.handle.close();
  }

  /** Stops without finishing: the file is removed. */
  abort() {
    try {
      this.handle.close();
    } catch {
      // closed
    }
    if (this.file.exists) this.file.delete();
  }

  private header(frames: number) {
    const C = this.channels;
    const data = frames * C * 2;
    const b = new Uint8Array(44);
    const v = new DataView(b.buffer);
    const tag = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    tag(0, 'RIFF');
    v.setUint32(4, 36 + data, true);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, C, true);
    v.setUint32(24, this.rate, true);
    v.setUint32(28, this.rate * C * 2, true);
    v.setUint16(32, C * 2, true);
    v.setUint16(34, 16, true);
    tag(36, 'data');
    v.setUint32(40, data, true);
    return b;
  }
}
