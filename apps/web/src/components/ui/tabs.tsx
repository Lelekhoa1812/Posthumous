"use client";

import { useId, useState, type ReactNode } from "react";
import styles from "./tabs.module.css";

export type TabItem = { id: string; label: string; panel: ReactNode };

export function Tabs({ items, defaultId }: { items: TabItem[]; defaultId?: string }) {
  const baseId = useId();
  const [active, setActive] = useState(defaultId ?? items[0]?.id);

  return (
    <div className={styles.root}>
      <div role="tablist" aria-label="Sections" className={styles.list}>
        {items.map((item) => {
          const selected = item.id === active;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${baseId}-${item.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-${item.id}-panel`}
              tabIndex={selected ? 0 : -1}
              className={`${styles.tab} ${selected ? styles.active : ""}`}
              onClick={() => setActive(item.id)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item) =>
        item.id === active ? (
          <div
            key={item.id}
            role="tabpanel"
            id={`${baseId}-${item.id}-panel`}
            aria-labelledby={`${baseId}-${item.id}`}
            className={styles.panel}
          >
            {item.panel}
          </div>
        ) : null,
      )}
    </div>
  );
}