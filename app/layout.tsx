// @ts-ignore - global stylesheet is handled by the bundler
import '../components/design-system/styles/tokens.css'
// @ts-ignore - PDF.js owns page, canvas, text, and annotation layer styling.
import 'pdfjs-dist/web/pdf_viewer.css'
import '../styles/global.css'
import BrowserResizeObserverErrorGuard from '../components/BrowserResizeObserverErrorGuard'

export const runtime = 'edge'

export const metadata = {
  title: 'PDF Annotation Studio',
  description: 'Offline-capable PDF library and annotation studio',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icon-192x192.png', sizes: '192x192', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    title: 'PDF Annotator',
    statusBarStyle: 'default',
  },
  other: {
    'apple-mobile-web-app-capable': 'yes',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#2563eb',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <BrowserResizeObserverErrorGuard />
        {children}
      </body>
    </html>
  )
}
