import type { Lang } from "./text";
import { viToneOfSyllable } from "./text";

/** Short English lines added for the approval gate. Phoneme spread, no digits. */
export const EN_EXTRA_PROBES = [
  "The black cat sat on the thin red mat.",
  "Fresh bread and jam taste better with strong tea.",
  "She found five silver coins under the old bridge.",
  "Bright birds fly past the quiet white house.",
] as const;

/** Six Vietnamese tone minimal pairs, then the regression line. The clone gate requires tone error 0 on every Vietnamese probe. */
export const VI_TONE_CARRIER_PROBES = [
  "Ba nói ma cho con.",
  "Ba nói mà cho con.",
  "Ba nói má cho con.",
  "Ba nói mả cho con.",
  "Ba nói mã cho con.",
  "Ba nói mạ cho con.",
  "Con nhớ ăn cơm nhé.",
] as const;

export const ROUND_TRIP_PROBES: Record<Lang, readonly string[]> = {
  en: [
    "I warm the milk, brew tea, and slice bread while the kitchen light turns gold.",
    "Could you read the page about harbour walks, crisp air, and quiet Sunday mornings?",
    "Three cousins laughed on the porch swing after counting fireflies and counting stars.",
    "She hums a gentle tune, folds laundry, and hums again near the open window.",
    "We pack sandwiches, fill thermoses, and head to the park before noon.",
    "The radio plays softly; he taps the table, smiles, and asks about your week.",
    ...EN_EXTRA_PROBES,
  ],
  vi: [
    "Tối nay ba mẹ bà con ăn cơm nóng, kể chuyện tuần rồi rồi cười thật vui.",
    "Con nhớ mang áo ấm, đội mũ, và đi bộ chậm quanh hồ khi trời se lạnh.",
    "Hôm qua chị gửi ảnh bữa phở, bánh mì giòn, và ly cà phê sữa đá ngon lắm.",
    "Mọi người ngồi sân, nghe ve kêu, hỏi nhau về công việc và kế hoạch cuối tuần.",
    "Bác đọc số điện thoại, ngày sinh, địa chỉ cũ để lưu vào sổ ghi chép gia đình.",
    "Trưa nắng, cả nhà nấu canh chua, xào rau, và mời ông bà ngồi mát trên hiên.",
    ...VI_TONE_CARRIER_PROBES,
  ],
} as const;

export const ENROLMENT_SCRIPT: Record<
  Lang,
  readonly { id: string; text: string; style: "neutral" | "warm" | "question" | "lively" }[]
> = {
  en: [
    { id: "en-01", text: "This is my natural speaking voice on a calm morning at home.", style: "neutral" },
    { id: "en-02", text: "I like walking slowly through the garden when the jasmine blooms.", style: "warm" },
    { id: "en-03", text: "Could you tell me which song always makes you think of summer?", style: "question" },
    { id: "en-04", text: "On March fourteenth, nineteen eighty-seven, we moved beside the bay.", style: "neutral" },
    { id: "en-05", text: "The kettle whistles, toast pops up, and the dog waits by the door.", style: "lively" },
    { id: "en-06", text: "I fold letters, seal envelopes, and hum while the fan turns overhead.", style: "warm" },
    { id: "en-07", text: "Rain taps the roof; I read aloud and sip ginger tea before bed.", style: "warm" },
    { id: "en-08", text: "What gentle habit helps you feel steady when the week feels busy?", style: "question" },
    { id: "en-09", text: "Five, twelve, twenty-three, forty-one, sixty-seven, ninety-nine.", style: "neutral" },
    { id: "en-10", text: "We traded jokes on the porch until the streetlights blinked on.", style: "lively" },
    { id: "en-11", text: "I keep recipes, phone numbers, and little maps inside this worn notebook.", style: "neutral" },
    { id: "en-12", text: "Thank you for listening; speak as you would to family across the table.", style: "warm" },
  ],
  vi: [
    { id: "vi-01", text: "Đây là giọng nói thường ngày của tôi khi ngồi uống trà chiều.", style: "neutral" },
    { id: "vi-02", text: "Tôi thích đi bộ quanh vườn khi hoa nhài vừa nở thơm mát.", style: "warm" },
    { id: "vi-03", text: "Bạn có bài hát nào khiến mình nhớ mùa hè không?", style: "question" },
    { id: "vi-04", text: "Ngày mười bốn tháng ba năm một chín tám bảy, cả nhà chuyển về ven biển.", style: "neutral" },
    { id: "vi-05", text: "Ấm sôi, bánh mì bật lên, chó ngồi đợi ở cửa thật ngoan.", style: "lively" },
    { id: "vi-06", text: "Tôi gấp thư, dán tem, và ngân nga nhẹ khi quạt quay trên trần.", style: "warm" },
    { id: "vi-07", text: "Mưa gõ mái; tôi đọc to và nhấp trà gừng trước khi ngủ.", style: "warm" },
    { id: "vi-08", text: "Bạn giữ thói quen nào để lòng nhẹ khi tuần bận rộn?", style: "question" },
    { id: "vi-09", text: "Năm, mười hai, hai mươi ba, bốn mươi mốt, sáu mươi bảy, chín mươi chín.", style: "neutral" },
    { id: "vi-10", text: "Chúng tôi kể chuyện cười trên hiên đến khi đèn đường bật sáng.", style: "lively" },
    { id: "vi-11", text: "Tôi lưu công thức, số điện thoại, và vài bản đồ trong quyển sổ cũ.", style: "neutral" },
    { id: "vi-12", text: "Cảm ơn bạn đã lắng nghe; hãy nói như với người thân quanh bàn ăn.", style: "warm" },
  ],
} as const;

export type ToneCoverageKey = "ngang" | "huyen" | "sac" | "hoi" | "nga" | "nang";

export function toneCoverage(texts: readonly string[]): Record<ToneCoverageKey, number> {
  const counts: Record<ToneCoverageKey, number> = {
    ngang: 0,
    huyen: 0,
    sac: 0,
    hoi: 0,
    nga: 0,
    nang: 0,
  };
  for (const text of texts) {
    for (const syllable of text.toLocaleLowerCase("vi-VN").split(/\s+/)) {
      if (!syllable || !/[\p{L}]/u.test(syllable)) {
        continue;
      }
      const tone = viToneOfSyllable(syllable.normalize("NFC"));
      counts[tone] += 1;
    }
  }
  return counts;
}