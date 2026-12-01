# Test subjects for voice and memory checks

Checked on 1 December 2026. Research only. No code was changed.

No recording got a full PASS. A PASS needs a deceased speaker, a clear free licence, at least 3 minutes of that person’s own speech, and about 16 kHz of real speech bandwidth. The best files are legal and long. Their useful speech band sits nearer 8 kHz than 16 kHz, or many people share the file.

NASA oral-history audio for Sally Ride, Neil Armstrong and John Glenn is not on the public NASA site. The Johnson Space Center history note says those recordings are held at the University of Houston–Clear Lake. The transcripts are online. They are US government works.

## Ranked results

| Rank | Name | Died | Audio file | Licence evidence | Duration | Sample rate | Speech type | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Frank Borman | 7 Nov 2023 | [BormanFF_4-13-99.mp4](https://archive.org/download/Oral-History_Borman_04-13-99/BormanFF_4-13-99.mp4) | [Item page, CC0 tag](https://archive.org/details/Oral-History_Borman_04-13-99) | 1 h 20 min 34 s | 48 kHz, stereo, AAC 125 kb/s | Oral-history interview | WEAK |
| 2 | James McDivitt | 13 Oct 2022 | [Part 6 mp4](https://archive.org/download/Oral-History_McDivitt_06-29-99/McDivittJA_6-29-99_Part-6.mp4) | [NASA media rules](https://www.nasa.gov/nasa-brand-center/images-and-media/) | Part 6 is 14 min 56 s. Six parts are about 3 h 28 min | Part 6: 48 kHz, stereo, AAC 189 kb/s | Oral-history interview | WEAK |
| 3 | Ruth Bader Ginsburg | 18 Sep 2020 | [17-1618.mp3](https://www.supremecourt.gov/media/audio/mp3files/17-1618.mp3) | [Court notice, 28 Sep 2010](https://www.supremecourt.gov/publicinfo/press/pressreleases/pr_09-28-10) | 1 h 1 min 52 s | 48 kHz, mono, 64 kb/s | Oral argument, many speakers | WEAK |
| 4 | Walter Schirra | 2 May 2007 | [Part 2 mp4](https://archive.org/download/Oral-History_Schirra_12-0198/SchirraWM_12-1-98_Part-2.mp4) | [NASA media rules](https://www.nasa.gov/nasa-brand-center/images-and-media/) | Part 2 is 9 min 58 s. Part 1 is about 1 h 7 min and was not probed | Part 2: 48 kHz, stereo, AAC 125 kb/s | Oral-history interview, jet noise | WEAK |
| 5 | Antonin Scalia | 13 Feb 2016 | [14-981.mp3](https://www.supremecourt.gov/media/audio/mp3files/14-981.mp3) | [Court notice, 28 Sep 2010](https://www.supremecourt.gov/publicinfo/press/pressreleases/pr_09-28-10) | 1 h 35 min 4 s | 44.1 kHz, mono, 64 kb/s | Oral argument, many speakers | WEAK |
| 6 | John Glenn | 8 Dec 2016 | [491-AAF.mp3](https://archive.org/download/FirstSevenAstronautsPressConference/491-AAF.mp3) | [Item page, public-domain mark](https://archive.org/details/FirstSevenAstronautsPressConference) | Tape 1 is 33 min 6 s | 44.1 kHz, stereo, 128 kb/s | 1959 press conference, seven astronauts | FAIL |
| 7 | Sally Ride | 23 Jul 2012 | No verified speech file | NASA transcripts only | — | — | 2002 oral history, audio not online | FAIL |
| 8 | Neil Armstrong | 25 Aug 2012 | No verified speech file | NASA transcript only | — | — | 2001 oral history, audio not online | FAIL |

Licence basis for NASA and Court files is also [17 U.S.C. § 105](https://www.copyright.gov/title17/92chap1.html#105). A work of a US federal officer or employee, made as part of official duties, has no US copyright.

NASA also says an estate may still hold publicity rights in a name or likeness for commercial use. That note is on the [NASA media page](https://www.nasa.gov/nasa-brand-center/images-and-media/). These files are still federal works. A private test is not a merchandise use. Ask counsel before any public or commercial use.

## How the audio was checked

`curl -sIL` confirmed the Court files. Files under 200 MB were saved in `/tmp` and removed after `ffprobe`. The oral-history videos are 0.3–4.3 GB. Those were probed by remote `ffprobe`. Bandwidth was measured on a 12–15 second extract. A high-pass at 8, 12 and 15 kHz was compared with the full band. Speech is naturally stronger below 4 kHz. The test looks for real energy above 12–15 kHz, not a flat spectrum.

One remote probe of McDivitt part 1 and Schirra part 1 was aborted. Their sample rates are not claimed.

## Frank Borman

**Verdict: WEAK.** This is the best English file for a warm-conversation test. The rights tag is explicit. The setting is an interview. The bandwidth does not clearly reach 16 kHz.

- Died 7 November 2023 in Billings, Montana, aged 95. [NASA statement](https://www.nasa.gov/news-release/nasa-administrator-honors-life-of-apollo-astronaut-frank-borman/).
- File uploaded by `john.l.stoll@nasa.gov`. The item carries a CC0 1.0 tag. Direct file: `https://archive.org/download/Oral-History_Borman_04-13-99/BormanFF_4-13-99.mp4`.
- `ffprobe`: 1 h 20 min 34 s, AAC-LC, 48 kHz, stereo, 125 kb/s, video 1280×720.
- A 15 s extract at 10 minutes was quiet (mean −42 dB). Energy above 8 kHz was about 30 dB down. A 12 s extract at 40 minutes was louder (max −14.8 dB). Energy above 8 kHz was still about 12 dB down at the peak, and about 21 dB down above 15 kHz. Treat the useful band as about 8 kHz, with a weak tail.
- Speech type: two-person oral history. Catherine Harwood interviews Borman in Las Cruces, New Mexico, on 13 April 1999. No music bed is described. The two channels were not compared. Schirra’s file, from the same upload style, was dual mono.

**Facts**

- Public-domain bio: [NASA statement, 9 Nov 2023](https://www.nasa.gov/news-release/nasa-administrator-honors-life-of-apollo-astronaut-frank-borman/). US government work.
- First-person transcript: [Borman, 13 April 1999](https://www.nasa.gov/wp-content/uploads/2024/11/bormanf-4-13-99.pdf). US government work.
- Wikipedia, secondary: [Frank Borman](https://en.wikipedia.org/wiki/Frank_Borman). CC BY-SA 4.0.

**Questions the sources can answer**

1. Where was this interview held? Las Cruces, New Mexico, on 13 April 1999.
2. What did he think when Sputnik launched? He was teaching at West Point. He had not thought about rockets. The launch shocked him. He feared the Soviet Union had gained a lead.
3. Did he fly the rocket-boosted F-104 he helped plan? No. He left for NASA before that aeroplane flew.
4. Why did he join NASA? He wanted to take part in Apollo and beat the Russians. He did not want to be the first person on the Moon. He says that after Apollo 11 the mission was over.
5. What did General Curtis LeMay tell the new astronauts? They were warriors in a Cold War. Their job was to do good for the country and make the Air Force look good.

**Questions these sources do not answer**

1. What did he eat on the morning of 13 April 1999?
2. What is the street address of the Las Cruces interview?
3. What were his last words on 7 November 2023? NASA records the date, the city and his age. It does not record last words.

## James McDivitt

**Verdict: WEAK.** The interview is the right kind of speech. The item has no licence tag. The measured part is band-limited. Five of the six parts were not probed.

- Died 13 October 2022 in Tucson, Arizona, aged 93. [NASA correction](https://www.nasa.gov/news-release/correction-apollo-astronaut-james-mcdivitt-dies-at-age-93/).
- Uploader `john.l.stoll@nasa.gov`. Item: [Oral-History_McDivitt_06-29-99](https://archive.org/details/Oral-History_McDivitt_06-29-99). No licence field. The same account tagged the Borman file CC0. NASA’s media page says NASA audio is generally not copyrighted. Treat this as a federal work. The missing tag is a paperwork gap.
- Part 6, probed: 14 min 56 s, AAC-LC, 48 kHz, stereo, 189 kb/s, video 1920×1080. A 15 s extract at 2 minutes had a strong full-band peak (max −6.1 dB). From 8 kHz upward the peak stayed near −24 to −29 dB. That pattern looks like a noise floor, not a 16 kHz speech band.
- Archive.org lengths for the other parts, not probed: part 1, 2329.76 s; part 2, 2358.52 s; part 3, 2095.59 s; part 4, 2435.5 s; part 5, 2360.23 s. With part 6, the set is 12475.8 s, about 3 h 28 min. File names follow `McDivittJA_6-29-99_Part-N.mp4` on the same item.
- Speech type: Doug Ward interviews McDivitt at Elk Lake, Michigan, on 29 June 1999. Two speakers. No music bed is described.

**Facts**

- Public-domain bio: [NASA, 17 Oct 2022](https://www.nasa.gov/news-release/correction-apollo-astronaut-james-mcdivitt-dies-at-age-93/).
- First-person transcript: [McDivitt, 29 June 1999](https://www.nasa.gov/wp-content/uploads/2025/08/mcdivittja-6-29-99.pdf).
- Wikipedia: [James McDivitt](https://en.wikipedia.org/wiki/James_McDivitt). CC BY-SA 4.0.

**Questions the sources can answer**

1. Why did he join the Air Force before he finished college? He had no money. The Korean War made the draft likely. He joined so he could enter pilot training.
2. Had he flown before he joined? No. He had never been in an aeroplane. He was accepted for pilot training before his first ride.
3. How many combat missions did he fly in Korea? 145, in F-86s. The last was 2 hours after the armistice. He did not want to be shot down after the war.
4. Was flying natural for him? He says yes. He was the first in his class to fly solo, ahead of men who already had 100 hours.
5. Where did he graduate first in his class? The University of Michigan, aeronautical engineering, 1959. The NASA death notice states the degree and the class rank.

**Questions these sources do not answer**

1. What was the name of his first flight instructor?
2. What did he eat before the 145th mission?
3. What did he say to his family on the morning of 13 October 2022? The death notice says he died in his sleep in Tucson. It gives no last conversation.

## Ruth Bader Ginsburg

**Verdict: WEAK.** This is the best woman in the set. The 2019 Court file has more energy above 15 kHz than the NASA interviews. The file is a courtroom argument. Many people speak. Her turns are questions, not a life story.

- Died on the evening of 18 September 2020 at her home in Washington, D.C., aged 87, from complications of metastatic pancreas cancer. [Court release](https://www.supremecourt.gov/publicinfo/press/pressreleases/pr_09-18-20). The [Federal Judicial Center](https://www.fjc.gov/history/judges/ginsburg-ruth-bader) gives the same date and place.
- Direct file: `https://www.supremecourt.gov/media/audio/mp3files/17-1618.mp3`. Case: Bostock v. Clayton County, argued 8 October 2019. `ffprobe`: 1 h 1 min 52 s, MP3, 48 kHz, mono, 64 kb/s. Encoder tag: TASCAM SS-Series.
- A 12 s extract at 6 min 40 s: full-band max −0.1 dB. Above 8 kHz, max −2.3 dB. Above 12 kHz, max −7.2 dB. Above 15 kHz, max −13.4 dB. Mean energy still falls with frequency. This file is the closest to a 16 kHz band. 64 kb/s can also add encoder noise, so do not treat the top end as clean studio audio.
- Speech type: nine-justice oral argument plus counsel. Not a single-speaker interview. Her own speech is a set of questions inside the hour. The transcript is [17-1618_2a34.pdf](https://www.supremecourt.gov/oral_arguments/argument_transcripts/2019/17-1618_2a34.pdf).
- Oyez copies of opinion announcements were rejected. A Commons file of the Ledbetter announcement claims a government-work status, but the embedded metadata names Oyez and CC BY-NC 4.0. That licence is outside the allowed set.

**Facts**

- Public-domain bio: [FJC page](https://www.fjc.gov/history/judges/ginsburg-ruth-bader). The Center is a federal body.
- First-person speech on the tape is legal argument, not a memoir. The Court transcript matches the audio. It does not tell her life story.
- Wikipedia: [Ruth Bader Ginsburg](https://en.wikipedia.org/wiki/Ruth_Bader_Ginsburg). CC BY-SA 4.0.

**Questions the FJC page and the death release can answer**

1. Where and when was she born? Brooklyn, New York, 15 March 1933.
2. Where did she earn her law degree? Columbia Law School, LL.B., 1959. She also attended Harvard Law School.
3. For whom did she clerk? Judge Edmund L. Palmieri, U.S. District Court for the Southern District of New York, 1959–1961.
4. When did she join the Supreme Court? Nominated 22 June 1993. Confirmed 3 August 1993. Commission 5 August 1993. Oath 10 August 1993.
5. Who survived her? The Court names her children Jane Carol Ginsburg and James Steven Ginsburg, four grandchildren, two step-grandchildren and one great-grandchild. Her husband, Martin David Ginsburg, died in 2010.

**Questions these sources do not answer**

1. What did she eat on a given morning in 2019?
2. What private name did she use for her husband at home?
3. What did she say to her grandchildren in her last week? The death release names the family. It does not quote a private farewell.

## Walter Schirra

**Verdict: WEAK.** The interview is conversational. The transcript itself records a jet overhead about once a minute. That noise hurts a clone sample. Only the short second file was probed.

- NASA’s [biographical page](https://www.nasa.gov/people/walter-m-schirra/) says he died on 2 May 2007. A NASA statement dated 3 May 2007 says he died “yesterday”, which matches 2 May. Some news reports say 3 May. Use the NASA biographical page.
- Item: [Oral-History_Schirra_12-0198](https://archive.org/details/Oral-History_Schirra_12-0198). No licence tag. Same NASA uploader as Borman. Treat it as a federal work, with the missing tag noted.
- Part 2, probed: 9 min 58 s, AAC-LC, 48 kHz, stereo, 125 kb/s. Left and right channels match. The difference signal is digital silence, about −91 dB. The stereo file is one mix, copied to both channels.
- A 15 s extract at 2 minutes was loud (mean −21.2 dB, max −6.9 dB). Above 8 kHz the peak was 10 dB down. Above 15 kHz the peak was 21 dB down. Strong speech energy is below about 8–12 kHz.
- Part 1 length on Archive.org is 4045.87 s, about 1 h 7 min. Sample rate was not probed. The remote probe was aborted.
- Speech type: Roy Neal interviews Schirra in San Diego on 1 December 1998. Jets pass about once a minute. They stop and restart around the noise. No music bed.

**Facts**

- Public-domain bio: [NASA, Walter M. Schirra](https://www.nasa.gov/people/walter-m-schirra/).
- First-person transcript: [Schirra, 1 December 1998](https://www.nasa.gov/wp-content/uploads/2025/08/schirrawm-12-1-98.pdf).
- Wikipedia: [Wally Schirra](https://en.wikipedia.org/wiki/Wally_Schirra). CC BY-SA 4.0.

**Questions the sources can answer**

1. Where and when was he born? Hackensack, New Jersey, 12 March 1923. The NASA page states this.
2. What did his parents do after the First World War? They barnstormed in a Curtiss Jenny. His mother wing-walked until he was “in the hangar”, meaning until she was pregnant with him.
3. Why did he choose the Naval Academy? He had wanted West Point. He saw a naval aviator in green uniform and gold wings and chose the Navy instead.
4. What did he tell the astronaut selection panel? “No way! I’m an aviator. I’m a hotshot flyboy. I’m a test pilot.”
5. What did his wife want that evening? He says Jo wanted him home for dinner.

**Questions these sources do not answer**

1. What did Jo cook that night?
2. What is the serial number of the Jenny in the museum he mentions?
3. What time did he die on 2 May 2007? The NASA page gives the date, not the hour.

## Antonin Scalia

**Verdict: WEAK.** The file is an official Court recording. The 2015 encode has less high-frequency energy than Ginsburg’s 2019 file. Many speakers share the hour.

- Died 13 February 2016. The Court’s [release that day](https://www.supremecourt.gov/publicinfo/press/pressreleases/pr_02-13-16) says he “has passed away”. The [FJC](https://www.fjc.gov/history/judges/scalia-antonin) says he died that day in Shafter, Texas.
- Direct file: `https://www.supremecourt.gov/media/audio/mp3files/14-981.mp3`. Fisher v. University of Texas at Austin, argued 9 December 2015. `ffprobe`: 1 h 35 min 4 s, MP3, 44.1 kHz, mono, 64 kb/s. HEAD check: 45,642,284 bytes, `audio/mpeg`.
- A 15 s extract at 10 minutes: full-band mean −26.4 dB. Above 8 kHz, mean −47.9 dB. Above 12 kHz, mean −53.7 dB. Above 15 kHz, mean −60.5 dB. The useful band is well under 16 kHz.
- Speech type: oral argument. Scalia and Ginsburg are both on this bench. Neither speaks alone for the whole file.

**Facts**

- Public-domain bio: [FJC page](https://www.fjc.gov/history/judges/scalia-antonin).
- First-person material on the tape is legal argument. Transcript: [14-981_onjq.pdf](https://www.supremecourt.gov/oral_arguments/argument_transcripts/2015/14-981_onjq.pdf).
- Wikipedia: [Antonin Scalia](https://en.wikipedia.org/wiki/Antonin_Scalia). CC BY-SA 4.0.

**Questions the FJC page can answer**

1. Where and when was he born? Trenton, New Jersey, 11 March 1936.
2. What were his degrees? Georgetown, B.A., 1957. Harvard Law School, LL.B., 1960.
3. What was his Justice Department post? Assistant attorney general, Office of Legal Counsel, 1974–1977.
4. When did he join the Supreme Court? Confirmed 17 September 1986. Commission 25 September 1986. Oath 26 September 1986.
5. Where did he die? Shafter, Texas, on 13 February 2016.

**Questions these sources do not answer**

1. What did he eat at the ranch on 12 February 2016?
2. What was his childhood pet’s name?
3. What did he say to his wife by phone that week? The Court statement sends condolences to Maureen and the family. It quotes no private call.

## John Glenn

**Verdict: FAIL for the only downloadable NASA speech file that was probed.** The 1997 oral history is the right kind of interview. Its audio is not online.

- Died Thursday 8 December 2016 at the Ohio State University Wexner Medical Center in Columbus. [NASA page](https://www.nasa.gov/people/john-glenn/).
- Probed file: first of the Mercury Seven press conference, 9 April 1959, digitised by the Johnson Space Center audio control room. Direct file: `https://archive.org/download/FirstSevenAstronautsPressConference/491-AAF.mp3`. Public-domain mark on the [item](https://archive.org/details/FirstSevenAstronautsPressConference). Uploader `john.l.stoll@nasa.gov`.
- `ffprobe`: 33 min 6 s, MP3, 44.1 kHz, stereo, 128 kb/s. A 12 s extract at 2 minutes: above 8 kHz the mean is about 29 dB down. Above 15 kHz the mean is about 44 dB down. This is a 1959 tape. It fails the 16 kHz bar. Seven astronauts and the press share the tape. Glenn does not have a clean solo track.
- Tape 2 on the same item is `492-AAF.mp3`, about 36 min in the Archive.org length field. It was not probed.
- The 25 August 1997 oral history, interviewer Sheree Scarborough, is a transcript only: [glennjh-8-25-97.pdf](https://www.nasa.gov/wp-content/uploads/2025/08/glennjh-8-25-97.pdf). Ohio State University also hosts later Glenn interviews as MP3 files. The Knowledge Bank says its items are in copyright unless a rights note says otherwise. Those files were rejected.
- A private Archive.org upload titled “John Glenn Raw Interview” carries a public-domain mark, but the uploader is a Yahoo address, not NASA. That file was rejected as unclear rights.

**Facts, from the 1997 transcript and the NASA page**

- Public-domain bio: [NASA, John H. Glenn](https://www.nasa.gov/people/john-glenn/).
- First-person transcript: [Glenn, 25 August 1997](https://www.nasa.gov/wp-content/uploads/2025/08/glennjh-8-25-97.pdf). The matching audio was not found online.
- Wikipedia: [John Glenn](https://en.wikipedia.org/wiki/John_Glenn). CC BY-SA 4.0.

**Questions the 1997 transcript can answer**

1. Did the Wright brothers shape his wish to fly? He says no, not in particular. Lindbergh’s 1927 flight, when Glenn was about six or seven, mattered more in his town.
2. What light aeroplane did he learn in? A 65-horsepower Taylorcraft with a Lycoming engine, under the Civilian Pilot Training scheme, while he was at college.
3. How much time did he log in the Corsair? More than 3,000 hours. He says that was more than in any other aeroplane.
4. Did he fly air-to-air combat in the Second World War? No. That work was close air support and ground attack. His first air-to-air combat was in Korea, in an F-86, on an exchange with the Air Force.
5. Where was the 1997 interview? The Astronaut Selection Office at the Johnson Space Center, Houston, 25 August 1997.

**Questions this transcript does not answer**

1. What did he eat on the morning of the Friendship 7 flight?
2. What was the name of his first Taylorcraft instructor?
3. What did he say to his family on 8 December 2016? The NASA page gives the place and date of death. It gives no last conversation.

## Sally Ride

**Verdict: FAIL.** The life interview exists as a NASA transcript. A matching public audio file was not found.

- Died 23 July 2012, aged 61. [NASA Science tribute](https://science.nasa.gov/people/sally-ride/). [JPL](https://www.jpl.nasa.gov/news/astronaut-educator-sally-ride-passes-away/) said the same day that she died on Monday 23 July.
- Transcripts: [22 October 2002](https://www.nasa.gov/wp-content/uploads/2024/11/ridesk-10-22-02.pdf) and [6 December 2002](https://www.nasa.gov/wp-content/uploads/2024/11/ridesk-12-6-02.pdf). NASA warns that Ride amended the answers, so the transcript does not exactly match the tape.
- The JSC audio collection on Archive.org, uploaded by NASA staff, includes STS-7 mission audio with a public-domain mark: [STS-7](https://archive.org/details/STS-7). The description calls it mission audio. It was not downloaded or probed. Mission audio is usually several voices on a radio loop. It is not a substitute for the 2002 interview.
- YouTube, C-SPAN and university lectures were not used.

**Facts**

- Public-domain bio: [NASA Science, Sally Ride](https://science.nasa.gov/people/sally-ride/).
- First-person transcript: [Ride, 22 October 2002](https://www.nasa.gov/wp-content/uploads/2024/11/ridesk-10-22-02.pdf).
- Wikipedia: [Sally Ride](https://en.wikipedia.org/wiki/Sally_Ride). CC BY-SA 4.0.

**Questions the 22 October 2002 transcript can answer**

1. How did she learn that NASA would take women? She saw an advertisement in the Stanford student newspaper, placed for NASA by the Center for Research on Women. The class was 1978.
2. Who called to say she was selected? George W. S. Abbey, very early in the morning California time. She believed he made the good-news calls himself.
3. When was the class told to report? She remembers January 1978 for the selection news, and July for reporting to Houston. Thirty-five people were in the class.
4. How did the date fit her doctorate? Her thesis defence was in late June. She defended, got in the car and drove to Houston.
5. Did the publicity stay heavy? She says the early burst of interviews passed, and it was not a lasting burden.

**Questions this transcript does not answer**

1. What she said to Tam O’Shaughnessy on the morning of the Abbey call. The transcript says friends and family were asleep. It does not quote that later conversation.
2. The name of the Stanford newspaper.
3. Her last words on 23 July 2012. The NASA tribute gives the date and age. It does not give a private farewell.

## Neil Armstrong

**Verdict: FAIL.** The 2001 oral history is a transcript only. A short Apollo 11 press-conference reel was downloaded. That reel has no usable speech.

- Died 25 August 2012, aged 82, after complications from cardiovascular bypass surgery. [NASA biographical page](https://www.nasa.gov/people/neil-a-armstrong/). The [NASA biographical PDF](https://www.nasa.gov/wp-content/uploads/2016/01/armstrong_neil.pdf) gives the same date. Born 5 August 1930 in Wapakoneta, Ohio.
- Transcript: [19 September 2001](https://www.nasa.gov/wp-content/uploads/2015/02/62281main_armstrong_oralhistory.pdf). Interviewers Stephen E. Ambrose and Douglas Brinkley, Houston. The audio is not on the NASA oral-history site.
- NASA staff uploaded an Apollo 11 press-conference set: [Apollo-11-Press-Conference](https://archive.org/details/Apollo-11-Press-Conference). It has no licence tag. One reel small enough to fetch in full, `Apollo-11-Press-Conference_L004927_FR-7669B.mp4`, is 4 min 31 s, AAC, 44.1 kHz, stereo, 127 kb/s. Every 8-second slice from the start to 4 minutes sits near −63 dB mean and −46 dB max. That reel is hiss, not speech. Other reels were not downloaded. Do not treat this set as a verified Armstrong voice file.
- A SoundCloud copy of the 2001 interview was rejected. The uploader is a private account.

**Facts**

- Public-domain bio: [NASA, Neil A. Armstrong](https://www.nasa.gov/people/neil-a-armstrong/).
- First-person transcript: [Armstrong, 19 September 2001](https://www.nasa.gov/wp-content/uploads/2015/02/62281main_armstrong_oralhistory.pdf).
- Wikipedia: [Neil Armstrong](https://en.wikipedia.org/wiki/Neil_Armstrong). CC BY-SA 4.0.

**Questions the 2001 transcript can answer**

1. Does he remember his first visit to the National Air Races? He says he was two. He has no memory of it.
2. Does he remember his first aeroplane ride, in a Ford Trimotor at about age six? He says he does not.
3. Did schoolboys talk about pilots? Yes. He says schoolboys talked about heroes of flight.
4. Where was the interview? Houston, 19 September 2001, for the Johnson Space Center Oral History Project.
5. Where and when was he born? Wapakoneta, Ohio, 5 August 1930, on the NASA biographical page.

**Questions these sources do not answer**

1. The colour of the Ford Trimotor. He says he does not remember the ride.
2. What he ate on the morning of 20 July 1969. This opening of the transcript does not say.
3. His last words on 25 August 2012. The NASA page gives the cause in general terms. It does not quote a farewell.

## People named in the brief who were not given a file

**Colin Powell**, died 2021, and **Madeleine Albright**, died 2022, were not given a verified audio file. The State Department archive at `2001-2009.state.gov` returned HTTP 403 from this network. Commercial radio interviews hosted on that site would be broadcaster copyright even if the pages opened. No other direct federal file was confirmed. Their death dates were not opened from a primary page in this pass, so they are not in the table.

**Gene Kranz** was not researched. The brief says he is living.

**Katherine Johnson** died 24 February 2020. The long oral history is held by The HistoryMakers, which claims copyright and requires permission. NASA library hits for her name are tributes and funeral coverage, not a clean solo interview. She is not a candidate.

## Vietnamese findings

**None found.**

No deceased Vietnamese-speaking public figure met both the rights bar and the quality bar.

Near-misses:

1. **Hồ Chí Minh** recordings exist, including on Wikimedia Commons. He is excluded. The brief bars politically sensitive Vietnamese leaders. The clips are also short or formal, and some rights claims are disputed.
2. **Wikimedia Vietnamese pronunciation files**, including Lingua Libre readings by living volunteers, are a few seconds of a living speaker saying one word. They are not a deceased person’s voice.
3. **Lê Văn**, a former VOA Vietnamese editor, died on 23 October 2021 according to a BBC Vietnamese report. A VOA page describes a 2005 interview with him. A direct audio file, its length, its sample rate and proof that the programme contains no third-party copyrighted material were not verified. VOA’s own terms say that material produced only by VOA is in the public domain, and that AP, Reuters and AFP material inside a programme is not. [VOA Learning English terms](https://learningenglish.voanews.com/p/6021.html).
4. **Internet Archive airchecks** of VOA Vietnamese shows do not state a free licence. They can include music. They were rejected.
5. **UC Irvine Vietnamese American Oral History Project** and the **Texas Tech Vietnam Archive** are university collections. The brief rejects university-owned recordings.
6. **Library of Congress Veterans History Project** items keep the donor’s copyright unless a page says the item is dedicated to the public domain. No such page was found for a deceased person speaking Vietnamese at length.
7. **Radio Free Asia** is not a federal public-domain source. USAGM says RFA content is copyrighted by RFA.
8. **Thích Nhất Hạnh** was not considered. The brief bars revered religious figures.

## Recommendation

Use these three English subjects for the first private test:

1. **Frank Borman.** One CC0 file. One long oral history. A NASA transcript with dates and quotes. The bandwidth is the weak point.
2. **James McDivitt.** Same interview style, and a much longer set. Confirm the missing licence tag with counsel if you want a second written record. Probe parts 1–5 before you cut a clone sample. Only part 6 was measured.
3. **Ruth Bader Ginsburg.** She is the woman in the set. Her 2019 Court file has the widest measured band. Cut only her questions. Do not expect a warm family conversation from this tape.

Keep **Walter Schirra** as a spare man. Skip the seconds where the transcript says a jet is passing.

Do not use the 1959 Glenn press conference, the silent Apollo 11 reel, or any Ride or Armstrong audio until a clean file is found. Their transcripts can still build “unknown stays unknown” tests. They cannot train a voice until the tape is in hand.

**Vietnamese: none found.**

Do not clone a living person. Do not use a YouTube re-upload, a C-SPAN copy, an Oyez BY-NC file, or a university oral history for this test.
