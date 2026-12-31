export const LATEX_MACROS: Record<string, string> = Array.from(
  { length: 26 },
  (_, index) => String.fromCharCode(65 + index),
).reduce<Record<string, string>>(
  (macros, letter) => {
    macros[`\\${letter}${letter}`] = `\\mathbb{${letter}}`;
    macros[`\\${letter}`] = `\\mathcal{${letter}}`;
    return macros;
  },
  {
    '\\sc#1': '\\require{html}\\htmlClass{textsc}{\\text{#1}}',
  },
);

export function parseLatexToken(raw: string): { readonly displayMode: boolean; readonly source: string } {
  if (raw.startsWith('$$') && raw.endsWith('$$')) {
    return { displayMode: true, source: raw.slice(2, -2) };
  }

  if (raw.startsWith('\\[') && raw.endsWith('\\]')) {
    return { displayMode: true, source: raw.slice(2, -2) };
  }

  if (raw.startsWith('\\(') && raw.endsWith('\\)')) {
    return { displayMode: false, source: raw.slice(2, -2) };
  }

  if (raw.startsWith('$') && raw.endsWith('$')) {
    return { displayMode: false, source: raw.slice(1, -1) };
  }

  return { displayMode: true, source: raw };
}
