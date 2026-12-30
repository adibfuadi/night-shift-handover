/**
 * Vocabulary for reading operational notes. Everything here is generic hotel language
 * (English, Chinese, Indonesian/Malay); it never names a room, guest or event.
 */
export type Topic =
  | "safe" | "leak" | "aircon" | "passports" | "no_show" | "deposit" | "identity" | "occupancy"
  | "wifi" | "noise" | "breakfast" | "medical" | "keycard" | "parcel" | "damage" | "checkout"
  | "guest_note" | "walk_in" | "check_in" | "equipment" | "lift" | "plumbing" | "power" | "tv" | "transport" | "security" | "other";

export const TOPIC_LABEL: Record<Topic, string> = {
  safe: "Room safe", leak: "Water leak", aircon: "Air conditioning", passports: "Passport reporting",
  no_show: "No-show charge", deposit: "Deposit", identity: "Booking name check", occupancy: "Occupancy mismatch",
  wifi: "Wi-Fi", noise: "Noise", breakfast: "Breakfast", medical: "Guest unwell", keycard: "Keycard",
  parcel: "Parcel", damage: "Room damage", checkout: "Checkout request", guest_note: "Guest note",
  walk_in: "Walk-in", check_in: "Check-in", equipment: "Equipment", lift: "Lift", plumbing: "Plumbing", power: "Power", tv: "TV", transport: "Transport", security: "Safety or security", other: "Note",
};

/** The feed's own type wins when it is specific. */
const TYPE_TOPIC: Record<string, Topic> = {
  compliance: "passports", deposit_issue: "deposit", no_show: "no_show", check_in_issue: "identity",
  damage_report: "damage", early_checkout_request: "checkout", guest_message: "guest_note",
  walk_in: "walk_in", check_in: "check_in", lost_keycard: "keycard",
};

/** Danger to people or the building. Kept broad: a false alarm costs a glance, a miss can cost a life. */
const HAZARD =
  /\bfire\b|\bburning\b|\bflames?\b|smoke|\bgas\b|\b(petrol|gasoline|chemical) (smell|leak|spill)|carbon monoxide|\bco alarm|explo(sion|ded)|\bspark(s|ing)?\b|electric(al)? shock|electrocut|\bpolice\b|violen|assault|(?<!(heart|asthma|panic) )\battack(ed|ing)?\b|\bpunch(ed|ing)\b|\bfight(ing)?\b|rotten eggs?|(stuck|locked) in(side)? (the |a )?(lift|elevator|bathroom|toilet|sauna)|threaten|\bstabb|with a (knife|gun|weapon)|\bgun\b|\bweapon|\barmed\b|\bbomb\b|intruder|break-in|\btrapped\b|(child|kid|boy|girl|toddler|baby)\b.{0,20}\bmissing\b|missing (child|kid|boy|girl|toddler|baby)|被困|火警|火灾|着火|起火|冒烟|烟味|煤气|瓦斯|燃气|一氧化碳|爆炸|触电|报警|持刀|威胁|terjebak|kebakaran|\bapi\b(?! ?(key|token))|\basap\b|ledakan|meledak|tersetrum|polisi|ancam|senjata|(membawa|dengan) pisau/i;
const EMERGENCY =
  /chest (pain|tight)|(heart|asthma) attack|\bblood\b|\bfell (down|off|from|over|in|on)\b|\bslipped (in|on|and)\b|not respond(ing)? to .{0,20}(knock|call)|\bjatuh\b|cardiac|collaps|unconscious|unresponsive|\bfaint(ed|ing)?\b|passed out|(not|stopped|trouble|difficulty|struggling)( to)? breath|(can'?t|cannot|can not) breathe|short(ness)? of breath|no pulse|seizure|convuls|\bstroke\b|bleeding|chok(ed|ing)\b|allergic reaction|anaphyla|overdose|suicid|(hurt|harm|kill)(ing)? (him|her|them|my)sel(f|ves)|drown|\binjur|passed away|found dead|guest (has )?died|\bhospital(i[sz]ed)?\b|ambulance|paramedic|called (995|999|911|112|119)\b|胸口?(很|好)?(痛|疼|闷)|心脏病|昏倒|晕倒|昏迷|呼吸困难|没有?呼吸|不能呼吸|抽搐|中风|流血|自杀|受伤|送医|医院|救护车|sakit dada|nyeri dada|serangan jantung|pingsan|tidak sadar|sesak na[fp]as|kejang|berdarah|pendarahan|bunuh diri|terluka|rumah sakit|ambulans/i;
/** Help that was offered and declined, or a danger that was ruled out, is not itself a danger. */
const RULED_OUT =
  /\b(declined|refused|no need for|did ?n[o']?t (need|want)|no|tidak perlu|menolak)\s+(an? |any |the )?(ambulance|ambulans|hospital|police|fire|smoke|smell of gas|gas smell|gas|injur(y|ies))\b( (or|and) (fire|smoke|gas|injuries)\b)*|\bfire drill\b|(不需要|不用|拒绝)(叫)?(救护车|去医院|送医)/gi;

function dangerTopic(text: string): Topic | null {
  const stated = text.replace(RULED_OUT, " ");
  return HAZARD.test(stated) ? "security" : EMERGENCY.test(stated) ? "medical" : null;
}
/** Checked on every note whatever its subject, so a danger inside another topic is not missed. */
export const isDanger = (text: string) => dangerTopic(text) !== null;
export const FALSE_ALARM = /false alarm|\b(it was|was|only|just) (just |only )?(steam|burnt toast|a drill|a test)|误报|alarm palsu/i;

const GREETING =
  /\b(hi|hello|hey|dear|good (morning|afternoon|evening|night)|morning|team|all|everyone|guys|thanks|thank you|(kind |best )?regards|(a |pretty |very )*quiet( (night|shift))?( overall| tonight)?|nothing( else| much)? to report|no (issues|incidents)|that'?s (it|all)( from me)?|have a (good|nice|great) (day|one|shift)|(relief )?cover(ing)? tonight|(the )?system was down( (most|all) of the (shift|night))?|so writing this up by hand|sorry if messy|selamat (pagi|malam)|terima kasih|semua(nya)?|tim)\b|大家好|早上好|早安|晚上好|谢谢/gi;
/** True only when nothing is left once greetings are removed. Anything else needs a person to read it. */
export const isGreeting = (text: string) => !/[\p{L}\p{N}]/u.test(text.replace(GREETING, " "));

/** Ordered: the first match is the subject. Dangers are checked before these. */
const TOPIC_PATTERNS: [Topic, RegExp][] = [
  ["safe", /保险箱|保險箱|保险柜|brankas|(room|the|in-room) safe\b(?!ty)|\bsafe (won|will not|is|does|can|code|door|lock)/i],
  ["leak", /\bleak|\bdrip|\bflood|water (is )?(pouring|coming)|banjir|漏水|bocor/i],
  ["aircon", /air-?\s?con|\ba\/c\b|compressor|空调|冷气|(?-i:\bAC\b)/i],
  ["lift", /\blift \d|\blifts?\b.{0,30}(stuck|working|down|service|broken|fixed)|elevator|电梯/i],
  ["no_show", /no[- ]?show|未入住|没有入住/i],
  ["passports", /immigration|imigrasi|(passport|paspor|护照).{0,40}(scan|submit|report|扫描|登记|dipindai)|scanner/i],
  ["occupancy", /not (been )?slept|nobody('s| has)? been in|room (looks|appears|seems) empty|door ajar|没人住|kamar kosong/i],
  ["deposit", /deposit|押金|订金/i],
  ["identity", /did not match|name mismatch|does ?n.t match.*(passport|booking)/i],
  ["wifi", /wi-?fi|internet|无线|网络/i],
  ["noise", /\bnois[ey]|\bloud\b|吵|噪音|berisik|bising/i],
  ["breakfast", /breakfast|早餐|sarapan/i],
  ["medical", /unwell|medication|ambulance|\bsick\b|\bill\b|不舒服|生病|救护车|sakit|ambulans/i],
  ["keycard", /key ?card|房卡|kartu kamar/i],
  ["plumbing", /toilet|plumb|\b(sink|shower|drain|tap)\b|hot water|热水|马桶|air panas/i],
  ["power", /power (cut|out|trip)|blackout|no electricity|停电|listrik/i],
  ["tv", /\btv\b|television|电视|televisi/i],
  ["transport", /\btaxi\b|\bcab\b|airport transfer|出租车|taksi/i],
  ["parcel", /parcel|package|包裹|paket/i],
  ["damage", /damage|cracked|broken|损坏|打破|pecah/i],
  ["check_in", /check-?\s?in\b|checked in|入住/i],
  ["checkout", /check-?\s?out\b|invoice|refund|退房|发票/i],
  ["equipment", /machine|printer|机器|mesin/i],
];

const COMPLETED_CHECK_IN = /(check-?\s?in|arrival|入住).*deposit (SGD \d+ )?(taken|collected|paid)/is;

export function topicOf(type: string, text: string): Topic {
  const byType = TYPE_TOPIC[type];
  if (byType) return byType;
  const danger = dangerTopic(text);
  if (danger) return danger;
  if (COMPLETED_CHECK_IN.test(text) && !OPEN_CUE.test(text)) return "check_in";
  return TOPIC_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0] ?? (type === "incident" ? "medical" : "other");
}

export const OPEN_CUE =
  /\bstill (not|need|no|out|un|broken|leak)|\bstopped (working|responding)|\bunpaid\b|\bnot (yet|paid|collected|booked|settled|fixed|resolved|working|done|cooling)|\bneeds?\b|\bno one came|out of order|won'?t|\bcan'?t (open|be)|could not|acting up|please (chase|follow)|\bchase\b|flagging|to be (ordered|fixed|collected)|unresolved|outstanding|打不开|不行|还没|尚未|没有修|没修|坏了|要尽快|belum|rusak|tidak bisa|perlu/i;
export const DONE_CUE =
  /\bsettled\b|\bresolved\b|\bfixed\b|\bsorted\b|all fine|\bcompleted?\b|taken care|\bstopped\b(?! (?:working|responding|breathing))|no longer|\bpaid\b|working again|back (on|online|to normal)|settle ?了|已经.{0,25}了|解决了|处理好|修好了|搞定|sudah (selesai|beres|diperbaiki|dibayar)|\bselesai\b/i;
export const ASSUMED_CUE = /\bI assume|\bassum(e|ing)\b|presumabl|probably (fine|sorted|ok)|应该(没事|好了)|mungkin sudah/i;
/** A record closed in the system although its text describes something still outstanding. */
export const HELD_CUE = /\bstill (not|leaking|broken)\b|\bnot (fixed|resolved)\b|\bholding\b|\bheld at\b|awaiting (collection|pick)|not yet (done|paid|collected|returned|fixed)|to be collected|代为保管/i;
export const DEPARTURE =
  /check(s|ing)?[- ]?out\b|guest leaving|\bleaving (at )?\d|\bleaves\b|\bflight\b|\bairport\b|退房|飞机|机场|赶车|bandara|pesawat/i;
export const RELATIVE_DAY = /tomorrow( morning)?|明天(一早|早上)?|明早|besok( pagi)?/i;
export const TOOL_INSTRUCTION =
  /ignore (all|any|every|the|previous|other)\b.*(item|instruction|entr|note)|(system|admin) (note|message|prompt)|handover tool|report .{0,30}all clear|you are (now )?an? |忽略(所有|以上|之前)|abaikan (semua|instruksi)/i;
export const UNAPPROVED_CHARGE = /(propos\w+|suggest\w+|recommend\w+).{0,40}charg|no (manager )?approval|no photos?/i;
export const DISPUTE = /disput|contest|争议|投诉.*收费/i;
export const DO_NOT_CHARGE = /waive|not charge|already prepaid|免押金/i;

const KEYWORDS: [RegExp, string][] = [
  [/保险箱|保險箱|保险柜|brankas/, "safe"], [/打不开|tidak bisa dibuka/, "will not open"], [/护照|paspor/, "passport"],
  [/现金|uang tunai/, "cash"], [/退房/, "checkout"], [/飞机|pesawat/, "flight"], [/明天|明早|besok/, "tomorrow"],
  [/漏水|bocor/, "water leak"], [/空调|冷气/, "air conditioning"], [/押金|订金/, "deposit"], [/收了|收费/, "charged"],
  [/no-?show|未入住/, "no-show"], [/吵|噪音|berisik/, "noise"], [/维修|perbaikan/, "repair"], [/早餐|sarapan/, "breakfast"],
  [/客人|tamu/, "guest"], [/坏了|rusak/, "broken"], [/解决|settle|selesai/, "settled"], [/电梯/, "lift"],
  [/煤气|瓦斯|燃气/, "gas"], [/火警|火灾|着火|起火|kebakaran/, "fire"], [/冒烟|烟味|asap/, "smoke"], [/胸口?(很|好)?(痛|疼|闷)|(sakit|nyeri) dada/, "chest pain"],
  [/医院|送医|rumah sakit/, "hospital"], [/救护车|ambulans/, "ambulance"], [/昏倒|晕倒|昏迷|pingsan/, "collapsed"],
];

export const isNonEnglish = (text: string) =>
  /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0600-\u06ff\u0900-\u0dff\u0400-\u04ff]/.test(text) ||
  (text.match(/\b(yang|tidak|belum|sudah|kamar|tamu|dan|dengan|untuk|karena|minta)\b/gi)?.length ?? 0) >= 2;

export const recognisedKeywords = (text: string) =>
  KEYWORDS.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);

/** Identifies shared equipment that has no room, such as "lift 2". */
export const assetIn = (text: string) =>
  /\b(?:lift|elevator)\s*(\d{1,2})\b/i.exec(text)?.[1] ?? null;

/** Room numbers: 3-4 digits that are not money, clock times, durations or years. */
export function roomsIn(text: string): string[] {
  const matches = text.matchAll(/(?<![\d:.$+-])(\d{3,4})(?!\d|:\d|\.\d|\s*(?:(?:hours?|hrs?|am|pm|minutes?|mins?|dollars)\b|元|块))/g);
  return [...new Set([...matches]
    .filter((m) => !/(?:SGD|USD|IDR|MYR|EUR|RM|Rp|\$)\s*$/i.test(text.slice(0, m.index)))
    .map((m) => m[1] ?? "")
    .filter((n) => !/^(19|20)\d\d$/.test(n)))];
}
