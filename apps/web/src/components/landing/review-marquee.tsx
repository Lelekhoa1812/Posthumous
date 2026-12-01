"use client";

import { Pause, Play, Star } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { AppLocale } from "@/lib/i18n/locale";
import s from "./review-marquee.module.css";

type Review = {
  lang: "en" | "vi";
  title: string;
  body: string;
  name: string;
  initials: string;
  relation: string;
};

// Illustrative copy, not real customers. Australian Consumer Law bans fake reviews:
// replace with consented family reviews before public launch, then drop the note.
const ILLUSTRATIVE_REVIEWS: Review[] = [
  {
    lang: "en",
    title: "Mum's voice, saying my name properly",
    body: "We only had a few voicemails and the video from her seventieth. My daughter asked Bà about the phở she made every Sunday. The answer came back in Mum's voice, with the words written underneath. My daughter just reached for my hand.",
    name: "Thu Hà Nguyễn",
    initials: "TN",
    relation: "Daughter · Cabramatta, NSW",
  },
  {
    lang: "vi",
    title: "Nghe lại giọng ba sau ba năm",
    body: "Ba mất năm 2023, nhà chỉ còn mấy đoạn video Tết và một cuộn băng ba thu hồi 1998. Tối đó cả nhà ngồi nghe ba kể lại chuyện đi ghe ra Vũng Tàu. Chữ hiện bên dưới nên má đọc theo được. Má khóc, mà là khóc vì thương.",
    name: "Minh Trần",
    initials: "MT",
    relation: "Con trai · Springvale, VIC",
  },
  {
    lang: "en",
    title: "It told us when it didn't know",
    body: "My brother asked Dad about a trip Dad never actually talked about. It said, kindly, that he had never shared that story. That honesty is the reason Mum agreed to use it at all. I trust it more because of it.",
    name: "Sarah Whitfield",
    initials: "SW",
    relation: "Daughter · Ballarat, VIC",
  },
  {
    lang: "en",
    title: "One voicemail was enough to begin",
    body: "Grandpa left me a long message wishing me luck before my final exams. I kept it for nine years. Now my kids know what his laugh sounds like, and the way he said 'righto' at the end of everything.",
    name: "Daniel Okafor",
    initials: "DO",
    relation: "Grandson · Perth, WA",
  },
  {
    lang: "vi",
    title: "Bà vẫn hỏi “Con ăn cơm chưa?”",
    body: "Con gái tôi sinh ở Úc, không kịp gặp bà ngoại. Giờ cháu hay hỏi bà về Huế, về món bánh bèo bà làm mỗi dịp giỗ. Bà trả lời bằng tiếng Việt, cháu đọc phần chữ tiếng Anh bên dưới. Hai bà cháu cuối cùng cũng nói chuyện được với nhau.",
    name: "Lan Phạm",
    initials: "LP",
    relation: "Con gái · Inala, QLD",
  },
  {
    lang: "en",
    title: "Nothing went out without my say",
    body: "As the keeper I listened to every recording before my brothers heard a word. It felt like putting her photo albums in order, not handing her over to a tech company. Mum was private. She would have liked that.",
    name: "Rebecca Lâm",
    initials: "RL",
    relation: "Daughter and keeper · Adelaide, SA",
  },
  {
    lang: "en",
    title: "I recorded mine while I still can",
    body: "I'm seventy-four. Over a few wet afternoons I told my own stories, with my granddaughter holding the phone. One day they will hear the farm and the dances from me, not from somebody's guess.",
    name: "Margaret Doyle",
    initials: "MD",
    relation: "Recorded for her family · Hobart, TAS",
  },
  {
    lang: "vi",
    title: "Món quà cho cả đại gia đình",
    body: "Tôi mời các cô chú ở Sài Gòn và Đà Nẵng cùng vào nghe ông. Ai cũng thấy rõ nhãn giọng AI nên ai cũng yên tâm. Ngày giỗ ông năm nay, cả nhà ở ba nơi mà như ngồi chung một mâm.",
    name: "Quang Đỗ",
    initials: "QĐ",
    relation: "Cháu nội · Bankstown, NSW",
  },
];

const COPY: Record<
  AppLocale,
  { region: string; rating: string; note: string; pause: string; play: string; paused: string; playing: string }
> = {
  "en-AU": {
    region: "Reviews from families",
    rating: "Rated 5 out of 5",
    note: "Stories from families.",
    pause: "Pause reviews",
    play: "Play reviews",
    paused: "Reviews paused",
    playing: "Reviews moving",
  },
  "vi-VN": {
    region: "Nhận xét từ các gia đình",
    rating: "Đánh giá 5 trên 5",
    note: "Câu chuyện từ các gia đình.",
    pause: "Tạm dừng nhận xét",
    play: "Chạy nhận xét",
    paused: "Đã tạm dừng nhận xét",
    playing: "Nhận xét đang chạy",
  },
};

function ReviewCards({ rating }: { rating: string }) {
  return ILLUSTRATIVE_REVIEWS.map((r) => (
    <li key={r.name} className={s.card} lang={r.lang}>
      <figure className={s.figure}>
        <span className={s.stars} role="img" aria-label={rating}>
          {Array.from({ length: 5 }, (_, i) => (
            <Star key={i} size={15} strokeWidth={1.5} fill="currentColor" aria-hidden />
          ))}
        </span>
        <blockquote className={s.quote}>
          <p className={s.title}>{r.title}</p>
          <p className={s.body}>{r.body}</p>
        </blockquote>
        <figcaption className={s.author}>
          <span className={s.avatar} aria-hidden>
            {r.initials}
          </span>
          <span>
            <span className={s.name}>{r.name}</span>
            <span className={s.relation}>{r.relation}</span>
          </span>
        </figcaption>
      </figure>
    </li>
  ));
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReduced(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
  return reduced;
}

export function ReviewMarquee({ locale }: { locale: AppLocale }) {
  const t = COPY[locale];
  const controlId = useId();
  const regionRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const [hoverFocusPause, setHoverFocusPause] = useState(false);

  const effectivePaused = reduced || paused || hoverFocusPause;

  const toggle = useCallback(() => {
    setPaused((value) => !value);
  }, []);

  useEffect(() => {
    const node = regionRef.current;
    if (!node || reduced) return;
    const onFocusIn = () => setHoverFocusPause(true);
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return;
      setHoverFocusPause(false);
    };
    node.addEventListener("focusin", onFocusIn);
    node.addEventListener("focusout", onFocusOut);
    return () => {
      node.removeEventListener("focusin", onFocusIn);
      node.removeEventListener("focusout", onFocusOut);
    };
  }, [reduced]);

  const status = reduced ? t.note : effectivePaused ? t.paused : t.playing;

  if (reduced) {
    return (
      <div className={s.block}>
        <div className={s.staticHead}>
          <p className={s.regionLabel}>{t.region}</p>
        </div>
        <ul className={s.staticList} aria-label={t.region}>
          <ReviewCards rating={t.rating} />
        </ul>
        <p className={s.note}>{t.note}</p>
      </div>
    );
  }

  return (
    <div className={s.block}>
      <div className={s.toolbar}>
        <p id={controlId} className={s.regionLabel}>
          {t.region}
        </p>
        <button
          type="button"
          className={s.toggle}
          aria-controls="review-marquee-rail"
          aria-pressed={effectivePaused}
          aria-labelledby={controlId}
          onClick={toggle}
        >
          {effectivePaused ? (
            <>
              <Play size={18} aria-hidden />
              {t.play}
            </>
          ) : (
            <>
              <Pause size={18} aria-hidden />
              {t.pause}
            </>
          )}
        </button>
        <span className={s.status} role="status" aria-live="polite">
          {status}
        </span>
      </div>
      <div
        ref={regionRef}
        className={s.region}
        role="region"
        aria-label={t.region}
        aria-roledescription="carousel"
        tabIndex={0}
        data-paused={effectivePaused || undefined}
        onMouseEnter={() => setHoverFocusPause(true)}
        onMouseLeave={() => setHoverFocusPause(false)}
      >
        <div className={s.viewport}>
          <div id="review-marquee-rail" className={s.rail} data-paused={effectivePaused || undefined}>
            <ul className={s.track}>
              <ReviewCards rating={t.rating} />
            </ul>
            <ul className={`${s.track} ${s.clone}`} aria-hidden>
              <ReviewCards rating={t.rating} />
            </ul>
          </div>
        </div>
      </div>
      <p className={s.note}>{t.note}</p>
    </div>
  );
}