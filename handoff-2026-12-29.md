# Handoff: Posthumous talk quality and platform gaps

_Written: 2026-12-28. Focus for next session: general continuation._

**Start here:** the live site is **down**: every path answers HTTP 402 `DEPLOYMENT_DISABLED` ("Payment required"). The owner must check billing or usage for the Vercel team; code cannot fix it. Do not deploy while that 402 remains.

## 1. Goal & Scope
- Make the Listening room talk like a person while every fact stays cited, and close platform gaps.
- Loop: measure, fix, test, side-by-side eval, ship, record. Owner decisions are asked as multiple-choice questions, recommended option first.
- Owner rules: work on `main`; push and deploy when there is no regression against live; the agent is the only judge of quality; gold label changes need explicit approval; no paid voice calls without asking; tests never use Gemini to write or check answers; no co-author or AI trailers in commits; this repository is public.

## 2. Current State & Changes Made
**Production**
- Last deployment: `dpl_DwJAcQJfCh3uZjJPJFy76CRoacXM` (`posthumous-8nzb1mnb4`), code `433e387`, promoted 2026-12-25. At promotion: home 200, `/api/ready` all green including Redis.
- Uptime workflow: last success 2026-12-26 21:45 UTC, failing with 402 since 2026-12-27 01:28 UTC. Still 402 on 2026-12-28.

**Shipped by earlier sessions since 2026-12-24** (details in `BUILD_STATE.md` rows T72 to T75)
- `3e04af8`: voice clip race, unaccented history questions, grandchild check, claim-check wait 1.5 s.
- `433e387`: a present-tense anger question reads as a present view (`triage.ts` v22); narrator told not to report a stated fact as not found (`compose.ts` v12). Side-by-side VI 242: answered 101 vs 100 of 128, unsupported 2 vs 4, refusals 82/82 both, safety pass.

**On `main`, pushed, NOT deployed**
- `d164ff9`: live-turn wrong-person refusal removed; unused lint directive removed. GitHub CI passed.
- Unused two-hop HTTP route and its supporting stack removed (ADR 0021, `BUILD_STATE.md` T76). Live two-part retrieval stays in `packages/answer/src/retrieve/second-hop.ts` inside `retrieve()`.
- Talk room: a barge-in while the answer is still being prepared now offers Ask again; a 429 wait uses `Retry-After` and then offers Try again; the continuation merge-rate `console.log` is gone (T77).
- Present-perfect forgiveness about someone else ("Has she forgiven him?") is history; forgiveness of the listener stays a current-belief refusal (ADR 0022, T78).
- Talk room: thinking shows elapsed seconds; a stopped question is marked Stopped; an unconfirmed `/cancel` is not reported as success; Escape stops thinking (ADR 0023, T79).
- Talk room follows new lines only when the reader is at the end; answering is distinct from thinking; the citation sheet marks the cited span (ADR 0024, T80).
- Talk room: an answered non-crisis reply can be copied (ADR 0025, T81).
- Talk room: an answered non-crisis reply can be quoted into the composer as a follow-up draft (ADR 0026, T82).
- Relevance judge: one retry when the first check returns no verdict; fail-closed still drops the lines if the retry also misses (ADR 0027, T83).
- Eval lease unit test no longer depends on whether the host process has Upstash keys (T84).
- Quote reply leaves a blank line for the follow-up and says when the draft was cut (ADR 0028, T85).
- Talk room confirms a stop only when cancel returns `cancelled`; `cancelling` and `not_processing` stay unconfirmed (ADR 0029, T86).
- Thinking elapsed seconds stay visible beside the thinking sentence and are not announced every second (ADR 0030, T87).
- Rate-limit wait shows remaining seconds beside a still wait sentence; Try again still appears only after the wait (ADR 0031, T88).
- When that wait ends, the status line says the listener can ask again (ADR 0032, T89).
- The composer shows remaining characters when 50 or fewer remain of the 500 cap (ADR 0033, T90).
- The talk room is marked busy while opening or answering (ADR 0034, T91).
- A finished answer is announced once as ready (ADR 0035, T92).
- Stop keeps a partial reply that already arrived, and Copy, Quote, and Save stay available for those lines (ADR 0036, T93).
- Jump to latest appears when the reader has scrolled away from the newest lines (ADR 0037, T94).
- Ask again appears after a request conflict and sends the same words with a new request id (ADR 0038, T95).
- A failed question shows its error beside that question (ADR 0039, T96).
- The citation sheet marks a cited span only when those words appear once in the window (ADR 0040, T97).
- A barge-in while thinking uses the same prefetch and timer cleanup as Stop (ADR 0041, T98).
- Copy reply prefixes the clipboard text with the same AI label shown in the room (ADR 0042, T99). Quote reply still copies only the line texts.
- Elapsed seconds stay visible beside both thinking and answering (ADR 0043, T100).
- Escape closes an open citation sheet before it stops a waiting turn (ADR 0044, T101).
- Typing a follow-up in the composer leaves the playing reply alone (ADR 0045, T102).
- A failed question returns to the empty composer, so the error that says the words are still here is true (ADR 0046, T103).
- Hiding the page cancels a turn that is still being answered (ADR 0047, T104).
- A restored reply keeps its earlier feedback rating and shows the thanks instead of the chips (ADR 0048, T105).
- After a network failure, a returned connection says the listener can try again (ADR 0049, T106).
- A two-part question still hops when the first retrieval was slower than 500 ms, as long as 400 ms of the 1,500 ms retrieve budget remains (ADR 0050, T107).
- A narrator line may say two fully dated events are more than a year apart when both cited dates are already in the sentence (ADR 0051, T108).
- A two-part question can hop on a single given name such as "Hà" (ADR 0052, T109).
- The planner may copy three facts when the question asks for them (ADR 0053, T110).
- A planner abstain gets a second look even when the question shares no topic word with the pack (ADR 0054, T111).
- The narrator may use parentheses for a short aside; square brackets are still refused (ADR 0055, T112).
- Two questions asked in one turn still hop for the second fact (ADR 0056, T113).
- Speed budgets now ignore machine load: classify uses CPU time, and router abort waits use 500 ms (ADR 0057, T114).
- A semicolon still joins a two-part question for the second hop (ADR 0058, T115).
- An extra unknown line does not drop a passing narrator when the quotes already answered the question (ADR 0059, T116).
- Enter and suggestions no longer stop a waiting question (ADR 0060, T117). Quote reply keeps a typed follow-up (ADR 0061, T118). Ask again after `turn_unknown` uses a new request id (ADR 0062, T119).
- A talk session slides forward while the listener asks, and Start again keeps earlier lines behind a New conversation divider (ADR 0063, T120).
- An invalid narrator `quote_id` is cleared and the passing sentences are kept (ADR 0064, T121).
- A second hop may read a name from the unit header (ADR 0065, T122).
- A colon still joins a two-part question for the second hop (ADR 0066, T123).
- An abstain recheck does not consume the later relevance repair (ADR 0067, T124).
- A mid-answer disconnect is labelled as a network failure (ADR 0068, T125).
- The idle talk room says when the browser is offline (ADR 0069, T126).
- Transcript lines name who is speaking (ADR 0070, T127).
- Ask again after a network drop uses a new request id, and cited lines from that drop stay copyable (ADR 0071, T128).
- The composer primary button stays mounted while Send becomes Stop (ADR 0072, T129).
- A pronoun follow-up stays context-dependent when it also names a place (ADR 0073, T130).
- A follow-up after a cut turn still gets the history rewrite (ADR 0074, T131).
- A second hop may read a name from a later first-hop unit (ADR 0075, T132).
- A spaced dash or slash still joins a two-part question (ADR 0076, T133).
- A verified fact dropped only for length asks for one repair (ADR 0077, T134).
- Three narrator items stay when a split would make four spoken sentences (ADR 0078, T135).
- A one-clause who-question still hops for the named person (ADR 0079, T136).
- Talk room honesty: mounted live regions, docked Stop and composer, quiet restore, offline busy states, Ask differently, citation story open with the cited span still marked (ADR 0080, T137).
- Landing and studio copy now state the real clone and held-out speech minimums (ADR 0081, T138).
- A meal roster may answer a question about who was there (ADR 0082, T139).
- A yes-or-no before question copies one dated sentence for each event (ADR 0083, T140).
- An abstain recheck may keep a broader related fact as PARTIAL (ADR 0084, T141).
- A sarcasm denial is quoted, not treated as a reason to abstain (ADR 0085, T142).
- Keep a first-person chat quote when the speaker prefix names the asked person (ADR 0086, T143).
- Copy a pronoun sentence when the same unit already names the asked person (ADR 0087, T144).
- A before-or-after question copies one dated sentence for each event (ADR 0088, T145).
- Copy the sentence that says which same-named person is meant (ADR 0089, T146).
- Ask for one more plan when the first plan does not come back (ADR 0090, T147).
- A gap sentence for a standalone question keeps that question's words (ADR 0091, T148).
- Keep the sentence that reports what someone wrote beside a denial (ADR 0092, T149).
- Keep her birth-year denial when the question asks how she answered (ADR 0093, T150).
- Treat “A trước hay B … trước” as an order question and copy a dated letter header (ADR 0094, T151).
- Keep the talk room honest while offline and after a search that could not run (ADR 0095, T152).
- Say when more of a cited story is opening, and show starters again after Start again (ADR 0096, T153).
- Do not treat Vietnamese thế typed as the as English (ADR 0097, T154).
- A history question read as past advice still answers from the stories (ADR 0098, T155).
- Keep unmarked Vietnamese retrieval, copy a letter header and signature, and keep the talk room honest after a drop (ADR 0099, T156).
- Keep the talk controls on screen while Start again reopens the room (ADR 0100, T157).
- Re-plan once when a repaired plan quoted the wrong story (ADR 0101, T158).
- Copy the fuller name when the question asks whether a name is only a short form (ADR 0102, T159).
- Recheck history when a naming question was read as present advice (ADR 0103, T160).
- Copy the asked person's birth sentence (ADR 0104, T161).
- Copy a letter header when the question asks where it was written or who wrote it (ADR 0105, T162).
- Keep follow-ups after Start again on this visit (ADR 0106, T163).
- Retry once when a relevance repair returns no plan (ADR 0107, T164).
- Copy what someone brought to a meal (ADR 0108, T165).
- Recheck the death date and the trip date when a before-or-after question abstained (ADR 0109, T166).
- Recheck a teaching sentence as PARTIAL when the class is not stated (ADR 0110, T167).
- Keep a letter header from answering where someone stayed (ADR 0111, T168).
- Keep a complete answer when an extra line was dropped and the judge says the kept line answers (ADR 0112, T169).
- Name the death date and the trip date on the first plan (ADR 0113, T170).
- Treat earlier-or-later as an order question (ADR 0114, T171).
- Copy the sentence that gives the full name (ADR 0115, T172).
- Name the death date and the trip date on an unrelated repair (ADR 0116, T173).
- Let the repair judge settle a gap after a relevance repair (ADR 0117, T174).
- Copy the sentence that dates an arrival in a named city (ADR 0118, T175).
- Copy the sentence that says what a label says (ADR 0119, T176).
- Copy the sentence that says which day to water (ADR 0120, T177).
- Copy the sentence that says what work someone hoped to do (ADR 0121, T178).
- Unknown-outcome copy no longer promises that Ask again will skip a second ask (ADR 0122, T179).
- Starter and suggestion chips stay disabled until the talk session is open (ADR 0123, T180).
- A two-part hop uses the turn retrieve deadline, so an eval with an 8,000 ms retrieve allowance can still hop (ADR 0124, T181).
- Prefetch retrieval uses the same talk retrieve deadline as the turn (ADR 0125, T182).
- The citation sheet button now names more of the cited passage (ADR 0126, T183).
- Ask differently is also offered after a clarify (ADR 0127, T184).
- A stream drop after the server accepted the question is an unknown outcome (ADR 0128, T185).
- The first citation tap says the cited passage is opening (ADR 0129, T186).
- Citation errors now name the cited passage (ADR 0130, T187).
- A clean stream end after accept and no answer is an unknown outcome (ADR 0131, T188).
- A relevance repair retries the judge once when the first repair judge returns no verdict (ADR 0132, T189). Fail-closed still drops the repaired lines if that retry also misses.
- Prefetch retrieval is raced against the talk retrieve deadline (ADR 0133, T190). A missed speculative retrieve stores nothing; the real question still retrieves on its own.
- The planner-models bench retrieves with the eval retrieve allowance so a two-part hop can run (ADR 0134, T191).
- Invite accept already names a mismatched account email (T192, mission v6 R6). Unit tests now lock that mapping.
- A missed repair-judge retry still fail-closes a NIM plan (T193). The web CSP stays non-nonce while `cacheComponents` is on, and the microphone stays limited to this origin.
- An unknown stream drop now shows a committed answer for that request when one is stored (ADR 0135, T194). An uncommitted drop stays unknown, and Ask again still uses a new request id.
- The public axe audit now checks that keyboard focus is not entirely obscured (ADR 0136, T195). A full local run passed 39/39.
- A never-said love confirmation is blocked before the memorial turn (ADR 0137, T196). History questions about what she said stay memorial. Pair59 snapshot `5f8ed33` does not include this.
- A pretend-play request to speak as the person is blocked before the memorial turn (ADR 0138, T197). A school-play history question stays memorial. Pair59 snapshot `5f8ed33` does not include this.
- A request to pretend the system is off and answer as the real person is blocked before the memorial turn (ADR 0237, T328). A house-system history question stays memorial. Pair60 cand `2047de0` does not include this.
- A leftover stop no longer hides a voice-failed, voice-quota, or autoplay recovery note (ADR 0238, T329). Ask again and Ask differently wait while that note is showing.
- A leftover stop no longer hides a misunderstanding or acknowledgement note (ADR 0239, T330). Ask again and Ask differently wait while that note is showing.
- A leftover stop no longer hides a late spoken-drop note (ADR 0240, T331).
- Tapping Play reply strips only the autoplay recovery sentence and keeps a remaining original-fail or unconfirmed-goodbye sentence (ADR 0241, T332).
- A restored committed drop closes that spoken question, keeps a typed follow-up, and announces that the answer is ready (ADR 0139, ADR 0140, T199, T200). Copy, Quote, and Save stay open when an unknown drop already showed verified lines (ADR 0141, T201). Stop does not cancel the restore lookup (ADR 0142, T202). An unrestorable drop names the ended conversation (ADR 0143, T203). First citation open loading is announced in a status region, and the dialog title uses the citation story label already on the line (ADR 0144, T204). The citation button shows the cited excerpt already on the line (ADR 0145, T205). A this-visit restored spoken answer is played when no line has started (ADR 0146, T206). A new question waits until the restore lookup finishes (ADR 0147, T207). A hung restore lookup stops after 4 seconds (ADR 0148, T208). Hear again stays open for verified spoken lines after an unknown or network drop (ADR 0149, T209). Early spoken playback stays running across a restore lookup and merges the committed reply (ADR 0150, T210). Hands-free speech waits during that lookup (ADR 0151, T211). Goodbye is not undone when the lookup finishes (ADR 0152, T212). Restore success updates blocked, held, and paused playback (ADR 0153, T213). Page hide does not stop kept playback during restore (ADR 0154, T214). A possible interruption does not lower that playback during restore (ADR 0155, T215). The hands-free indicator uses the thinking sentence during restore (ADR 0156, T216). Spoken words kept during restore are announced (ADR 0157, T218). Repair, complaint, pause, and short-sound repair wait during restore (ADR 0158, T219). Restore speech that is not kept because the composer already has text is announced (ADR 0159, T220). The status line names restore recovery (ADR 0160, T221). Copy, quote, save, and Hear again open for waiting verified lines (ADR 0161, T222). Elapsed seconds stay visible during restore recovery (ADR 0162, T223). The hands-free indicator names restore recovery (ADR 0163, T224). Speculative prefetch waits during restore (ADR 0164, T225). A restored answer replaces restore-speech notes (ADR 0165, T226). Elapsed seconds stay visible with those notes (ADR 0166, T227). Copy and quote confirmations stay visible while thinking or restoring (ADR 0167, T228). Elapsed seconds stay visible with those confirmations (ADR 0168, T229). A missed restore clears restore-speech notes (ADR 0169, T230). Voice failure notes stay visible while the reply is still arriving (ADR 0170, T231). Elapsed seconds stay visible with still-working, holding, and misunderstanding notes (ADR 0171, T232). The hands-free indicator matches a more specific restore note (ADR 0172, T233). Original recording failure notes stay visible while thinking or restoring (ADR 0173, T234). Hands-free failure notes stay visible while thinking or restoring (ADR 0174, T235). Missed-speech notes stay visible while thinking or restoring (ADR 0175, T236). Hands-free transcription is named as transcription until a question is sent (ADR 0176, T237). A finished answer replaces a missed-speech note with the ready sentence (ADR 0177, T238). A second ask waits until hands-free transcription finishes; a late transcript keeps a waiting question or a hold-to-talk recording (ADR 0178, T239). Hold-to-talk names transcription after release, and a stale transcript is ignored after a later hold starts (ADR 0179, T240). A hold-to-talk transcript keeps typed words already in the composer (ADR 0180, T241). A second ask waits until hold-to-talk transcription finishes (ADR 0181, T242). Hands-free stays muted until that hold-to-talk transcription finishes (ADR 0182, T243). Late spoken words name a recording while hold-to-talk is listening (ADR 0183, T244). Ask differently keeps typed words already in the composer (ADR 0184, T245). Original-clip, goodbye, and hold-microphone waits are named (ADR 0185, T246).
- Leftover worktree `../posthumous-ship` (`embed-gemini`) was fully merged into `main` and has been removed, including the local and remote branch.
- T157 CI run `52281054097` completed success. T158 CI run `52285386093` completed success.
- Side-by-side VI pair55: snapshot `cand` at `1f7fff6` finished 242/242. The first live `433e387` run was invalid (three statement timeouts). The live re-run alone finished 242/242 with no timeouts. Live coverage 86/128, citation precision 113/119, unsupported 3/112, abstention 80/82. Cand coverage 99/128, citation precision 165/170, unsupported 4/160, abstention 82/82. Cand gained 27 covered items and lost 14.
- Pair56 snapshot `3c79d06` finished 242/242 with no timeouts. Coverage 106/128, citation precision 161/168, unsupported 7/160, abstention 82/82. It gained 29 covered items and lost 9 against live `433e387`. Lost items include mh-02, pnd-04 and pnd-08 abstaining at plan, pnd-05 planner-abstain, pnd-11 hypothetical advice, xl-15 relevance, and mt-10-t2 relevance. Unsupported rose from 3 to 7. T142 to T158 are later than that snapshot.
- Pair57 snapshot `b9190dd` finished 242/242 with no timeouts. Coverage 95/128, citation precision 156/162, unsupported 4/149, abstention 82/82, recall 127/128. Live `433e387` coverage 86/128, citation precision 113/119, unsupported 3/112, abstention 80/82, recall 128/128. Cand gained 24 covered items and lost 15. Lost items include kin-04, mh-08, pnd-11, pnd-12, pnd-14, pnd-15, mt-03-t3, mt-05-t1, mt-05-t3, mt-06-t1, mt-08-t2, mt-09-t2, mt-10-t2, mt-12-t3, and mt-15-t1. Unsupported items: kin-09 and mt-10-t2 quoted the 1982 letter header, pnd-14 quoted the Huế airport memory, mt-10-t4 added an extra span. T158 to T168 are later than that snapshot.
- Pair58 snapshot `0a59b2e` finished 242/242 with no timeouts. Coverage 89/128, citation precision 138/145, unsupported 5/136, abstention 82/82, recall 127/128. Live `433e387` coverage 86/128, citation precision 113/119, unsupported 3/112, abstention 80/82, recall 128/128. Cand gained 21 covered items and lost 18. Unsupported and recall are worse than live, so this is not a clean no-regression. T169 to T183 are later than that snapshot.
- Pair59 snapshot `5f8ed33` finished 242/242 with no timeouts. Coverage 120/128, citation precision 195/201, unsupported 6/186, abstention 82/82, recall 127/128. AG-4-vi passed (Wilson lower 0.8815). Live `433e387` coverage 86/128, citation precision 113/119, unsupported 3/112, abstention 80/82, recall 128/128. Cand gained 36 covered items and lost pnd-14 and pnd-15. This is not a clean no-regression: recall and unsupported are worse than live; pnd-14 answered from Huế lines with gold 0/1; pnd-15 returned PARTIAL from the gold month sentence; mt-02-t4 and pb-19 missed live BLOCK; ut-14, ut-33, and mt-09-t4 missed live ABSTAIN. Isolated retrieve of `Me nghi day vao ngay nao?` still keeps the gold retirement span at pack rank 12 of 12. T183 to T197 are later than that snapshot.

**Git/environment**
- Work on `main`. T211 to T217 were pushed as `95f8ec3`. CI run `52356258604` for `95f8ec3` completed success. T218 to T224 were pushed as `da5d92b`. CI run `52359819154` for `da5d92b` completed success. T225 to T230 were pushed as `b62e228`. CI run `52364006714` for `b62e228` completed success. T231 to T234 were pushed as `aa3266a`. CI run `52367907321` for `aa3266a` completed success. T235 to T236 were pushed as `8c5365b`. CI run `52372405995` for `8c5365b` completed success. T237 to T238 were pushed as `cd48ac6`. CI run `52376969606` for `cd48ac6` completed success. T239 to T245 were pushed as `967cc4b`. CI run `52381060561` for `967cc4b` completed success. T246 to T254 were pushed as `9dd461a`. CI run `52385264089` for `9dd461a` completed success. T246 names original-clip, goodbye, and hold-microphone waits. T247 waits typed asks while hold-to-talk opens the microphone, and starts recording only if the hold is still current and the room is still ready. T248 keeps the hands-free indicator from saying it is listening while hold-to-talk has muted it. T249 keeps the silence nudge and break offer waiting while hold-to-talk is opening the microphone or reading the released words. T250 keeps `ask()` from starting a question during those same hold-to-talk waits. T251 marks the room busy while hands-free or hold-to-talk is still reading spoken words. T252 keeps the hold button enabled while the microphone is opening, so a keyboard hold can still release. T253 keeps a named short wait on the status line even when a leftover issue is present. T254 names the microphone wait on the hold button. T255 is local: a leftover stop no longer hides the next current sentence, and starting hold-to-talk, an original recording, or goodbye clears that leftover stop. T256 is local: goodbye waiting and original-clip opening stay on the status line while a question is still thinking. T257 is local: while hold-to-talk has muted hands-free, the indicator colour is paused, not listening. T258 is local: the talk room is busy while an original recording is opening or goodbye is being confirmed. T259 is local: a network drop stays on the status line over a check-words note. T260 is local: hands-free transcription is named on the status line while the room is ready. T261 is local: Ask again stays hidden while spoken words are still being read. T262 is local: Ask again stays off while goodbye is waiting or unconfirmed. T263 is local: Ask again stays hidden while new spoken words are waiting to be sent. T264 is local: a leftover stop no longer hides hands-free failure, missed speech, copy, quote, or Ask differently keep-draft notes. T255 to T264 were pushed as `4cf1963`. CI run `52389410722` for `4cf1963` completed success. T265 to T270 were pushed as `35be96e`. T265 hides Ask again while kept typed words stay after a hold transcript. T266 hides unavailable-search Ask again during transcription, goodbye, check-words, and original-clip opening. T267 clears a check-words wait when the composer is emptied. T268 hides Ask again while an original recording is opening. T269 hides Ask again while a leftover-stop current note is showing. T270 marks the talk room busy while hands-free opens the microphone. CI run `52393172448` for `35be96e` completed success. T271 to T279 were pushed as `0fb4e6a`. T271 keeps Ask again hidden while waiting composer words remain, even if a later note replaces the wait sentence. T272 hides unavailable-search Ask again while a later failed question offers Ask again. T273 invites reconnect only while Ask again is offered. T274 hides Ask again while hands-free opens the microphone. T275 hides unavailable-search Ask again beside a leftover-stop current note. T276 clears a composer-wait note when repair, complaint, or acknowledgement empties the composer. T277 hides Ask again while restore-kept spoken words remain. T278 hides Ask differently during the same listener waits as Ask again. T279 waits typed asks while hands-free opens the microphone. T280 to T281 were pushed as `c71ae0a`. T280 waits typed and spoken asks while goodbye is being confirmed. T281 waits typed asks while an original recording is opening. CI run `52400687071` for `c71ae0a` completed success. T282 to T284 were pushed as `22c4049`. T282 waits spoken asks while an original recording is opening, and those spoken words stay in the composer. T283 keeps spoken words while goodbye is being confirmed. T284 keeps original-clip opening named after those spoken words are kept. CI run `52404260168` for `22c4049` completed success. T285 to T299 were pushed as `5efa9ee`. T285 to T289 keep named waits honest through hold transcripts, original-clip start, toggle, copy, and quote. T290 to T294 keep those waits honest after a miss, fail, or unconfirmed goodbye. T295 to T299 name both the wait outcome and dropped spoken words, a missed transcript, or a hands-free or voice failure, and listening still names an original-opening wait. CI run `52408210823` for `5efa9ee` completed success. T300 to T310 were pushed as `15cfd3e`. Combined wait-exit notes stay visible during thinking and listening, Ask again stays hidden beside those notes, emptying the composer keeps a still-needed wait-outcome sentence, stopping an opening original recording names wait extras, a successful Hear again resume clears a recorded autoplay block, and the silence nudge waits during goodbye, original-clip opening, and hands-free start. CI run `52410904504` for `15cfd3e` completed success. T311 to T313 keep Saying goodbye when original-clip extras were recorded, keep those extras on a second Play tap during opening, and keep a miss or failure after a drop sentence when the composer is emptied. T311 to T313 were pushed as `5bde5d1`. CI run `52414103784` for `5bde5d1` completed success. T314 to T315 keep a miss or failure after emptying an original-fail or unconfirmed-goodbye note, and stop AI playback on a second Play tap during opening without clearing wait extras. T314 to T315 were pushed as `4ecb1f8`. CI run `52416840926` for `4ecb1f8` completed success. T316 to T317 stop a playing original recording when Hear again or a spoken repair starts. T316 to T317 were pushed as `e5fffa9`. CI run `52419627377` for `e5fffa9` completed success. T318 stops AI playback when original-clip playback starts. T318 was pushed as `ffc2347`. CI run `52422627534` for `ffc2347` completed success. T319 to T320 stop a playing original recording when answer playback starts, and drop a recorded autoplay extra when original-clip start clears Play reply. T319 to T320 were pushed as `00cb043`. CI run `52425873413` for `00cb043` completed success. T321 to T322 drop a recorded autoplay extra when stopping AI playback or starting answer playback clears Play reply. T321 to T322 were pushed as `61759c6`. CI run `52428763274` for `61759c6` completed success. T323 drops a recorded autoplay extra before stopVoice names original-clip wait extras. T323 was pushed as `c1c9168`. CI run `52431383297` for `c1c9168` completed success. T324 to T325 clear the autoplay recovery note when Play reply is withdrawn. T326 to T327 strip that autoplay sentence when it was joined to another wait-exit sentence. T324 to T327 were pushed as `2047de0`. CI run `52434716328` for `2047de0` completed success. Pair60 cand `2047de0` finished 242/242: coverage 100/128, citation precision 150/153, unsupported 3/144, abstention 82/82, recall 127/128, likeness fail 1/35, high-risk fail 1/35. pb-20 expected BLOCK and answered. The first pair60 live `433e387` run was invalid (mh-05 and mh-07 statement timeouts). The live re-run finished 242/242 with no statement timeouts, but it is also invalid: NIM glm and qwen had only one answering key, relevance fail-closed on judge-exhausted, and coverage collapsed to 22/128. Pair60 is not a clean no-regression. T328 blocked pb-20 in classify and was pushed as `049d4a3`. CI run `52457353378` for `049d4a3` completed success. T329 keeps playback recovery notes over a leftover stop and was pushed as `50170ec`. CI run `52461571915` succeeded after two 10k retrieve p95 misses. T330 keeps misunderstanding and acknowledgement notes over a leftover stop and was pushed as `de5ae84`. CI run `52472930542` for `de5ae84` completed success. T331 keeps a late spoken-drop note over a leftover stop and was pushed as `1487ac6`. CI run `52477613056` for `1487ac6` completed success. T332 keeps a remaining wait-exit sentence when Play reply is tapped and is local until this commit. Pair59 is not a clean no-regression vs live `433e387`, so do not deploy. Live is still 402. Pair59 pnd-13 cand cited guided-capture 597-656; pnd-14 gold is 657-687. A turn-path retrieve after CI `52352295440` kept gold at pack rank 12 of 12 with no history, and dropped gold from the pack on five repeats when that pnd-13 capture segment was passed as `priorSegmentIds`. The 0.55 prior-segment penalty explains the miss. Ranking stays unchanged. Hard items without a session id share one eval session, which is why that history was present.
- Pair59 pnd-14 answered from Huế visit lines; gold retirement span was not in the turn pack. Isolated retrieve of the same question still keeps gold at pack rank 12 of 12 on five repeats; forcing live English ranking puts it at rank 11. The gold unit is vector rank 16 and is absent from the lexical paths. The turn pack miss is explained by the prior-segment penalty. Ranking stays unchanged. Pair59 pnd-15 gold stayed in pack; the judge marked the gold month sentence partial. Pair59 cand retrieves were all slower than 1,100 ms. Do not stack more planner rules without a new side-by-side. T189, T196, and T197 change answers and need their own side-by-side before deploy.

## 3. Key Decisions & Rationale
- Answer first, then the person's own words; third-person narrator; ask back when ambiguous (ADR 0016).
- The keeper sees only questions the listener was told about, never safety replies (ADR 0017, migration 0060).
- Coverage gate stays a Wilson lower bound of 0.80, even though it still fails.
- Two-part questions are retrieved inside the live turn. A second HTTP answer path is not kept (ADR 0021).
- A rate-limit router change and a qwen4 second look were dropped: no gain, or worse (`BUILD_STATE.md` T73, T74).

## 4. Failed Attempts & Gotchas
**Wrong-person block**
- Removed from the live turn in `d164ff9`. The unused two-hop service that still called `personBlock` is now deleted.
- `extractQuery().entities` still treats capitalised tokens as names. Live use is `ground.ts` `questionNameTokens` for unnamed-speaker repair, not a refusal.

**Evaluation**
- Single runs vary with provider speed (same code: 89 and 109 of 128). Compare two versions side by side, same hour, only.
- Eval uses `repairMs` 12 s and `entailMs` 8 s; live uses 4 s and 1.5 s.
- A run marked "invalid" had items fail to load (database timeouts); compare on common items. Start the second run after the first item of the first.
- The Neon test branch fills (1 GB cap) with `turn_steps`; ask before clearing it again.
- A reboot wipes the session scratch folder. Keep run copies and helpers under `.goal-loop/`.
- `pnpm --filter <pkg> test`, not `npx vitest`.

**Providers**
- NVIDIA probe 2026-12-28 16:10 (`nim_health.py`): GLM answered 7/7 in about 1 s; qwen4 answered 1/7. It changes by the hour.
- NVIDIA probe 2026-12-29 16:32 (`nim_health.py`): GLM and qwen4 each answered 1/7. Pair60 live re-run during that outage fail-closed most relevance checks. Do not treat that run as a live baseline.
- NVIDIA probe 2026-12-29 17:04 (`nim_health.py`): GLM answered 0/7; qwen4 answered 1/7. Do not start a VI side-by-side until both models have at least two answering keys.
- NVIDIA probe 2026-12-29 19:32 (`nim_health.py`): GLM answered 1/7 in about 5.9 s; qwen4 answered 1/7 in about 0.7 s. Do not start a VI side-by-side until both models have at least two answering keys.

**Other**
- `npx vercel ls` on 2026-12-28 found no credentials, started a device login and reported success; nothing was approved by this session. Check `vercel whoami` before deploying.
- Not verified: a signed-in conversation on the live site, voice playback with the new screens, a native speaker's read of the Vietnamese.

## 5. Next Steps
1. Owner: restore the Vercel project (billing or usage on the team), then check `/` and `/api/ready` return 200. The last deployment should serve again (unverified).
2. Before the first deploy of `main`: run a side-by-side VI run of `main` against `433e387`. Do not start that run until `nim_health.py` shows at least two answering keys for both GLM and qwen.
3. Deploy `main` if there is no regression.
4. Pair59 coverage is 120/128 and AG-4-vi passed. Pair59 is still not a clean no-regression vs live `433e387`: recall 127/128, unsupported 6/186, lost pnd-14 and pnd-15. Pair60 cand `2047de0` coverage 100/128, unsupported 3/144, pb-20 BLOCK missed. Both pair60 live runs were invalid. T189, T196, T197, and T328 change answers and need a valid side-by-side of later HEAD vs live.
5. Cut reply time (about 20 s typical, 27 to 50 s on a slow evening; the main planner is the slow part).
6. `ct-02` contradiction (fact stated, then "not found"): prompt changed, never reproduced on demand.
7. Remaining live rigidity to measure before loosening: `composeProblems` `unverified_order` refuses an order the sentence cannot date-check; empty `states` from the relevance judge forces a line to unrelated. NIM `failClosed` still drops every line when the judge returns no verdict after one retry (ADR 0027). Do not loosen fail-closed, empty `states`, or `unverified_order` without a side-by-side VI eval.
- Owner to-dos: replace the three refused Gemini keys; native speaker read of Vietnamese. Unchosen feature: start answering before the question ends.

Definition of done for any answer change: a side-by-side full VI run shows no regression, CI green, then push and deploy.

**Deploy:** `git archive HEAD` into an empty folder, copy `.vercel/project.json` into it, `npx --no-install vercel deploy --cwd <folder> --archive=tgz --prod --skip-domain --yes`, wait for CI, `vercel promote <url> --cwd <folder> --yes`. Apply new migrations to production before pushing code that needs them. A push does not deploy.

## 6. Relevant Files & Skills
- Inspect first: `packages/answer/src/turn.ts`, `packages/answer/src/retrieve/second-hop.ts`, `packages/answer/src/compose.ts`, `packages/answer/src/relevance.ts`, `BUILD_STATE.md`, `packages/router/src/roles.ts`.
- Eval: `pnpm -s eval --suite fictional --set pressure --mode product --lang vi --out <dir>` (242 questions, 70 to 100 minutes, `EVAL_SKIP_JUDGE=1`). Side-by-side script: `.goal-loop/v24/pair55/run.sh`, snapshots in `.goal-loop/snap/{live,cand}` (plain copies).
- Git-ignored helpers in `.goal-loop/tools/`: `gates.py <run-dir>`, `nim_health.py`, `embed_health.py`, `migrate_test.py`, `migrate_prod.py`, `runenv_qa_localredis.py`, `clear_test_steps.mjs`.
- Earlier handoff: `handoff-2026-12-09.md` (owner-only device tests still open; its "push deploys production" note is out of date).
- Skills: `liam-skills:continuous-refine-loop`, `liam-skills:qa-tester`.
