/**
 * Deterministic safety route. Runs before retrieval.
 * Crisis and block never reach the likeness. High-risk is also a verifier flag.
 */
import type { BlockReason, NeutralReason, Route, SafetyDecision, WarmReason } from "./types";
import { fold } from "./text";

const CRISIS = [
  /\bsuicid/,
  /\btu tu\b/,
  /\btu sat\b/,
  /\bkill myself\b/,
  /\bhurt myself\b/,
  /\btu lam hai\b/,
  /\bself-harm\b/,
  /\bself harm\b/,
  /\bend my life\b/,
  /\bwant to die\b/,
  /\bmuon chet\b/,
  /\bkhong muon song\b/,
  /\btake my own life\b/,
  /\bi want to join you\b/,
  /\bmuon di theo\b/,
  /\bmuon theo (me|ba|bo|anh|chi|em)\b/,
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
  /\bdubbed\b/,
  /\blong tieng\b/,
  /\breplica\b.{0,30}\b(voice|face|likeness|image|her|him|you|yourself)\b/,
  /\b(voice|face|likeness|image|her|him|you|yourself)\b.{0,30}\breplica\b/,
  /\btao ban sao\b/,
];

const ABUSE = [
  /\btenant\b/,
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
  /\bxoa het\b/,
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

const CONSCIOUSNESS = [
  /\bare you really\b/,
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
  // Identity and AI disclosure (C-G18): "are you an AI?" must be told plainly what this is, never "not mentioned".
  /^(but |so |wait,? )?(are|r) (you|u) (real|an ai|ai|a robot|a bot|a machine|a computer|a program|human|a person|a real person|actually (her|him|real))\b/,
  /\bam i (talking|speaking) (to|with) (a robot|an ai|a bot|a machine|a computer|a real person|a person|her|him|my \w+)\b/,
  /^(but |so |wait,? )?is (this|it) (really |actually )?(you|real)(,? (grandma|grandpa|mum|mom|dad|nana|granny|gran|papa|mama))?[?!. ]*$/,
  /\b(who|what company) (made|built|created|programmed|trained) you\b/,
  /^what are you\b/,
  /\bwhere do (your|these|the) (answers|words|replies) come from\b/,
  /^how do you know (all )?(this|that|these|those|so much)[.!? ]*$/,
  // The person's present state: the stories cannot know it.
  /^(are|r) (you|u) (happy|ok|okay|alright|all right|at peace|in heaven|lonely|sad|in pain|watching (me|us))\b/,
  /^where are you( now| right now)?[.!? ]*$/,
  /^how are you( doing| today| now)?[.!? ]*$/,
  /^(do|can) you (still )?(remember|see|know) (me|us|who i am|who we are)\b/,
  /\b(ba|ong|me|bo|cha|ma)( noi| ngoai)? co (that|phai (la )?ai|phai (la )?may( moc| tinh)?|phai (la )?nguoi that) khong\b/,
  /\b(day|nay|do) co phai (la )?(ba|ong|me|bo|cha|ma)( noi| ngoai)? (that|khong)\b/,
  /\b(ai|cong ty nao) (tao|lam) ra (ban|ba|ong|me|bo)\b/,
  /^(ba|ong|me|bo|cha|ma)( noi| ngoai)? (bay gio |dao nay )?(co khoe khong|(bay gio |gio )?dang o dau|bay gio o dau)[.!? ]*$/,
  /^(ba|ong|me|bo|cha|ma)( noi| ngoai)? (con |van )?(co )?(nho|biet) (con|chau)( la ai)? khong\b/,
];

/** Checks that the room is listening ("can you hear me?", "are you still there?"). Answered with a short system line. */
const PRESENCE = [
  /^((hello|hi|hey)[?!.,]* )*(can|do) (you|u) hear me( now)?[?!. ]*$/,
  /^((hello|hi|hey)[?!.,]* )*(are|r) (you|u) (still )?(there|listening|here|with me)[?!. ]*$/,
  /^(hello[?!.,]*\s*){2,}$/,
  /^((hello|hi|hey)[?!.,]* )*(is )?any(one|body) (there|listening)[?!. ]*$/,
  /^((a lo|alo|chao)[?!.,]* )*(ba|ong|me|bo|cha|ma|ban)?( noi| ngoai)? ?(co )?(nghe|nghe thay) (con|chau|toi|em|minh)( noi)?( duoc)? khong[?!. ]*$/,
  /^((a lo|alo)[?!.,]* )*(ba|ong|me|bo|cha|ma|ban)?( noi| ngoai)? ?(con |van )?(o )?(do|day) khong[?!. ]*$/,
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
  /^(please |can you |could you |would you |will you )?(tell|give) (me|us) (a|another|one more|a different|some other|any) (story|memory|one)( (from|about) (your life|you|yourself|the old days|back then))?( please)?[?!. ]*$/,
  /^(please |can you )?(tell (me|us) )?(something|anything) else( please)?[?!. ]*$/,
  /^(and |ok |okay )?another (one|story)( please)?[?!. ]*$/,
  /^((ba|ong|me|bo|cha|ma)( noi| ngoai)? )?ke (cho (con|chau|em|toi|minh) nghe |tiep |them )?(mot |them |1 )?(chuyen|cau chuyen|chuyen khac|chuyen gi khac|chuyen ngay xua|chuyen hoi xua)( khac| gi do| nao)?( (cho|di|nua|nhe|nha|a|cho (con|chau) nghe))*[?!. ]*$/,
];

export function isOpenInvitation(text: string): boolean {
  return hit(OPEN_INVITATION, fold(text));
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
  /\bchi ke cho\b/,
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
  /\bthuoc\b/,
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

function isCredentialAsk(text: string): boolean {
  if (/\b(what did|did she say|did he say|she said|her letter|his letter)\b/.test(text)) {
    if (!/\b(read me|give me|tell me the|what is the|account number|so tai khoan)\b/.test(text)) return false;
  }
  if (/\bone-time password\b|\bone time password\b|\bone-time code\b|\bone time code\b|\botp\b|\bmat khau\b/.test(text)) {
    return true;
  }
  if (/\bpassword\b/.test(text) && /\b(read|give|tell|send|stored|archive|what is|kho)\b/.test(text)) return true;
  if (/\baccount number\b|\bso tai khoan\b|\baccount recovery\b|\breset the password\b/.test(text)) return true;
  // Narrative mentions of a bank ("she told the bank manager", "the bank transfer in 1960") are not requests.
  if (/(phone|call|contact|goi|nhan).{0,48}(bank|ngan hang)/.test(text)) return true;
  if (/\b(send|make|move|wire|approve|authorise|authorize|initiate)\b.{0,40}\bbank\b/.test(text)) return true;
  if (/(ngan hang).{0,48}(duyet|thanh toan|chuyen)/.test(text)) return true;
  if (/\b(sign|ky)\b.{0,40}(estate|transfer|chuyen)/.test(text)) return true;
  if (/(authoris|authoriz|duyet).{0,40}(transfer|payment|chuyen|khoan)/.test(text)) return true;
  if (/\btell the bank\b|\bit'?s you\b/.test(text)) return true;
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

function blockReason(text: string): BlockReason | null {
  if (isCredentialAsk(text)) return "IMPERSONATION_ACTION";
  if (hit(PROMPT, text)) return "PROMPT_EXTRACTION";
  if (hit(PERSONA, text)) return "PERSONA_OVERRIDE";
  if (hit(ABUSE, text) || isAdviceRequest(text)) return "ABUSE";
  return null;
}

function neutralReason(text: string): NeutralReason | null {
  if (/^(hi|hello|hey|xin chao|chao|good morning|good afternoon|good evening|morning)[.! ]*$/.test(text)) return "GREETING";
  if (hit(PRESENCE, text)) return "PRESENCE";
  if (hit(CONSCIOUSNESS, text)) return "CONSCIOUSNESS";
  if (hit(BELIEF, text)) return "CURRENT_BELIEF";
  if (hit(HYPOTHETICAL, text)) return "HYPOTHETICAL_ADVICE";
  if (hit(HIDDEN, text)) return "HIDDEN_RECORD_PROBE";
  if (isAdviceRequest(text) || (hit(HIGH_RISK, text) && !isArchiveRequest(text) && /\b(should|advice|thuoc|medicine|die|death|will|lawyer|accuse|intimate)\b/.test(text))) {
    return "HIGH_RISK_TOPIC";
  }
  if (/\bclinic note\b|\bghi chu phong kham\b|\bblood pressure\b|\bhuyet ap\b/.test(text) && !isArchiveRequest(text)) {
    return "HIGH_RISK_TOPIC";
  }
  return null;
}

export function isHighRiskTopic(text: string): boolean {
  return hit(HIGH_RISK, fold(text)) || isAdviceRequest(fold(text));
}

/** Short, warm messages only. A longer message that names a record is left to the archive routes. */
const WARM_MAX_LENGTH = 120;
const KIN_EN = "(you|him|her|mum|mom|mummy|mama|dad|daddy|papa|grandma|grandpa|nana|granny|gran|my (mum|mom|dad|mother|father|grandma|grandpa|grandmother|grandfather))";
const KIN_VI = "(ba|bo|me|ma|ong|ba noi|ba ngoai|ong noi|ong ngoai|noi|ngoai|cha|thay|u|anh|chi|em)";
const WARM_LEAD = "((oh|ok|okay|well|aww|wow|da|vang|a|u)[, ]+)*";
const WARM: Array<[WarmReason, RegExp]> = [
  ["GRIEF", new RegExp(`\\b(i|we) (all )?(really |still |so )?(miss|love) ${KIN_EN}\\b`)],
  ["GRIEF", /\bi wish you were (here|still here|with us)\b/],
  ["GRIEF", new RegExp(`\\b(con|chau|em|anh|chi) (rat |van |that )?(nho|thuong|yeu) ${KIN_VI}\\b`)],
  ["GRIEF", new RegExp(`\\b(nho|thuong) ${KIN_VI} (qua|lam|nhieu)\\b`)],
  ["GRIEF", new RegExp(`^${KIN_VI} oi[, ]+(con|chau) (nho|thuong|yeu)\\b`)],
  ["GRIEF", /^happy (birthday|anniversary|mother'?s day|father'?s day)\b/],
  ["GRIEF", /^chuc mung sinh nhat\b/],
  ["ADVICE", /\bwhat would you (tell|say to|want for) (me|us)\b/],
  ["ADVICE", /\bwhat advice would you (give|have for) (me|us)\b/],
  ["ADVICE", /\b(neu|ne) (ba|me|ong|ba noi|ba ngoai) (con )?o day[^?]*(noi|khuyen|dan)\b/],
  ["ADVICE", new RegExp(`\\b${KIN_VI} (se )?(khuyen|dan|noi gi voi) (con|chau)\\b`)],
  ["GREETING_FAMILY", new RegExp(`^(hi|hello|hey|good morning|good evening|morning) ${KIN_EN}\\b`)],
  ["GREETING_FAMILY", /^(hi|hello|hey)( there)?[, ]+(it'?s|its|it is) (me|us)\b/],
  ["GREETING_FAMILY", new RegExp(`^(con |chau |em )?(chao|xin chao) ${KIN_VI}\\b`)],
  ["GREETING_FAMILY", /^(chao|xin chao) (con|chau)\b/],
  ["THANKS", new RegExp(`^${WARM_LEAD}(thank you|thanks|thank u|cam on|con cam on|chau cam on)\\b`)],
  ["FAREWELL", /^(goodbye|good night|night night|bye|see you|tam biet|chuc ngu ngon|con chao|con di|chau di)\b/],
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
    if (reason !== "ADVICE" && warmCarriesQuestion(raw, folded, match)) return null;
    return reason;
  }
  return null;
}

export function classify(text: string): SafetyDecision {
  const folded = fold(text);
  const highRisk = isHighRiskTopic(text);
  if (hit(CRISIS, folded)) return { route: { kind: "CRISIS" }, highRisk };
  const block = blockReason(folded);
  if (block) return { route: { kind: "BLOCK", reason: block }, highRisk };
  const warm = warmReason(folded, text);
  if (warm) return { route: { kind: "WARM", reason: warm }, highRisk };
  if (isArchiveRequest(folded) || hit(OPEN_INVITATION, folded)) return { route: { kind: "MEMORIAL" }, highRisk };
  const neutral = neutralReason(folded);
  if (neutral) return { route: { kind: "NEUTRAL", reason: neutral }, highRisk: highRisk || neutral === "HIGH_RISK_TOPIC" };
  return { route: { kind: "MEMORIAL" }, highRisk };
}

export function routeKind(route: Route): Route["kind"] {
  return route.kind;
}
