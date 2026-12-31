'use client';

import { GraduationCap } from 'lucide-react';
import { useAcademicPaper } from '../shell/plugins/index.ts';
import styles from './PdfAnnotatorToolbar.module.css';

export function AcademicPaperToggle() {
  const plugin = useAcademicPaper();
  if (!plugin) return null;

  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={plugin.enabled}
      className={styles.menuItem}
      title="Show OpenAlex reference details when clicking links or citations in the PDF"
      onClick={plugin.toggle}
    >
      <span
        className={`${styles.menuItemIcon} ${plugin.enabled ? styles.menuItemIconActive : ''}`}
        aria-hidden="true"
      >
        <GraduationCap size={15} />
      </span>
      <span className={styles.menuItemLabel}>Academic paper</span>
      <span className={styles.menuItemTrailing} aria-hidden="true">
        <span
          className={`${styles.switchTrack} ${plugin.enabled ? styles.switchTrackChecked : ''}`}
        >
          <span className={styles.switchThumb} />
        </span>
      </span>
    </button>
  );
}

export default AcademicPaperToggle;
