// Share a result: native share sheet with an image card + text on iOS, Web Share / clipboard on the web.

import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Directory, Filesystem } from '@capacitor/filesystem';

const native = Capacitor.isNativePlatform();

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

export async function shareResult(textBody: string, image?: HTMLCanvasElement): Promise<ShareOutcome> {
  try {
    if (native) {
      const files: string[] = [];
      if (image) {
        const data = image.toDataURL('image/png').split(',')[1];
        const name = `spot-on-${Date.now()}.png`;
        const w = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
        files.push(w.uri);
      }
      await Share.share({ text: textBody, files: files.length ? files : undefined, dialogTitle: 'Share your score' });
      return 'shared';
    }
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share) {
      const data: ShareData = { text: textBody };
      if (image) {
        const blob = await new Promise<Blob | null>((r) => image.toBlob(r, 'image/png'));
        if (blob) {
          const file = new File([blob], 'spot-on.png', { type: 'image/png' });
          if (nav.canShare?.({ files: [file] })) data.files = [file];
        }
      }
      await nav.share(data);
      return 'shared';
    }
    await navigator.clipboard.writeText(textBody);
    return 'copied';
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/cancel|abort/i.test(msg)) return 'cancelled';
    try {
      await navigator.clipboard.writeText(textBody);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
}
