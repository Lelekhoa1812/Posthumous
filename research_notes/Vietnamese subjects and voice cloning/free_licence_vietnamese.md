# Free-licensed Vietnamese speech by deceased public figures

Research date: 2026-12-02. Purpose: private, non-commercial voice-clone and memory test.

Bottom line: no candidate meets all criteria (deceased confirmed, first-person Vietnamese speech of 3+ minutes, explicit free licence from the rights holder, single speaker or clean separation). Two Commons files and one archive.org item are the closest, and none is a deceased notable speaker. The main gap is that the Commons and archive.org searches were narrow (about 12 tool calls in total).

## Key question 1: Wikimedia Commons Vietnamese audio and video

### Takeaway
Commons has very little free-licensed Vietnamese speech. The "Audio files in Vietnamese" category has 4 files and none is a long interview by a deceased notable person. The "Videos in Vietnamese" category is mostly postal and government clips, plus VOA-related subcategories that were not opened.

### Cited Findings
- Category "Audio files in Vietnamese" (direct members, API query) contains: "Bài thơ Kiếp Lưu Vong.wav", "GoogleFansVN.wav", a US supermarket advert ("Buy two, get one free, Lee's Supermarket"), and a US military psyops recording ("Operation Wandering Soul ... Record by US military") — [Commons API](https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Audio_files_in_Vietnamese&cmtype=file)
- "Bài thơ Kiếp Lưu Vong.wav": reading of a poem by Nguyễn Viết Dũng, 70.66 s, 12.5 MB WAV, licence CC BY-SA 4.0 per the Commons template, uploader Hoàng Kỳ Bay, description "Own work" — [Commons file](https://commons.wikimedia.org/wiki/File:B%C3%A0i_th%C6%A1_Ki%E1%BA%BFp_L%C6%B0u_Vong.wav). Fails the length criterion (under 3 min). Nguyễn Viết Dũng's death date was not verified. Speaker and uploader may be different people, so the self-speech claim is unverified.
- "GoogleFansVN.wav": 21 s, CC BY-SA 4.0, uploader's own work, not a deceased speaker — [Commons file](https://commons.wikimedia.org/wiki/File:GoogleFansVN.wav). Rejected.
- "Videos in Vietnamese" direct members are postal-service and government clips (.ogv/.webm), an AAPI hate-crime PSA, and a Malaysian PM item (VOA). None was examined for a deceased first-person speaker. Subcategories: "Videos about COVID-19 in Vietnamese", "Videos with text in Vietnamese", "Videos by Galaxy Studio", "Videos by Terra X in Vietnamese", "Voice of America videos in Vietnamese" — [Commons API](https://commons.wikimedia.org/w/api.php?action=query&list=categorymembers&cmtitle=Category:Videos_in_Vietnamese&cmtype=subcat).
- The "Voice of America videos in Vietnamese" subcategory is the most promising unexamined lead. VOA material is a US federal government work, usually public domain in the US, but Commons requires freedom in both the US and Vietnam (see Key question 4).
- Categories "Speeches in Vietnamese", "Interviews of Vietnamese people", "Recordings of Vietnamese people", "Audio files of Vietnamese people" and "Interviews in Vietnamese" returned no members or no category. "Interviews in Vietnamese" returned an empty member list.
- Commons search for Vietnamese-language interview audio or video (filetype:audio and filetype:video, "phỏng vấn") returned almost entirely non-Vietnamese material. No Vietnamese deceased-speaker interview surfaced.

### Inferences
- Commons holds at most a handful of Vietnamese-language speech files, and these are short user uploads. The Commons route is unlikely to yield a 10-minute life interview.

### Gaps
- The Commons category search was not exhaustive. Vietnamese Wikipedia audio files (Tập tin: with "Vietnamese" spoken-word tags) and any Wikimedia Vietnam "Voice intro" recordings were not reached. The Commons API returned non-JSON (likely rate-limited) for the "Voice intro" and "Recordings" category checks, so those are unresolved.
- The VOA Vietnamese video subcategory and the Vietnamese Wikipedia audio were not opened.

## Key question 2: Internet Archive items with CC licences featuring Vietnamese speakers

### Takeaway
The archive.org `language:vie` plus CC-licence corpus is large (8,555 items in the first query, 2,783 audio items in the audio-only query), but it is dominated by music tapes, karaoke, films and text. Among the audio items I checked, none is a free-licensed first-person speech by a deceased public figure.

### Cited Findings
- The audio query (language:vie, mediatype:audio, licenseurl contains creativecommons) returned 2,783 items. The first 150 were mostly music tapes and karaoke, many under CC BY-ND 4.0 (not free for derivative use) — [archive.org advancedsearch](https://archive.org/advancedsearch.php?q=language%3Avie+AND+mediatype%3Aaudio+AND+licenseurl%3A*creativecommons*&fl%5B%5D=identifier&rows=150&output=json)
- "LÁ THƯ ĐÔNG KINH - THANH SĨ" (identifier 101-tang-thien-ngon), licence CC Public Domain Mark 1.0, uploaded 2026-01-20 by a user with the creator field "VĂN NGHIÊM". Over 100 MP3 files, many of them 2-20 minutes long. The description says it is a "Lá thư Đông Kinh của Ngài Thanh Sĩ", recited ("phụng ngâm") by "nhóm ĐGV PGHH" (a group). It is a Buddhist-themed group recitation, so it fails the single-speaker and religious-figure exclusions. Source: [archive.org metadata](https://archive.org/metadata/101-tang-thien-ngon). Recommend excluding under the religious-figure rule.
- "Vui Đời Nghệ Sĩ (1997)" (identifier vui-doi-nghe-si-1997), licence CC Public Domain Mark 1.0, MP3 235 s (3.9 min), 5.6 MB, no creator. The description is a title only, so the content (speech or song, speaker identity) is unknown. This is a gap to check by listening. Source: [archive.org metadata](https://archive.org/metadata/vui-doi-nghe-si-1997).
- "Hơi Thở Của Người Cha Không Tên" (identifier hoi-tho-cua-nguoi-cha-khong-ten), CC0, 2025. The description states it was "created ... guided by Suno", so it is AI-generated audio, not a real speaker. Rejected. Source: [archive.org metadata](https://archive.org/metadata/hoi-tho-cua-nguoi-cha-khong-ten).
- "Nguoi Ve Thanh Pho Luoi Guom Sam Hoi" (CC PDM), 27 s. Too short. Rejected.
- Items that carry a CC licence but are not free for this use: "Tư Duy Phản Biện" (CC BY-NC-ND 4.0, no uploader metadata). Rejected under NC. Several "Thích Thanh Từ" items (CC PDM) are religious-figure teachings. Rejected under the religious-figure rule. TV episode items under CC BY-NC-SA (minh2128 uploads) are NC.

### Inferences
- The `language:vie` CC audio corpus on archive.org is mostly commercial music tapes re-released under CC licences by uploaders who are not the rights holders. Those licences are doubtful, so treat them as unverified. Music tapes and karaoke are not speech in any case.
- A better search would filter for spoken-word collection names (for example "phỏng vấn", "tọa đàm", "hồi ký", "thuyết trình") and for uploader institutions, not by licence alone.

### Gaps
- Only the top 150 results of each query were read. The remaining ~2,600 audio items were not paged.
- No item was downloaded or measured with ffprobe, so sample rate and speaker count are unmeasured for all candidates.

## Key question 3: Open speech datasets with named deceased speakers

### Takeaway
Not checked in this session. From general knowledge, Common Voice and VIVOS use anonymous living volunteers, so they should be ruled out. This is unverified and needs a source check before use.

### Cited Findings
- None verified in this session.

### Inferences
- Open Vietnamese ASR and TTS datasets surfaced in a web search (for example the Hugging Face "viet-tts-dataset" and "Vietnamese_ASR_TestingData") were not inspected. The TTS dataset is generated by a TTS engine, and a search snippet notes it is not for commercial use. These are not named deceased speakers, so they are out of scope.

### Gaps
- Common Voice and VIVOS licence and speaker-anonymity terms were not checked.

## Key question 4: Vietnamese state media (VTV, VOV, Nhân Dân) under open licences

### Takeaway
Not checked directly. The Commons Vietnam copyright page explains why state-media material is unlikely to qualify under Commons rules.

### Cited Findings
- Commons requires that a work from Vietnam "must be in the public domain, or available under a free license, in both Vietnam and the United States" — [Commons: Copyright rules by territory, Vietnam](https://commons.wikimedia.org/wiki/Commons:Copyright_rules_by_territory/Vietnam)
- Standard term: "author's life + 50 years". Posthumous works follow Article 27 of the Law on Intellectual Property (since 26 April 2023). Performers' rights run "50 years counting from the year following the year of fixation". Producers of phonograms and broadcasters have related 50-year terms — same source.
- The page states that works by authors who died before 1 January 1948 are public domain in the US — same source.

### Inferences
- Under these rules, a recording of a deceased person's voice is usually still protected in Vietnam for 50 years or more after the speaker's death, or 50 years after fixation or broadcast for performers and broadcasters. A CC licence therefore has to come from the rights holder (the broadcaster, the family, or the uploader with authority). A licence from a third-party uploader is not enough.
- VTV, VOV and Nhân Dân are not known to publish under open licences. This is an expectation only and was not confirmed in this session.

### Gaps
- VTV, VOV and Nhân Dân licence terms were not searched. This is the main unresolved item for this question.

## Key question 5: Literary readings (LibriVox and similar)

### Takeaway
Not checked. LibriVox Vietnamese readings are generally made by living volunteers, so they should be ruled out. This is an expectation and was not confirmed.

### Gaps
- LibriVox Vietnamese catalogue not searched.
- The archive.org "AudioBook Library" items (CC0, text "book-..." identifiers) were seen in results. Their narrators were not identified. They are almost certainly not deceased public figures, but this was not checked.

## Objective check: candidate table

| Candidate | Person | Death confirmed | Licence (quoted) | Duration | Verdict |
|---|---|---|---|---|---|
| Bài thơ Kiếp Lưu Vong.wav (Commons) | Nguyễn Viết Dũng (reader) | Not verified | CC BY-SA 4.0 | 70.7 s | Rejected: under 3 min, speaker death unverified |
| LÁ THƯ ĐÔNG KINH (archive.org 101-tang-thien-ngon) | Thanh Sĩ (quoted author); group recitation | Not verified | CC PDM 1.0 | 100+ tracks | Rejected: multi-speaker group, religious-figure rule |
| Vui Đời Nghệ Sĩ 1997 (archive.org) | Unknown | Unknown | CC PDM 1.0 | 235 s | Gap: content and speaker unidentified |

## Overall gaps
- No candidate meets the criteria. The searches did not reach the Vietnamese Wikipedia biography stage, so no death dates were confirmed for any person.
- The free-licence claims for the archive.org items rest on the metadata licence field only. The rights holder was not confirmed for any item.
- No audio was downloaded or measured (ffprobe, sample rate, bandwidth, music or speaker check).
- Not searched: VTV/VOV/Nhân Dân licences, LibriVox Vietnamese, Common Voice and VIVOS licence terms, Vietnamese Wikipedia biographies, Wikidata death dates.
- Next steps to consider: (1) check the Commons "Voice of America videos in Vietnamese" subcategory for named deceased speakers with a Vietnamese-language interview; (2) search Vietnamese Wikipedia audio files for spoken-word recordings of deceased writers; (3) ask the rights holder of any promising archive.org spoken-word item to confirm the CC licence; (4) list the Vietnamese Wikipedia biography sources for shortlisted people once one is found.
