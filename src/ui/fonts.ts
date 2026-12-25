import displayBold from '../assets/fonts/chakra-petch-latin-700-normal.woff2?inline';
import displaySemi from '../assets/fonts/chakra-petch-latin-600-normal.woff2?inline';
import bodyMedium from '../assets/fonts/barlow-semi-condensed-latin-500-normal.woff2?inline';
import bodySemi from '../assets/fonts/barlow-semi-condensed-latin-600-normal.woff2?inline';

/** Chakra Petch for names, numbers, and headings; Barlow Semi Condensed for reading. Licences are in ASSETS.md. */
export const DISPLAY = '"Chakra Petch", "Trebuchet MS", sans-serif';
export const BODY = '"Barlow Semi Condensed", "Segoe UI", sans-serif';

/** Canvas text needs its fonts loaded before it is drawn. If one fails, the system fonts above stand in. */
export async function loadFonts(): Promise<void> {
  const faces: Array<[family: string, weight: string, url: string]> = [
    ['Chakra Petch', '700', displayBold],
    ['Chakra Petch', '600', displaySemi],
    ['Barlow Semi Condensed', '500', bodyMedium],
    ['Barlow Semi Condensed', '600', bodySemi],
  ];
  await Promise.allSettled(
    faces.map(async ([family, weight, url]) => {
      const face = new FontFace(family, `url(${url})`, { weight });
      document.fonts.add(await face.load());
    }),
  );
}
