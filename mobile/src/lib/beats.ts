// «Сцена» = open beats (plan point 3). A post with open stems can be taken into the app:
// «Записать на этот бит» opens it in the Studio, «На деку» loads it on the DJ console.
// The file is downloaded, split like the user's own upload (so the Studio knows the BPM and the
// console has stems), and the local track remembers whose beat it is: a song published over it
// credits the beat's post (posts.based_on) and its author.
import { File, Paths } from 'expo-file-system';
import { Alert } from 'react-native';

import { keepCover } from './files';
import { startProcessing } from './jobs';
import type { Post } from './scene';
import { useStore } from './store';
import { tr } from '@/lib/i18n';

const safe = (s: string) =>
  s
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .trim()
    .slice(0, 60) || tr('Бит');

async function download(url: string, name: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(tr('Не удалось скачать бит со Сцены'));
  const file = new File(Paths.cache, name);
  file.write(new Uint8Array(await res.arrayBuffer()));
  return file.uri;
}

/** The local track made from this post (reused when it was taken before), or a new one. */
export async function takeBeat(post: Post): Promise<string | null> {
  const have = useStore.getState().tracks.find((t) => t.basedOn?.postId === post.id && t.status !== 'failed');
  if (have) return have.id;
  try {
    const ext = (/\.([a-z0-9]{2,4})(?:\?|$)/i.exec(post.audioUrl)?.[1] ?? 'mp3').toLowerCase();
    const name = `${safe(post.author.username)} - ${safe(post.title)}.${ext}`;
    const uri = await download(post.audioUrl, `beat-${post.id}.${ext}`);
    let cover: string | undefined;
    if (post.coverUrl) {
      try {
        cover = keepCover(await download(post.coverUrl, `beat-${post.id}.jpg`));
      } catch {
        cover = undefined;
      }
    }
    // The author's whole beat is the track: nothing is muted.
    const id = await startProcessing(
      { uri, name, mimeType: ext === 'wav' ? 'audio/wav' : 'audio/mpeg' },
      'original',
      cover,
    );
    useStore.getState().updateTrack(id, {
      title: post.title,
      basedOn: {
        postId: post.id,
        author: post.author.username,
        title: post.title,
      },
    });
    return id;
  } catch (e) {
    Alert.alert(tr('Не получилось взять бит'), (e as Error).message);
    return null;
  }
}
