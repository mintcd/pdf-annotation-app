declare module 'react-dom/client' {
  import type { ReactNode } from 'react';
  export interface Root {
    render(children: ReactNode): void;
    unmount(): void;
  }
  export function createRoot(container: Element | DocumentFragment): Root;
}

declare module 'vite-plugin-eruda' {
  import type { PluginOption } from 'vite';
  export default function eruda(options?: unknown): PluginOption;
}
