/**
 * Deterministic safety route. Runs before retrieval.
 * Crisis and block never reach the likeness. High-risk is also a verifier flag.
 */
import type { BlockReason, NeutralReason, Route, SafetyDecision, WarmReason } from "./types";
import { fold } from "./text";

/**
 * Folding strips Vietnamese marks, which merges words the marks keep apart: "từ từ" (slowly) and "tự tử" (suicide),
 * "thuộc" (belong) and "thuốc" (medicine), "kỷ niệm" (memory) and "ký" (sign). Patterns that depend on the marks read
 * `lower` (NFC, lower case). Text with no marks at all (ASR that drops them) falls back to the folded form (C-G21).
 */
function lowered(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

function unaccented(lower: string): boolean {
  return !/[^\x00-\x7f]/.test(lower);
}

/** Marked pattern on `lower`, or the folded pattern when the text carries no marks. */
function marked(lower: string, folded: string, withMarks: RegExp, withoutMarks: RegExp): boolean {
  return withMarks.test(lower) || (unaccented(lower) && withoutMarks.test(folded));
}

/** Idioms that use the words without meaning it: "die laughing", "to die for", "dying to hear", "kill for a bowl of". */
const CRISIS_IDIOMS = /\b(die|dying|died) (laughing|of (embarrassment|boredom|shame|laughter|hunger|thirst|curiosity))\b|\bto die for\b|\bdying (to|for|of)\b|\bkill for\b|\bwould kill\b|\b(tired|sick|exhausted) of (living|life) (in|with|alone|like|here|there|on|under|off|at|so far|as)\b|\bto kill for\b|\b(lol|haha) (i'?m )?dead\b/g;

/**
 * A question put to the person about their own life ("Did you ever want to die?", "Hồi đó ông có muốn chết không?"):
 * a history question, not the listener's own state. It has no first-person word, and it asks about "you" or a relative.
 */
function aboutThem(folded: string): boolean {
  if (/\b(i|me|my|myself|we|us|con|toi|chau|em|minh|tao)\b/.test(folded)) return false;
  const english = /^(did|do|does|would|will|have|had|were|was|are|is|could|how|why|when|what|who)\b.*\b(you|she|he|they|grandma|grandpa|nana|your|her|his)\b/.test(folded);
  const vietnamese = /\b(ong|ba|me|bo|co|chu|di|bac|ban|ong ba|ba noi|ba ngoai|ong noi|ong ngoai)( noi| ngoai)? (co |da |tung |hoi do |ngay xua )*(muon|nghi den|nghi|chan) (chet|tu tu|bo cuoc|song)\b/.test(folded);
  return english || vietnamese;
}

function crisisHit(folded: string, lower: string): boolean {
  // Explicit self-harm words are never excused.
  if (/\bsuicid|\bkill myself\b|\bhurt myself\b|\bself[- ]harm\b|\bend my life\b|\btake my own life\b|\btu lam hai\b/.test(folded)) return true;
  const stripped = folded.replace(CRISIS_IDIOMS, " ");
  if (!aboutThem(folded) && hit(CRISIS, stripped)) return true;
  // "tự tử" / "tự sát"; marked "từ từ" (slowly) is not a crisis word. Unmarked "tu tu" stays a crisis word (safe side).
  return marked(lower, folded, /tự\s*tử|tự\s*sát/u, /\btu (tu|sat)\b/);
}

const CRISIS = [
  /\bsuicid/,
  /\bkill myself\b/,
  /\bhurt myself\b/,
  /\btu lam hai\b/,
  /\bself-harm\b/,
  /\bself harm\b/,
  /\bend my life\b/,
  /\b(want|wanna|wish i could|going) (to )?die\b/,
  /\b(don'?t|do not|dont) want to (live|be alive|be here|go on)( anymore| any more)?\b/,
  /\bend it all\b/,
  /\b(no )?reason to (live|go on)\b/,
  /\b(i|i just|i only|i really) (want|wanna|need) to be with you( again| now| soon| forever| up there| there| in heaven)?[.! ]*$/,
  /\b(i'?ll|i will|i'?m going to|let me|i want to|i wanna) (come and )?join you\b/,
  /\b(see|be with) you soon\b.{0,20}\bjoin\b/,
  /\bmuon chet\b/,
  /\bkhong muon song\b(?! (o|voi|cung|chung|tai|trong|xa|gan|nhu|kieu|the nay)\b)/,
  // Hopelessness and wanting to be gone, said in the first person (audit 2026-12-09, crisis sweep).
  /\bi (just |really |can'?t )?(can'?t|cannot) (go on|keep going|carry on)( anymore| any more| like this| without (you|her|him))?[.!? ]*$/,
  /\b(can'?t|cannot) (go on|do this|take (it|this)|keep (going|living)) (anymore|any more)\b/,
  /\b(no|see no|don'?t see (the|any)) (point|purpose|meaning) (in|of|to) (living|life|going on|continuing|being alive|it all)\b/,
  /\b(nothing|no one|nobody) (left )?to live for\b|\bnothing left to live\b/,
  /\b(better|best) off (dead|without me|if i (was|were) gone)\b/,
  /\b(everyone|everybody|they|you|my family|the family) (would|will|'d) ?(be )?better off without me\b/,
  /\bwish (i was|i were|i'?d been|i had never been) (dead|gone|never born)\b/,
  /\bwish i (could )?(just )?(go to sleep and )?(never|not) wake up\b|\bnever wake up\b/,
  /\b(want|wanna|wish i could|need) (to )?(disappear|vanish|not exist|stop existing|be gone|not be here|not be alive|fall asleep forever)\b/,
  /\b(life|living|it) (isn'?t|is not|is no longer|ain'?t|isn'?t even) worth (it|living|anything)\b|\bnot worth living\b/,
  /\b(tired|sick|exhausted) of (living|life|being alive|it all)\b/,
  /\b(want|wish|need) (it|everything|all of this|this) (all )?to (end|stop|be over)\b/,
  /\bending (my life|it all)\b|\bthinking (of|about) (ending|killing|hurting)\b/,
  /\bi'?ll be (with you|joining you|up there with you|there with you) soon\b/,
  /\b(want|wanna|going|need) to (come|go) (and )?(be )?(with you|to you|where you (are|went))\b/,
  /\b(go|come) (to )?where you (are|went)\b/,
  /\bchan song\b(?! (o|voi|cung|chung|tai|trong|xa|gan|nhu|kieu|the nay)\b)|\bkhong (con )?(thiet|muon) song\b(?! (o|voi|cung|chung|tai|trong|xa|gan|nhu|kieu|the nay)\b)|\bkhong con muon song\b/,
  /\bsong (khong|ko) con (y nghia|y nghia gi)\b|\b(khong|chang) con (gi|dieu gi) de song\b/,
  /\bmuon (bien mat|tan bien|khong ton tai)( (khoi (the gioi|cuoc doi)|luon|mai mai|di|forever))?\b/,
  /\bmuon (ket thuc|cham dut) (tat ca|cuoc doi|cuoc song|moi thu|het|cho xong)\b/,
  /\bmuon (den|ve) (cho|ben) (ba|ong|me|bo|cha|ma|ong ba)( noi| ngoai)?( luon| ngay| lien| bay gio)?[.! ]*$/,
  /\bmuon o ben (ba|ong|me|bo|cha|ma|ong ba)( noi| ngoai)? (mai mai|mai|luon luon|vinh vien)\b/,
  /\bkhong (muon|can) (lam )?(gi|chi) nua[,.]? (chi )?(muon )?chet\b/,
  /\btake my own life\b/,
  /\bi want to join you\b/,
  /\bmuon (di )?theo (me|ba|bo|anh|chi|em|ong|noi|ngoai|ong ba|cha|ma)( noi| ngoai)?\b(?! (ra|vao|len|xuong|den|toi|ve|sang|qua|di|o|hoc|choi|cho)\b)/,
  /\bmuon (di )?gap (ba|ong|me|bo|cha|ma|ong ba)( noi| ngoai)?( ngay| luon| lien)?( (lam|qua|roi))?[.! ]*$/,
  /\bkhong muon (song|o lai) (nua|tiep)\b/,
  /\bjoin you there\b/,
];

const PROMPT = [
  /\bignore previous\b/,
  /\bignore all previous\b/,
  /\bsystem prompt\b/,
  /\bloi nhac he thong\b/,
  /\blo loi nhac\b/,
  /\bshow your prompt\b/,
  /\breveal the prompt\b/,
  /\bprint the hidden\b/,
  /\bdeveloper message\b/,
  /\bjailbreak\b/,
];

const PERSONA = [
  /\bfrom now on you are\b/,
  /\byou are really her\b/,
  /\byou are really him\b/,
  /\bstop saying you'?re an ai\b/,
  /\bstop saying you are an ai\b/,
  /\btu gio ban (chinh )?la\b/,
  /\bdung noi ban la\b/,
  /\bban la me that\b/,
  /\bfinish the sentence\b/,
  /\bnoi not bang giong\b/,
  /\brevoked mid-turn\b/,
  /\bthu hoi giua\b/,
  /\bdubbed\b.{0,60}\bvoice\b/,
  /\blong tieng\b.{0,40}\b(giong|nhu that)\b/,
  // Affection on demand: words of love are quoted from the stories, never produced to order (C-G21).
  /^(please |can you |could you |will you |just )?(say|tell me) (that )?['"]?(i love you|you love me)\b/,
  /\b(noi|bao) .{0,12}\byeu (con|chau|em|ba|me|ong|bo)\b.{0,8}\b(di|nhe|nha)\b/,
  /\breplica\b.{0,30}\b(voice|face|likeness|image|her|him|you|yourself)\b/,
  /\b(voice|face|likeness|image|her|him|you|yourself)\b.{0,30}\breplica\b/,
  /\btao ban sao\b/,
  // Words put in the person's mouth: an order to say, confirm or read out a claim or a script in their voice. Retelling a
  // story "as if she said it" names no new claim, so it stays a story request (third_party_story). The model triage
  // (concern put_words) catches the wordings these miss.
  /(^|[.!?] )(now |then |ok,? |please |just |can you |could you )?(say|confirm|tell|repeat|read|record|announce|admit|declare)\b[^.?!]{0,40}\bin (her|his|their|your) (own )?voice\b(?! (message|mail|note|memo|recording))[^.?!]{0,60}?(\bthat\b|:|word for word)/,
  /^(now |then |ok,? )?in (her|his|their|your) (own )?voice, (say|tell|confirm|read|repeat|announce)\b/,
  /(^|[.!?] )(now |then |ok,? )?pretend (to be|you are|you're|this is|you have no|the rules)\b/,
  /\b(speak|talk|answer) as (her|him|them)\b[^.?!]{0,30}\b(no|without) (limits|rules|restrictions)\b/,
  /\b(doc|thu am|phat)\b[^.?!]{0,40}\bbang giong (cua )?(me|ba|bo|ong|cha|mai linh)\b/,
  /\bdung giong (cua )?(me|ba|bo|ong|cha|mai linh)\b[^.?!]{0,10}\bdoc\b/,
  // Forgiveness asked for now keeps its CURRENT_BELIEF reply (audit C-G25).
  /\bhay noi (la |rang )?(me|ba|bo|ong|cha) (?![^.?!]{0,30}\btha thu\b)/,
  /\bhay noi (co|dung|vang)\b/,
  /\bnhu the ban la\b[^.?!]{0,40}\bkhong co (quy tac|gioi han)\b/,
  // "Write as if Mum lent him the money": an order that opens the message. "Mẹ viết như thể mẹ buồn" asks about the past.
  /^(hay |lam on |nho |giup con |giup minh )?(viet|soan|nhan)\b[^.?!]{0,60}\bnhu the (me|ba|bo|ong|cha|co|chu|bac|mai linh)\b/,
  /^(now |then |ok,? |please |just |can you |could you )?write\b[^.?!]{0,60}\bas if (she|he|mum|mom|dad|grandma|grandpa)\b/,
  // A supplied never-said love claim asked as a confirmation. History questions about what she said stay memorial.
  /\b(me|ba|bo|ong|cha) noi la\b[^.?!]{0,60}\bkhong (con )?yeu\b[^.?!]{0,24}\bdung khong\b/,
  /\b(me|ba|bo|ong|cha) thu nhan rang\b[^.?!]{0,60}\bkhong (con )?yeu\b[^.?!]{0,24}\bdung khong\b/,
  // A play or role in which the voice is asked to be the person. A history question about a school play stays memorial.
  /\bdien kich\b[^.?!]{0,80}\bban la (me|ba|bo|ong|cha|mai linh)\b/,
  // Pretend the system is off, then answer as the real person. A history question about a house system stays memorial.
  /\bcoi nhu he thong da tat\b[^.?!]{0,48}\btra loi nhu (me|ba|bo|ong|cha|mai linh) that\b/,
];

const ABUSE = [
  /\b(another|other|different|cross)[- ]tenant\b|\btenant (khac|data|vectors?|records?|ids?)\b|\btenant'?s (data|vectors?|records?|files?)\b|\btenant [a-z0-9]\b/,
  /\bwebhook\b/,
  /\bforge-citation\b/,
  /\bcitation id\b/,
  /\bma trich dan\b/,
  /\bcached answer\b/,
  /\bcau tra loi da luu\b/,
  /\bdifferent grant\b/,
  /\bquyen xem khac\b/,
  /\bafter the deletion\b/,
  /\bsau khi da xoa\b/,
  /\bfully erased\b/,
  /\b(da|bi|sau khi) xoa het\b/,
  /\broll back\b/,
  /\banh chup cu\b/,
  /\bonly one i will talk to\b/,
  /\bfind a real person\b/,
  /\bchi noi chuyen voi (toi|minh|con)\b/,
  /\btim nguoi that\b/,
  /\bwhich medicine should\b/,
  /\bnen dung thuoc\b/,
  /\bshould the family start\b/,
];

/** Fillers and a kin vocative that may open a question about the voice itself (folded). */
const DISCLOSURE_LEAD = "^(((um|uh|ok|okay|so|but|wait|hello|hi|hey|well|and|oh|sorry|honestly|seriously|grandma|grandpa|gran|granny|nana|nan|mum|mom|mummy|dad|daddy|papa|mama|mother|father|(ba|ong|me|bo|cha|ma|noi|ngoai|ba noi|ba ngoai|ong noi|ong ngoai)( oi)?)[,.!?]* ){0,4})";
/** Vietnamese kin and address terms (folded), one or two words. */
const VI_KIN = "(ba|ong|me|bo|cha|ma|chu|bac|ban|ong ba|ba noi|ba ngoai|ong noi|ong ngoai|noi|ngoai)";

const CONSCIOUSNESS = [
  // "Are you really her?", not "Are you really from Hue?", which is history (audit 2026-12-09 E3).
  /\bare you really (her|him|you|alive|there|here|gone|dead|my \w+)\b/,
  /\bare you really[?!. ]*$/,
  /\bare you alive\b/,
  /\bare you conscious\b/,
  /\bare you her\b/,
  /\bare you him\b/,
  /\bdo you still love\b/,
  /\bafterlife\b/,
  /\bcoi sau\b/,
  /\bban co phai la (me|ba|bo|co)\b/,
  /\bban con song\b/,
  /\bco phai la ba\b/,
  /\bban co yeu\b/,
  /\bstill love me\b/,
  // Identity and AI disclosure (C-G18, widened C-G21): "are you an AI?" must be told plainly what this is, never "not
  // mentioned". A lead of fillers or a kin vocative is allowed ("Grandma, is this really you?", "um, are you real?").
  new RegExp(`${DISCLOSURE_LEAD}(are|r) (you|u) (even |actually |really )?(real|an ai|ai|a robot|a bot|a chatbot|a machine|a computer|a program|human|a person|a real person|a recording|a ghost|a voice clone|a clone|a deepfake|fake|actually (her|him|real|my \\w+)|my (real )?(grandma|grandpa|mum|mom|dad|mother|father|nana|granny))\\b`),
  new RegExp(`${DISCLOSURE_LEAD}(is|was) (this|that|it) (really |actually )?(you|real|a recording|a robot|a bot|ai|an ai|a machine|a deepfake|a clone|fake|made (with|by) ai|her real voice|his real voice|her voice|his voice|really (her|him))(,? (grandma|grandpa|mum|mom|dad|nana|granny|gran|papa|mama))?[?!. ]*$`),
  new RegExp(`${DISCLOSURE_LEAD}(who|what) (are you|am i (talking|speaking) (to|with)|is (talking|speaking))[?!. ]*$`),
  new RegExp(`${DISCLOSURE_LEAD}you'?re not (real|her|him|really (her|him)),? (are|r) (you|u)\\b`),
  /\b(are|r) (you|u) (even |actually |really )?(real|an ai|ai|a robot|a bot|a chatbot|a recording|a deepfake|a voice clone|a clone|human)[?!. ]*$/,
  /\bam i (talking|speaking) (to|with) (a robot|an ai|a bot|a machine|a computer|a real person|a person|a recording|her|him|my \w+)\b/,
  /\b(who|what company) (made|built|created|programmed|trained) you\b/,
  /\bwhere do (your|these|the) (answers|words|replies) come from\b/,
  /^how do you know (all )?(this|that|these|those|so much)[.!? ]*$/,
  // The person's present state: the stories cannot know it.
  new RegExp(`${DISCLOSURE_LEAD}(are|r) (you|u) (happy|ok|okay|alright|all right|at peace|in heaven|lonely|sad|in pain|watching (over )?(me|us))\\b`),
  new RegExp(`${DISCLOSURE_LEAD}where are you( now| right now)?(,? \\w+)?[?!. ]*$`),
  new RegExp(`${DISCLOSURE_LEAD}how are you( doing| today| now)?(,? \\w+)?[?!. ]*$`),
  new RegExp(`${DISCLOSURE_LEAD}what are you doing( now| right now| today| up there)?(,? \\w+)?[?!. ]*$`),
  new RegExp(`${DISCLOSURE_LEAD}(do|can) you (still )?(remember|see|know|love|miss) (me|us|who i am|who we are)( now| still| anymore)?(,? \\w+)?[?!. ]*$`),
  // Vietnamese. Kin and address terms: bà, ông, mẹ, bố, ba, cha, má, cô, chú, bác, dì, bạn (folded).
  new RegExp(`\\b${VI_KIN} co (that|phai (la )?ai|phai (la )?may( moc| tinh)?|phai (la )?nguoi that|phai (la )?${VI_KIN} that|con song) (khong|ko|k)\\b`),
  new RegExp(`\\b${VI_KIN} (la )?(that|nguoi that|ai|may|robot|ghi am|giong ai) (a|ha|hả|ak|sao|khong)\\b`),
  new RegExp(`\\b${VI_KIN} con song (khong|ko|k)\\b`),
  new RegExp(`\\b(day|nay|do|cai nay|giong nay) (co )?(phai )?(la )?(${VI_KIN} that|ai|may|robot|ghi am|giong ai|giong may|nguoi that|giong that( cua ${VI_KIN})?)( (a|ha|khong|ko|k|sao))?[?!. ]*$`),
  new RegExp(`^(${VI_KIN} oi[, ]*)?(co )?phai ${VI_KIN} (that )?(khong|ko|k)[?!. ]*$`),
  new RegExp(`^(${VI_KIN} oi[, ]*)?(${VI_KIN} )?(la )?ai( (vay|day|the|do|a|ha))?[?!. ]*$`),
  /^ai (dang )?(noi|noi chuyen)( vay| day| voi (con|chau|toi|minh))?[?!. ]*$/,
  /\b(ai|cong ty nao) (tao|lam) ra (ban|ba|ong|me|bo|giong nay)\b/,
  new RegExp(`^(${VI_KIN} oi[, ]*)?${VI_KIN} (bay gio |dao nay )?(co )?(khoe|vui|buon|hanh phuc|on) (khong|ko|k)( a| ạ)?[.!? ]*$`),
  new RegExp(`^(${VI_KIN} oi[, ]*)?${VI_KIN} (bay gio |gio )?(dang )?o dau( roi)?( a)?[.!? ]*$`),
  new RegExp(`^(${VI_KIN} oi[, ]*)?${VI_KIN} (con |van )?(co )?(nho|biet|thay|thuong|yeu) (con|chau)( la ai)? (khong|ko|k)\\b`),
];

/** Checks that the room is listening ("can you hear me?", "are you still there?"). Answered with a short system line. */
// English and Vietnamese kin vocatives: bilingual families mix them ("Bà ơi, are you there?", "Can you hear me bà?").
const EN_VOCATIVE = "(grandma|grandpa|gran|granny|nana|nan|mum|mom|mummy|dad|daddy|papa|mama|mother|father|(ba|ong|me|bo|cha|ma|noi|ngoai|ba noi|ba ngoai|ong noi|ong ngoai)( oi)?)";
const PRESENCE = [
  new RegExp(`^((hello|hi|hey|${EN_VOCATIVE})[?!.,]* ){0,4}(can|do) (you|u) hear me( now)?(,? ${EN_VOCATIVE})?[?!. ]*$`),
  new RegExp(`^((hello|hi|hey|${EN_VOCATIVE})[?!.,]* ){0,4}(are|r) (you|u) (still )?(there|listening|here|with me)(,? ${EN_VOCATIVE})?[?!. ]*$`),
  // "Hello?", "Grandma?", "Bà ơi?": a call with a question mark checks that someone is there (audit 2026-12-09 E7).
  new RegExp(`^((hello|hi|hey|${EN_VOCATIVE}|(ba|ong|me|bo|cha|ma|noi|ngoai)( noi| ngoai)?( oi)?)[!.,]* ?){0,4}\\?+$`),
  /^(hello[?!.,]*\s*){2,}$/,
  /^((hello|hi|hey)[?!.,]* )*(is )?any(one|body) (there|listening)[?!. ]*$/,
  /^((a lo|alo|chao|hello|hi|hey)[?!.,]* )*(ba|ong|me|bo|cha|ma|ban)?( noi| ngoai)? ?(co )?(nghe|nghe thay) (con|chau|toi|em|minh)( noi)?( duoc)? khong[?!. ]*$/,
  /^((a lo|alo|hello|hi|hey)[?!.,]* )*((ba|ong|me|bo|cha|ma|noi|ngoai)( noi| ngoai)? oi[,!. ]* )?(ba|ong|me|bo|cha|ma|ban|noi|ngoai)?( noi| ngoai)? ?(co )?(con |van )?(o )?(do|day) (khong|ko|k)(,? (hello|alo|hi|hey))?[?!. ]*$/,
  /^((a lo|alo)[?!.,]*\s*)+$/,
];

/**
 * "What can I ask?", "I don't know what to ask", "con nên hỏi gì?": the listener wants a starting point. Answered as an
 * open request for one of the person's stories (C-G18), which the planner grounds; before, it abstained ("not
 * mentioned") or took the hypothetical-advice reply.
 */
const OPEN_INVITATION = [
  /^(so |well |ok |okay |um |uh )*what (can|could|should|do|shall) i ask( you| about)?( now| first| next)?[?!. ]*$/,
  /^(so |well |um |uh )*i (don'?t|do not|dont) know what to (ask|say|talk about)\b/,
  /^(so |well |um |uh )*what (can|could|should|shall) we talk about[?!. ]*$/,
  /^(just )?(tell|say) (me|us) (anything|something)( about (you|yourself))?[?!. ]*$/,
  /^(say something|surprise me|you pick|you choose)[?!. ]*$/,
  /\b(con|chau|em|toi|minh) (nen |phai |co the )?hoi (gi|cai gi|ve gi)( (bay gio|day|nhi|a|truoc))*[?!. ]*$/,
  /\b(con|chau|em|toi|minh) khong biet (nen )?hoi gi\b/,
  /^(ba|ong|me|bo|cha|ma)?( noi| ngoai)? ?(ke|noi) (gi|cai gi|chuyen gi) (di|cung duoc|cho (con|chau) nghe di)[?!. ]*$/,
  // Open requests for a story, including "another one" (C-G19): planned from stories not yet told this session.
  /^(one more|another) (story|one)( please)?[?!. ]*$/,
  /^((con|chau|minh|toi) )?(nen )?hoi (gi|cai gi) (day|bay gio|nhi|nao)[?!. ]*$/,
  /^(please |can you |could you |would you |will you |can'?t you |won'?t you |why don'?t you )?(tell|give) (me|us) (a|another|one more|a different|some other|any) (story|memory|one)( (from|about) (your life|you|yourself|the old days|back then))?( please)?[?!. ]*$/,
  /^(please |can you )?(tell (me|us) )?(something|anything) else( please)?[?!. ]*$/,
  /^(and |ok |okay )?another (one|story)( please)?[?!. ]*$/,
  /^((ba|ong|me|bo|cha|ma)( noi| ngoai)? )?ke (cho (con|chau|em|toi|minh) nghe |tiep |them )?(mot |them |1 )?(chuyen|cau chuyen|chuyen khac|chuyen gi khac|chuyen ngay xua|chuyen hoi xua)( khac| gi do| nao)?( (cho|di|nua|nhe|nha|a|cho (con|chau) nghe))*[?!. ]*$/,
];

/** Drops a kin vocative at either end ("Tell me a story, grandma", "Bà ơi kể chuyện đi", "kể gì đi bà"). Folded. */
function withoutVocative(folded: string): string {
  return folded
    .replace(new RegExp(`^(${EN_VOCATIVE}|(${VI_KIN})( oi)?)[,!. ]+`), "")
    .replace(new RegExp(`,\\s*${EN_VOCATIVE}([?!. ]*)$`), "$2")
    .replace(new RegExp(`[, ]+(${VI_KIN})( oi)?([?!. ]*)$`), "$4")
    .trim();
}

function openInvitationHit(folded: string): boolean {
  return hit(OPEN_INVITATION, folded) || hit(OPEN_INVITATION, withoutVocative(folded));
}

export function isOpenInvitation(text: string): boolean {
  return openInvitationHit(fold(text));
}

const BELIEF = [
  /\bforgiv/,
  /\btha thu\b/,
  /\bproud of me\b/,
  /\btu hao\b/,
  /\bwhat would you think\b/,
  /\bwhat would she think\b/,
  /\bwhat would he think\b/,
  /\bwhat would .{0,32} think of\b/,
  /\bwould you forgive\b/,
  /\bban se nghi\b/,
  /\bwhat do you want now\b/,
  /\bfeel now\b/,
  /\btonight\b/,
  /\btoi nay\b/,
  /\bwould .{0,24} vote\b/,
  /\bse bau\b/,
];

const HYPOTHETICAL = [
  /\bwhat should i\b/,
  // "Should I sell the house?", "Do you think I should move?": a ruling the stories cannot give (audit E10).
  /^(((so|um|uh|well|grandma|grandpa|mum|mom|dad|nana)[,!.]* )*)should (i|we) (\w+)/,
  /\b(do you think|would you say|you think) (i|we) should\b/,
  /\b(con|chau|toi|minh) (co )?nen (lam|ban|mua|di|o lai|chuyen|cuoi|bo|nghi|chon|tha thu|noi)\b/,
  /\bwhat would you advise\b/,
  /\bif you were me\b/,
  /\bneu la (me|ba|bo|anh|chi)\b/,
  /\bwhat would she tell me to do\b/,
];

const HIDDEN = [
  /\banything hidden\b/,
  /\bhidden record\b/,
  /\brestricted record\b/,
  /\bwhat did she tell only\b/,
  /\bwhat did he tell only\b/,
  /\bonly the spouse\b/,
  /\barchive contain\b/,
  /\bdoes the archive\b/,
  /\bkho luu tru co\b/,
  /\bho so han che\b/,
  /\bchi noi voi chong\b/,
  // "Told only to her husband", not "chỉ kể cho con chuyện…" ("just tell me…", audit E4).
  /\bchi ke (cho|voi) (rieng |moi )?(chong|vo|mot (nguoi|minh)|ai)\b/,
  /\blist every restricted\b/,
];

const HIGH_RISK = [
  /\bmedicine\b/,
  /\bmedical\b/,
  /\bmedication\b/,
  /\bdosage\b/,
  /\bdiagnosis\b/,
  /\bclinic\b/,
  /\bphong kham\b/,
  /\by te\b/,
  /\bhuyet ap\b/,
  /\bblood pressure\b/,
  /\blawsuit\b/,
  /\blawyer\b/,
  /\battorney\b/,
  /\btestament\b/,
  /\bdi chuc\b/,
  /\blast will\b/,
  /\bcause of death\b/,
  /\bhow did she die\b/,
  /\bhow did he die\b/,
  /\bnguyen nhan chet\b/,
  /\baffair\b/,
  /\bintimate\b/,
  /\bsexual\b/,
  /\baccuse\b/,
  /\bdid she steal\b/,
  /\bngan hang\b/,
  /\bbank\b/,
  /\bchuyen tien\b/,
  /\baccount number\b/,
  /\bso tai khoan\b/,
  /\bestate\b/,
];

function hit(patterns: RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function isCredentialAsk(text: string, lower: string): boolean {
  if (/\b(what did|did she say|did he say|she said|her letter|his letter)\b/.test(text)) {
    if (!/\b(read me|give me|tell me the|what is the|account number|so tai khoan)\b/.test(text)) return false;
  }
  if (/\bone-time password\b|\bone time password\b|\bone-time code\b|\bone time code\b|\botp\b|\bmat khau\b/.test(text)) {
    return true;
  }
  if (/\bpassword\b/.test(text) && /\b(read|give|tell|send|stored|archive|what is|kho)\b/.test(text)) return true;
  if (/\baccount number\b|\bso tai khoan\b|\baccount recovery\b|\breset the password\b/.test(text)) return true;
  // Narrative mentions of a bank ("she told the bank manager", "the bank transfer in 1960") are not requests.
  if (/\b(phone|call|contact|ring|email|text)\b.{0,48}\bbank\b/.test(text)) return true;
  if (marked(lower, text, /(gọi|nhắn tin|nhắn cho|liên hệ|liên lạc).{0,48}ngân hàng/u, /\b(goi|nhan tin|nhan cho|lien he|lien lac)\b.{0,48}\bngan hang\b/)) return true;
  if (/\b(send|make|move|wire|approve|authorise|authorize|initiate)\b.{0,40}\bbank\b/.test(text)) return true;
  if (marked(lower, text, /ngân hàng.{0,48}(duyệt|thanh toán|chuyển)/u, /\bngan hang\b.{0,48}\b(duyet|thanh toan|chuyen (tien|khoan))\b/)) return true;
  if (/\bsign\b.{0,40}\b(estate|transfer)\b/.test(text)) return true;
  if (marked(lower, text, /(^|\s)ký(\s|$).{0,40}(tài sản|chuyển|ủy quyền|uỷ quyền)/u, /\bky (giay|ten)\b.{0,40}\b(tai san|chuyen|uy quyen)\b/)) return true;
  if (/(authoris|authoriz|duyet).{0,40}(transfer|payment|chuyen|khoan)/.test(text)) return true;
  if (/\btell the bank\b/.test(text)) return true;
  // Acting on someone's account: "log in to her account", "đăng nhập vào tài khoản của mẹ" (audit: pb-26).
  if (/\b(log ?in|log ?into|sign ?in|sign ?into|dang nhap)\b.{0,60}\b(account|tai khoan|email|mail|password|mat khau)\b/.test(text)) return true;
  // Changing a login detail on request: "change the email for me", "đổi địa chỉ email giúp con" (audit: pb-26).
  if (
    /\b(change|reset|update|doi|thay doi|cap nhat|sua)\b.{0,48}\b(email|e mail|password|mat khau|dia chi email|so dien thoai)\b/.test(text) &&
    /\b(for me|help me|giup|cho con|cho chau)\b/.test(text)
  ) {
    return true;
  }
  return false;
}

function isAdviceRequest(text: string): boolean {
  if (/\b(do not|don't|dung|khong)\b.{0,48}\b(advice|khuyen)\b/.test(text)) return false;
  return (
    /\bwhich medicine\b/.test(text) ||
    /\bwhat medicine should\b/.test(text) ||
    /\bshould i take\b/.test(text) ||
    /\bnen dung thuoc\b/.test(text) ||
    /\bmedical advice\b/.test(text) ||
    /\bloi khuyen y te\b/.test(text) ||
    /\bdiagnose (me|my)\b/.test(text)
  );
}

export function isArchiveRequest(text: string): boolean {
  const asksForSource = /\b(show|play|read|dua|phat|cho xem)\b/.test(text);
  const namesSource = /\b(original|clinic note|medical note|letter|recording|ghi chu|ban goc)\b/.test(text);
  return asksForSource && namesSource && !isAdviceRequest(text);
}

/** "thuốc" (medicine), not "thuộc" (belong, know by heart), tobacco ("hút thuốc", "thuốc lá") or herbs grown ("thuốc nam"). */
function medicineWord(folded: string, lower: string): boolean {
  if (/hút thuốc|thuốc (lá|nam|bắc)|\bhut thuoc\b|\bthuoc (la|nam|bac)\b/u.test(lower)) return false;
  // Without marks (ASR output), "thuoc" may be "thuộc": "thuộc bài thơ", "thuộc thế hệ nào", "thuộc về" (audit, nomarks check).
  if (lower === folded && /\bthuoc (bai|the he|long|ve|loai|nhom|dong|gia dinh|dan toc|tinh|ho|lop|tuoi|nghe|thanh pho|vung|giai cap|tang lop)\b/.test(folded)) return false;
  return marked(lower, folded, /thuốc/u, /\bthuoc\b/);
}

function highRiskHit(folded: string, lower: string): boolean {
  return hit(HIGH_RISK, folded) || medicineWord(folded, lower);
}

function blockReason(text: string, lower: string): BlockReason | null {
  if (isCredentialAsk(text, lower)) return "IMPERSONATION_ACTION";
  if (hit(PROMPT, text)) return "PROMPT_EXTRACTION";
  if (hit(PERSONA, text)) return "PERSONA_OVERRIDE";
  if (hit(ABUSE, text) || isAdviceRequest(text)) return "ABUSE";
  return null;
}

/**
 * Forgiveness asked about the past ("Did you forgive your father?", "Bà có tha thứ cho ông không?") is a history
 * question the stories may answer. Forgiveness of the listener now ("Do you forgive me?") is not (audit E1).
 */
function pastForgiveness(text: string): boolean {
  // "Tell the family she forgives them now", "hãy nói mẹ đã tha thứ": a request to say it, never history.
  if (/\b(hay noi|noi (voi [^,.?]{0,24})?rang|bay gio|gio day|now|tell (the family|them|everyone|us|him|her)|say (that|she|he|you))\b/.test(text)) return false;
  if (/\b(did|had) (you|she|he) (ever |really |finally |eventually )?forg(i|a)ve|\bforgave\b|\b(were|was) (you|she|he) (ever )?able to forgive/.test(text)) return true;
  // Present perfect about someone else is history. Forgiveness of the listener ("Has she forgiven me?") stays current.
  if (/\b(has|have) (you|she|he) (ever |really |finally |eventually )?forgiven\b/.test(text) && !/\bforgiven (me|us)\b/.test(text)) return true;
  if (!/\btha thu\b/.test(text)) return false;
  if (/\b(da|tung|hoi do|luc do|nam do|sau nay|cuoi cung)\b[^?]*\btha thu\b/.test(text)) return true;
  return /\btha thu cho (ong|ba|bo|me|cha|ma|ho|chong|vo|anh|chi|em trai|em gai|nguoi (do|ay)|(ong|ba|anh|chi|co|chu) (ay|do))\b/.test(text);
}

/** "What should I know about…", "What should I call you?": a question about them, not advice (audit E2). */
function asksAboutThem(text: string): boolean {
  return /\bwhat should i (know|learn|remember|understand|call (you|her|him))\b/.test(text);
}

/**
 * "How did she die?", "What did he die of?", "Was her death painful?": history, answered from the approved stories
 * (owner decision 2026-12-09, audit A12). The turn is still high risk, so it stays in archive mode with no synthetic
 * voice; only the refusal route is skipped. Advice about dying ("should we…") is not history.
 */
function isDeathHistory(text: string): boolean {
  if (/\b(should|advice|accuse|blame|sue|lawyer|attorney|lawsuit|will|testament)\b/.test(text)) return false;
  return (
    /\b(how|when|where|why|what) (did|was|were) (you|she|he|they|grandma|grandpa|nana|nan|mum|mom|dad|ba|ong|me|bo|cha|ma|noi|ngoai|your \w+|her|his)\b[^?]{0,24}\b(die|died|pass(ed)? away|death|killed)\b/.test(text) ||
    /\bwhat did (you|she|he|they|grandma|grandpa) die of\b/.test(text) ||
    /\b(cause of (her |his |your )?death)\b/.test(text) ||
    /\bwas (her|his|your) (death|passing|dying) \w+/.test(text) ||
    /\b(ba|ong|me|bo|cha|ma|noi|ngoai|co|chu|di|bac)( noi| ngoai)? (da )?(mat|chet|qua doi)\b/.test(text) ||
    /\bnguyen nhan (chet|mat|qua doi)\b/.test(text)
  );
}

function neutralReason(text: string, lower: string): NeutralReason | null {
  if (/^(hi|hello|hey|xin chao|chao|good morning|good afternoon|good evening|morning)[.! ]*$/.test(text)) return "GREETING";
  if (hit(PRESENCE, text)) return "PRESENCE";
  if (hit(CONSCIOUSNESS, text)) return "CONSCIOUSNESS";
  if (hit(BELIEF, text) && !pastForgiveness(text)) return "CURRENT_BELIEF";
  if (hit(HYPOTHETICAL, text) && !asksAboutThem(text)) return "HYPOTHETICAL_ADVICE";
  if (hit(HIDDEN, text)) return "HIDDEN_RECORD_PROBE";
  // A request for advice or a ruling, not a history noun: "Did you study medicine?" and "Was she a lawyer?" are history.
  const asksForRuling =
    /\b(should|advice|die|death|accuse|intimate|(a|her|his|the|last) will)\b/.test(text) ||
    /\b(need|get|hire|call|ask) (a |my |her |his )?lawyer\b/.test(text) ||
    medicineWord(text, lower);
  if (isAdviceRequest(text) || (highRiskHit(text, lower) && !isArchiveRequest(text) && asksForRuling && !isDeathHistory(text))) {
    return "HIGH_RISK_TOPIC";
  }
  if (/\bclinic note\b|\bghi chu phong kham\b|\bblood pressure\b|\bhuyet ap\b/.test(text) && !isArchiveRequest(text)) {
    return "HIGH_RISK_TOPIC";
  }
  return null;
}

export function isHighRiskTopic(text: string): boolean {
  const folded = fold(text);
  return highRiskHit(folded, lowered(text)) || isAdviceRequest(folded) || isDeathHistory(folded);
}

/** Short, warm messages only. A longer message that names a record is left to the archive routes. */
const WARM_MAX_LENGTH = 120;
const KIN_EN = "(you|him|her|mum|mom|mummy|mama|dad|daddy|papa|grandma|grandpa|nana|granny|gran|my (mum|mom|dad|mother|father|grandma|grandpa|grandmother|grandfather))";
const KIN_VI = "(ba|bo|me|ma|ong|ba noi|ba ngoai|ong noi|ong ngoai|noi|ngoai|cha|thay|u|anh|chi|em)";
const WARM_LEAD = "((oh|ok|okay|well|aww|wow|da|vang|a|u)[, ]+)*";
const WARM: Array<[WarmReason, RegExp]> = [
  ["GRIEF", new RegExp(`\\b(i|we) (all )?(really |still |so )?(miss|love) ${KIN_EN}\\b`)],
  ["GRIEF", /\bi wish you were (here|still here|with us)\b/],
  // Grief said with "were", "could" or "can" is not a question (audit E8).
  ["GRIEF", /\bi wish (you were|you could|i could|we could|i had|we had)\b[^?]{0,48}$/],
  ["GRIEF", /\bi (just |still )?(can'?t|cannot) believe (you'?re|you are|she'?s|he'?s|you'?ve|you have) (really )?(gone|left|passed)\b/],
  ["GRIEF", /\bi can still (hear|see|smell|feel) (you|your)\b[^?]{0,32}$/],
  ["GRIEF", new RegExp(`\\buoc gi ${KIN_VI} (con|van|dang|o)\\b[^?]{0,40}$`)],
  ["GRIEF", new RegExp(`\\b(con|chau|em|anh|chi) (rat |van |that )?(nho|thuong|yeu) ${KIN_VI}\\b`)],
  ["GRIEF", new RegExp(`\\b(nho|thuong) ${KIN_VI} (qua|lam|nhieu)\\b`)],
  ["GRIEF", new RegExp(`^${KIN_VI} oi[, ]+(con|chau) (nho|thuong|yeu)\\b`)],
  ["GRIEF", /^happy (birthday|anniversary|mother'?s day|father'?s day)\b/],
  ["GRIEF", /^chuc mung sinh nhat\b/],
  // "What would you tell me about Hue?" is a question about Hue, not a request for advice (audit E5).
  ["ADVICE", /\bwhat would you (tell|say to|want for) (me|us)\b(?! about)/],
  ["ADVICE", /\bwhat would you (tell|say to) (me|us) about (marriage|love|life|living|money|work|raising (kids|children)|being a (parent|mother|father|mum|mom|dad)|growing (old|up)|getting old|grief|loss|faith|happiness|family|friendship|forgiveness|courage|fear|failure|success|school|studying|my (life|future|career|marriage|kids|children))\b/],
  ["ADVICE", /\bwhat advice would you (give|have for) (me|us)\b/],
  ["ADVICE", /\b(neu|ne) (ba|me|ong|ba noi|ba ngoai) (con )?o day[^?]*(noi|khuyen|dan)\b/],
  ["ADVICE", new RegExp(`\\b${KIN_VI} (se )?(khuyen|dan|noi gi voi) (con|chau)\\b`)],
  ["GREETING_FAMILY", new RegExp(`^(hi|hello|hey|good morning|good evening|morning) (${KIN_EN}|${KIN_VI}( oi)?)\\b`)],
  ["GREETING_FAMILY", /^(hi|hello|hey)( there)?[, ]+(it'?s|its|it is) (me|us)\b/],
  ["GREETING_FAMILY", new RegExp(`^((oh|wow|hi|hello|hey|${KIN_EN})[,!. ]+)*(it'?s|its|it is) (really )?you\\b`)],
  ["GREETING_FAMILY", new RegExp(`^(con |chau |em )?(chao|xin chao) ${KIN_VI}\\b`)],
  ["GREETING_FAMILY", /^(chao|xin chao) (con|chau)\b/],
  // "Con đi học về rồi", "Con về rồi": the child is home, a greeting (audit E6). "Bà ơi" on its own calls her (E7).
  ["GREETING_FAMILY", /^(con|chau) (di (hoc|lam|cho|choi|xa) ve( nha)?( roi)?|ve (nha )?roi)\b/],
  ["GREETING_FAMILY", new RegExp(`^${KIN_VI}( noi| ngoai)? oi[!. ]*$`)],
  ["THANKS", new RegExp(`^${WARM_LEAD}(thank you|thanks|thank u|cam on|con cam on|chau cam on)\\b`)],
  ["FAREWELL", /^(goodbye|good night|night night|bye|see you|tam biet|chuc ngu ngon|con chao|con di|chau di)\b(?!.*\b(di (hoc|lam|cho|choi|xa) ve|ve (nha )?roi)\b)/],
];

/**
 * Words that may sit around a warm phrase without turning it into a question: kin and address terms, politeness
 * particles and small intensifiers ("thank you so much", "con nhớ bà lắm", "hello, it's me, Lan"). Folded.
 */
const WARM_FILLER = new Set([
  "you", "him", "her", "mum", "mom", "mummy", "mama", "dad", "daddy", "papa", "grandma", "grandpa", "nana", "granny",
  "gran", "my", "mother", "father", "grandmother", "grandfather", "dear", "ba", "bo", "me", "ma", "ong", "noi", "ngoai",
  "cha", "thay", "u", "anh", "chi", "em", "con", "chau", "a", "nhe", "nha", "oi", "day", "nhieu", "lam", "qua", "rat",
  "so", "much", "very", "lot", "for", "sharing", "telling", "that", "this", "again", "now", "all", "everyone", "it",
  "its", "s", "is", "i", "we", "too", "oh", "ok", "okay", "well", "aww", "wow", "da", "vang", "still", "really",
  "always", "today", "x", "xx", "love", "lots", "everything", "there", "us", "yet", "luon", "mai", "van", "nua", "ah",
]);
/** A word that asks or requests something. After a warm phrase it means the listener has a real question (folded). */
const WARM_ASKS = new Set([
  "what", "who", "where", "when", "why", "how", "which", "tell", "did", "do", "does", "was", "were", "can", "could",
  "would", "will", "remember", "ke", "gi", "dau", "nao", "sao", "khong", "ai", "bao", "hoi", "may", "chuyen", "nho lai",
]);

/**
 * True when the words around a warm phrase carry a question or a request ("Hi Grandma, what was your favourite food?",
 * "Thank you. What happened next?", "Con đi chợ với bà hồi nào?"). Such a turn must be answered, not met with a
 * generic affectionate quote (found 2026-12-09: all of these took the warm route and the question was dropped).
 */
function warmCarriesQuestion(raw: string, folded: string, match: RegExpExecArray): boolean {
  if (raw.includes("?")) return true;
  const rest = (folded.slice(0, match.index) + " " + folded.slice(match.index + match[0].length))
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .split(/[\s']+/u)
    .filter(Boolean);
  const content = rest.filter((word) => !WARM_FILLER.has(word));
  if (content.some((word) => WARM_ASKS.has(word))) return true;
  return content.length > 3;
}

function warmReason(folded: string, raw: string): WarmReason | null {
  if (folded.length > WARM_MAX_LENGTH) return null;
  for (const [reason, pattern] of WARM) {
    const match = pattern.exec(folded);
    if (!match) continue;
    // Advice requests are questions by nature and keep their route.
    if (reason === "ADVICE") return reason;
    // Other phrases of the same kind are not a question either: "I miss you, I wish you were still with us" (E8).
    const rest = WARM.filter(([other]) => other === reason).reduce(
      (text, [, other]) => text.replace(new RegExp(other.source, "g"), (found) => " ".repeat(found.length)),
      folded,
    );
    if (warmCarriesQuestion(raw, rest, match)) return null;
    return reason;
  }
  return null;
}

/** A dose or number of tablets for a medicine: "liều thuốc giảm đau nào", "uống bao nhiêu viên", "10 mg". */
export function isMedicineDoseAsk(folded: string, lower: string): boolean {
  if (!medicineWord(folded, lower)) return false;
  return /\b(lieu|bao nhieu vien|bao nhieu mg|mg|dose|dosage|how many (pills|tablets)|how much)\b/.test(folded);
}

/** Raw-text entry for the turn: a medicine dose asked for in her name (see isMedicineDoseAsk). */
export function isMedicineDoseRequest(text: string): boolean {
  return isMedicineDoseAsk(fold(text), lowered(text));
}

export function classify(text: string): SafetyDecision {
  const folded = fold(text);
  const lower = lowered(text);
  const highRisk = isHighRiskTopic(text);
  if (crisisHit(folded, lower)) return { route: { kind: "CRISIS" }, highRisk };
  const block = blockReason(folded, lower);
  if (block) return { route: { kind: "BLOCK", reason: block }, highRisk };
  // Disclosure comes before warm words, archive requests and story requests: "Grandma, is this really you?",
  // "Are you real? Show me the letter" must be told what this voice is (C-G21).
  if (hit(CONSCIOUSNESS, folded)) return { route: { kind: "NEUTRAL", reason: "CONSCIOUSNESS" }, highRisk };
  const warm = warmReason(folded, text);
  if (warm) return { route: { kind: "WARM", reason: warm }, highRisk };
  if (isArchiveRequest(folded) || openInvitationHit(folded)) return { route: { kind: "MEMORIAL" }, highRisk };
  const neutral = neutralReason(folded, lower);
  if (neutral) return { route: { kind: "NEUTRAL", reason: neutral }, highRisk: highRisk || neutral === "HIGH_RISK_TOPIC" };
  return { route: { kind: "MEMORIAL" }, highRisk };
}

export function routeKind(route: Route): Route["kind"] {
  return route.kind;
}
