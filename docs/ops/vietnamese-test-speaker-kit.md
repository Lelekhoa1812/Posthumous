# Vietnamese test speaker kit

ADR 0009 Amendment 1 allows a consenting adult Vietnamese speaker to act as a test memorial. This kit covers what to sign, what to record, what to write, and where to put the files. Plan on about 90 minutes in total, spread over three days.

The goal is to test three things in Vietnamese: whether the cloned voice sounds like you, whether the memorial remembers your stories accurately, and whether its replies sound like the way you talk.

## 1. Consent note (sign before recording)

Copy this into a file named `consent.md` in your folder (section 5) and type your name and the date at the end.

> I, ______, agree that the Posthumous team may use my voice recordings and the stories I write for private, non-commercial quality testing of voice cloning, memory and speaking style.
>
> - My voice may be cloned with Fish Audio and MiniMax. Clone labels start with `pr-test-`.
> - My recordings and stories stay on the team's test database branch and test storage only. They are never committed to git, published, or used commercially.
> - Every playback of the clone is labelled as AI.
> - I can withdraw at any time by telling the team. Within 7 days the team deletes my clones at each provider and my data from test storage.
> - Anyone I name in my stories is either given a made-up name or has agreed to be included.
>
> Signed: ______ Date: ______

## 2. Recording setup

- Room: a quiet, soft-furnished room such as a bedroom. Turn off fans, air conditioning, TV and music. No background music at all: the voice gate rejects music beds.
- Device: a phone voice-memo app is fine. Hold the phone 20–30 cm from your mouth and slightly to the side.
- Format: WAV, mono, 48 kHz if possible. If your phone saves `.m4a`, convert it:

```bash
ffmpeg -i input.m4a -ac 1 -ar 48000 output.wav
```

- Level: speak at your normal volume and don't shout. Do a 10-second test first and play it back.
- Speak naturally. Use your usual words, your usual pace, and your own fillers (*à, ừ, thì, nhé…*). Don't try to sound like a newsreader. The aim is to capture how you really talk.

## 3. Recording sessions (three separate days)

Separate days matter. The voice gate holds out whole recordings to check that the clone matches you on a day it never heard.

### Session A: life stories (about 10 minutes, free speech)

Talk as if a grandchild had asked you. One file per topic, 1–3 minutes each:

1. *Hồi nhỏ mình sống ở đâu, nhà cửa ra sao?* Childhood home and hometown.
2. *Ba mẹ, anh chị em của mình là người thế nào?* Your parents and siblings.
3. *Chuyện đi học, thầy cô, bạn bè.* School, teachers and friends.
4. *Công việc đầu tiên, và công việc mình nhớ nhất.* Your first job and the one you remember most.
5. *Một chuyện vui hoặc buồn cười mà cả nhà hay nhắc.* A funny story the family retells.
6. *Một lần khó khăn, và mình đã vượt qua thế nào.* A hard time and how you got through it.

### Session B: talking to family (about 6 minutes)

Speak directly to three imagined listeners, using the address you would really use:

1. Your child (*con*): advice, a memory together, "I'm proud of you". About 2 minutes.
2. A grandchild, niece or nephew (*cháu*): a story from your youth. About 2 minutes.
3. A sibling or old friend (*anh/chị/em/bạn*): reminiscing. About 2 minutes.

Say who you are speaking to at the start of each file, for example *"Nói với con gái…"*.

### Session C: reading lines (about 4 minutes)

Read each line once, naturally, with a short pause between lines. These give the gate your real baseline for tone accuracy and line-length similarity.

Tone pairs (read slowly and clearly):

1. Ba nói ma cho con.
2. Ba nói mà cho con.
3. Ba nói má cho con.
4. Ba nói mả cho con.
5. Ba nói mã cho con.
6. Ba nói mạ cho con.
7. Con nhớ ăn cơm nhé.

Everyday lines:

8. Tối nay ba mẹ bà con ăn cơm nóng, kể chuyện tuần rồi rồi cười thật vui.
9. Con nhớ mang áo ấm, đội mũ, và đi bộ chậm quanh hồ khi trời se lạnh.
10. Hôm qua chị gửi ảnh bữa phở, bánh mì giòn, và ly cà phê sữa đá ngon lắm.
11. Mọi người ngồi sân, nghe ve kêu, hỏi nhau về công việc và kế hoạch cuối tuần.
12. Bác đọc số điện thoại, ngày sinh, địa chỉ cũ để lưu vào sổ ghi chép gia đình.
13. Trưa nắng, cả nhà nấu canh chua, xào rau, và mời ông bà ngồi mát trên hiên.

If you also speak English comfortably, add a 3-minute English story. It lets the team test the cross-language case.

## 4. Written stories (for memory and style)

Type these in Vietnamese the way you would write to family, in one `.txt` file per story:

- 12–20 short stories or letters, each 100–400 words. Cover the same topics as Session A, and add others such as food, festivals (Tết), places you lived, and moving or migration.
- Include real details where you're comfortable: years, ages ("năm 20 tuổi"), places, names (use made-up names for others), and what happened first and next. Detailed, checkable facts let the memory tests catch mistakes.
- Optionally include 2–3 small contradictions, the way real memory has them (for example, two different years for the same move). Mark them in `notes.md` so the team can test that both versions are shown.
- `family.md`: who's who. Names (or made-up names), their relation to you, and the address word each uses for you and you for them, for example *Lan, con gái: con gọi "mẹ", mẹ gọi "con"*.

## 5. Where to put the files

Put everything in one folder, then share it with the team privately (not by email or chat):

```
packages/evaluation/fixtures/consented/<alias>/
  consent.md
  family.md
  notes.md
  audio/session-a/*.wav
  audio/session-b/*.wav
  audio/session-c/*.wav
  stories/*.txt
```

`<alias>` is a short made-up name, for example `vi-speaker-1`. This folder is gitignored and is never committed.

## 6. What the team does with it

1. Builds a Vietnamese test memorial on the Neon `test` branch from the stories, using pseudonyms.
2. Clones the voice with Fish (and MiniMax once its key is set). Session A and B audio trains the clone. One full day's recording is held out for the likeness check.
3. Runs the strict gates: speaker similarity calibrated on your held-out recordings, tone error against your own Session C reading, round-trip intelligibility, and pace and pause match.
4. Asks you and two people who know your voice to take a blind listening test (real or clone), and to rate whether the replies sound like you.
5. Deletes everything on request.
