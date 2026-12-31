import type { PdfPlugin } from './types.ts';
import { academicPaperPlugin } from './academic-paper/index.ts';

export const DEFAULT_PDF_PLUGINS: readonly PdfPlugin<unknown>[] = [
  academicPaperPlugin as PdfPlugin<unknown>,
];

export { PdfPluginProvider, usePdfHost, usePdfPlugin } from './PdfPluginProvider.tsx';
export { definePdfPlugin, type InternalLinkInterceptor, type PdfPlugin, type PdfPluginHostContext } from './types.ts';
export {
  ACADEMIC_PAPER_PLUGIN_ID,
  academicPaperPlugin,
  useAcademicPaper,
  type AcademicPaperLookupStatus,
  type AcademicPaperPluginState,
  type AcademicPaperTarget,
} from './academic-paper/index.ts';
