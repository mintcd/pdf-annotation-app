import { bytesToHex } from '../../core/auth/sessionPolicy.ts';
import { createLocalPdfSourceFromDigest, type LocalPdfSource } from '../../core/pdf/source.ts';

export async function createLocalPdfSource(file: File): Promise<LocalPdfSource> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer.slice(0));
  return createLocalPdfSourceFromDigest({
    buffer,
    fileName: file.name,
    sha256Hex: bytesToHex(new Uint8Array(digest)),
  });
}
