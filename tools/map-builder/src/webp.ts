/** Packs pictures as WebP. Chrome is here already for the browser tests, and does it well. */
import { chromium } from '@playwright/test';

export interface Packer {
  /** Three bytes for each pixel, north row first. */
  pack(pixels: Uint8Array, size: number, quality: number): Promise<Buffer>;
  close(): Promise<void>;
}

export async function openPacker(): Promise<Packer> {
  const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome' });
  const page = await browser.newPage();
  return {
    async pack(pixels, size, quality) {
      const webp = await page.evaluate(
        async (given) => {
          const raw = Uint8Array.from(atob(given.data), (letter) => letter.charCodeAt(0));
          const image = new ImageData(given.size, given.size);
          for (let pixel = 0; pixel < given.size ** 2; pixel++) {
            image.data.set(raw.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
            image.data[pixel * 4 + 3] = 255;
          }
          const canvas = new OffscreenCanvas(given.size, given.size);
          canvas.getContext('2d')?.putImageData(image, 0, 0);
          const blob = await canvas.convertToBlob({ type: 'image/webp', quality: given.quality });
          const out = new Uint8Array(await blob.arrayBuffer());
          let text = '';
          for (const byte of out) text += String.fromCharCode(byte);
          return btoa(text);
        },
        { data: Buffer.from(pixels).toString('base64'), size, quality },
      );
      return Buffer.from(webp, 'base64');
    },
    close: () => browser.close(),
  };
}
