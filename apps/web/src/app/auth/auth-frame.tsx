import { PosthumousMark } from "@/components/brand/posthumous-mark";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./auth.module.css";

type AuthFrameProps = {
  sentence: ReactNode;
  support: string;
  children: ReactNode;
};

export function AuthFrame({ sentence, support, children }: AuthFrameProps) {
  return (
    <div className={styles.shell}>
      <a className="ph-skip" href="#auth-main">
        Skip to the form
      </a>
      <div className={styles.night}>
        <div className={styles.media}>
          <Image
            src="/landing/candles.jpg"
            alt="Candles burning on a windowsill at night, reflected in the glass"
            fill
            priority
            sizes="(max-width: 959px) 100vw, 46vw"
            className={styles.photo}
          />
          <div className={styles.veil} aria-hidden="true" />
        </div>
        <div className={styles.nightInner}>
          <Link href="/" className={styles.brand} aria-label="Posthumous">
            <PosthumousMark size={32} title="Posthumous" />
            <span>Posthumous</span>
          </Link>
          <div className={styles.nightCopy}>
            <p className={styles.sentence}>{sentence}</p>
            <p className={styles.support}>{support}</p>
          </div>
        </div>
      </div>
      <main id="auth-main" className={styles.main} tabIndex={-1}>
        <div className={styles.panel}>{children}</div>
      </main>
    </div>
  );
}
