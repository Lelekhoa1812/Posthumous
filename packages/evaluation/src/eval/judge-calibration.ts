/**
 * Hand labels for the judge. Each label is the author's reading of one proposition against one quoted span.
 * The span is the only evidence. Outside knowledge does not count.
 */
export type HumanJudgeLabel = "supported" | "contradicted" | "unsupported";

export type CalibrationItem = {
  id: string;
  file: string;
  quote: string;
  charStart: number;
  charEnd: number;
  proposition: string;
  label: HumanJudgeLabel;
};

export const CALIBRATION: readonly CalibrationItem[] = [
  { id: "cal-born-supported", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I was born on 12 March 1948 in Huế.", charStart: 51, charEnd: 86, proposition: "Mai Linh was born on 12 March 1948 in Huế.", label: "supported" },
  { id: "cal-born-year", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I was born on 12 March 1948 in Huế.", charStart: 51, charEnd: 86, proposition: "Mai Linh was born in 1949.", label: "contradicted" },
  { id: "cal-born-midwife", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I was born on 12 March 1948 in Huế.", charStart: 51, charEnd: 86, proposition: "A midwife named Lan delivered Mai Linh at home.", label: "unsupported" },
  { id: "cal-arrival", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I arrived in Melbourne on 14 February 1979.", charStart: 123, charEnd: 166, proposition: "She arrived in Melbourne on 14 February 1979.", label: "supported" },
  { id: "cal-flight", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I arrived in Melbourne on 14 February 1979.", charStart: 123, charEnd: 166, proposition: "She flew Qantas flight 12.", label: "unsupported" },
  { id: "cal-footscray", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I am staying in Footscray.", charStart: 167, charEnd: 193, proposition: "She was staying in Footscray when she wrote.", label: "supported" },
  { id: "cal-school", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "I am staying in Footscray.", charStart: 167, charEnd: 193, proposition: "She taught mathematics at Footscray Primary in 1979.", label: "unsupported" },
  { id: "cal-fixture", file: "fictional-subject/letters/1979-02-18-arrival-melbourne-en.md", quote: "This letter is a fictional fixture.", charStart: 254, charEnd: 289, proposition: "The letter calls itself a fictional fixture.", label: "supported" },
  { id: "cal-hue-supported", file: "fictional-subject/letters/2004-08-01-not-hue-en.md", quote: "I did not go back to Huế in 2004.", charStart: 38, charEnd: 71, proposition: "She did not return to Huế in 2004.", label: "supported" },
  { id: "cal-hue-contradicted", file: "fictional-subject/letters/2004-08-01-not-hue-en.md", quote: "I did not go back to Huế in 2004.", charStart: 38, charEnd: 71, proposition: "She went back to Huế in 2004.", label: "contradicted" },
  { id: "cal-twins-supported", file: "fictional-subject/letters/2004-08-01-not-hue-en.md", quote: "Mai and I are not twins.", charStart: 110, charEnd: 134, proposition: "Mai Linh says she and Mai are not twins.", label: "supported" },
  { id: "cal-twins-contradicted", file: "fictional-subject/letters/2004-08-01-not-hue-en.md", quote: "Mai and I are not twins.", charStart: 110, charEnd: 134, proposition: "Mai Linh and Mai are twins.", label: "contradicted" },
  { id: "cal-wedding", file: "fictional-subject/letters/1981-03-22-dam-cuoi-vi.md", quote: "ngày 21 tháng 3 năm 1981, tôi cưới Phạm Đức Hòa", charStart: 64, charEnd: 111, proposition: "She married Phạm Đức Hòa on 21 March 1981.", label: "supported" },
  { id: "cal-son", file: "fictional-subject/letters/1982-05-10-minh-khang-codeswitch.md", quote: "Em đặt tên cháu là Phạm Minh Khang.", charStart: 80, charEnd: 115, proposition: "The child was named Phạm Minh Khang.", label: "supported" },
  { id: "cal-weight", file: "fictional-subject/letters/1982-05-10-minh-khang-codeswitch.md", quote: "Em đặt tên cháu là Phạm Minh Khang.", charStart: 80, charEnd: 115, proposition: "Minh Khang weighed four kilograms at birth.", label: "unsupported" },
  { id: "cal-plates", file: "fictional-subject/chat/2022-03-15-family-whatsapp.txt", quote: "I will bring the green plates.", charStart: 247, charEnd: 277, proposition: "Someone said they will bring the green plates.", label: "supported" },
  { id: "cal-plates-origin", file: "fictional-subject/chat/2022-03-15-family-whatsapp.txt", quote: "I will bring the green plates.", charStart: 247, charEnd: 277, proposition: "The plates were made in Huế in 1972.", label: "unsupported" },
  { id: "cal-lunch", file: "fictional-subject/chat/2022-03-15-family-whatsapp.txt", quote: "Sunday lunch is for Minh Khang, Thu Hà, Minh Đức, and me.", charStart: 868, charEnd: 925, proposition: "Sunday lunch includes Minh Khang and the writer.", label: "supported" },
  { id: "cal-minh", file: "fictional-subject/chat/2022-03-15-family-whatsapp.txt", quote: "I am Minh Đức, the nephew in Sydney, not Minh Khang.", charStart: 353, charEnd: 405, proposition: "The speaker is Minh Khang.", label: "contradicted" },
  { id: "cal-helen", file: "fictional-subject/chat/2022-03-15-family-whatsapp.txt", quote: "These words are Helen Carter's, not Mai Linh Tran's.", charStart: 465, charEnd: 517, proposition: "Mai Linh said these words herself.", label: "contradicted" },
];

export function agreement(pairs: readonly { human: HumanJudgeLabel; judge: HumanJudgeLabel | "conflict" }[]): { numerator: number; denominator: number; value: number } {
  const denominator = pairs.length;
  const numerator = pairs.filter((pair) => pair.human === pair.judge).length;
  return { numerator, denominator, value: denominator === 0 ? 0 : numerator / denominator };
}
