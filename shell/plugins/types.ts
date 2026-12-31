import type { PDFDocumentProxy } from 'pdfjs-dist';

export type InternalLinkInterceptor = (
  dest: unknown,
  proceed: () => Promise<void>,
) => Promise<boolean>;

export type PdfPluginHostContext = {
  readonly pdfDocument: PDFDocumentProxy | null;
  readonly viewerElement: HTMLDivElement | null;
  readonly ready: boolean;
  readonly registerInternalLinkInterceptor: (interceptor: InternalLinkInterceptor | null) => void;
  readonly openPdfInAnnotator: (pdfUrl: string) => void;
  readonly openExternal: (url: string) => void;
};

export type PdfPlugin<TState = void> = {
  readonly id: string;
  readonly usePlugin?: (host: PdfPluginHostContext) => TState;
};

export function definePdfPlugin<TState = void>(plugin: PdfPlugin<TState>): PdfPlugin<TState> {
  return plugin;
}
