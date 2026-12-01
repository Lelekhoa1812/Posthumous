# Fictional subject corpus

This corpus is entirely fictional.

Trần Thị Mai Linh is not a real person. Every relative, friend, school, clinic, and letter in this folder is invented. Melbourne, Footscray, and Huế are real places used only as the setting.

Do not treat any file here as a record of a living or dead person. Do not treat the audio as a real voice. The audio files are synthetic text-to-speech fixtures. The manifest labels them `synthetic_tts_fixture`.

## Subject

- Display name: Trần Thị Mai Linh
- Australian name in the letters: Mai Linh Tran
- Born 12 March 1948 in Huế (her own words)
- A fictional cousin’s note says 1949. That disagreement is deliberate.
- Arrived in Melbourne on 14 February 1979
- Married fictional husband Phạm Đức Hòa on 21 March 1981
- Son: Phạm Minh Khang, born 4 May 1982 in Melbourne
- Daughter: Phạm Thu Hà, born 19 August 1986 in Melbourne
- Sister: Trần Thị Bích
- Nephew: Trần Minh Đức (also called Minh — not the same person as Minh Khang)
- Cousin: Trần Thị Mai (a lookalike, not a twin)
- Cousin: Trần Văn Quang (wrote the 1949 note)
- Friend: Helen Carter (third party — her words are not the subject’s words)
- Taught at the fictional Wattle Creek Primary School from 1988
- Retired on 13 December 2019
- Emails in this corpus use example.test or example.com only
- Phone numbers use the reserved fiction range 0491 570 xxx

## Audiences

- `family` — letters and the family chat the subject chose to share
- `friends` — Helen’s forwarded note
- `restricted` — the medical note, and the separate spouse-only capture file

A viewer outside an audience must not receive that audience’s private facts. The medical note and Helen’s move to Hobart are the sensitive examples.

## How the media was made

The English audio uses the macOS `say` voice Karen (`en_AU`). The Vietnamese audio uses the macOS `say` voice Linh (`vi_VN`). `afconvert` wrote both as 16 kHz mono 16-bit WAV. The `.truth.txt` file next to each WAV is the exact script.

The PNG cards were drawn with Swift and AppKit from the `.truth.txt` lines, in Georgia, on a cream card. ImageMagick was not installed.

## What this folder does not contain

There is no dubbed video file. There is no separate low-quality field recording and no overlapping mix. The 1999 note describes those conditions so the evaluation set has a source. The two audio files are clean synthetic readings.
