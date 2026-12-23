/**
 * Life topics for the weekly story prompt. `covered` is a Postgres case-insensitive pattern: a published story that
 * matches it already speaks to the topic, so that prompt is skipped. A rough guide only; a miss costs one repeat ask.
 */
export const STORY_TOPICS: ReadonlyArray<{ en: string; vi: string; covered: string }> = [
  { en: "What was your childhood home like?", vi: "Ngôi nhà thời thơ ấu của mẹ như thế nào?", covered: "childhood|grew up|thời thơ ấu|hồi nhỏ|lớn lên" },
  { en: "Who taught you to cook, and what was the first dish?", vi: "Ai dạy mẹ nấu ăn, và món đầu tiên là gì?", covered: "cook|recipe|nấu|công thức" },
  { en: "How did you meet the person you married?", vi: "Mẹ gặp người bạn đời của mình như thế nào?", covered: "wedding|married|đám cưới|cưới|kết hôn" },
  { en: "What was your first job like?", vi: "Công việc đầu tiên của mẹ ra sao?", covered: "my (first )?job|worked as|started teaching|đi làm|công việc|đi dạy" },
  { en: "Which friend do you still think about, and why?", vi: "Người bạn nào mẹ vẫn nhớ đến, vì sao?", covered: "my friend|best friend|bạn thân|người bạn" },
  { en: "What was a hard year, and what got you through it?", vi: "Năm nào khó khăn nhất, và điều gì giúp mẹ vượt qua?", covered: "hard (year|time)|difficult|khó khăn|vất vả" },
  { en: "What did your own parents often say to you?", vi: "Ông bà hay dặn mẹ điều gì?", covered: "my (mother|father|parents) (said|told)|bà ngoại|ông ngoại|bố mẹ (tôi )?dặn" },
  { en: "What was the happiest ordinary day you remember?", vi: "Ngày bình thường nào làm mẹ vui nhất?", covered: "happiest|vui nhất|hạnh phúc" },
  { en: "What is a journey you would tell again?", vi: "Chuyến đi nào mẹ muốn kể lại?", covered: "journey|trip|travelled|chuyến đi|đi du lịch|về quê" },
  { en: "How did you celebrate the new year?", vi: "Ngày Tết ở nhà mẹ ngày xưa thế nào?", covered: "new year|christmas|tết|giao thừa" },
  { en: "What would you like your grandchildren to know?", vi: "Mẹ muốn con cháu biết điều gì?", covered: "grandchild|grandson|granddaughter|con cháu|cháu nội|cháu ngoại" },
  { en: "What song or story do you return to?", vi: "Bài hát hay câu chuyện nào mẹ vẫn nhớ?", covered: "\\msong\\M|bài hát|câu chuyện cổ|hát ru" },
];
