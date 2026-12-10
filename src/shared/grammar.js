/*
 * Grammar in the learner's own sentences, found without AI (pure functions, no browser APIs).
 *
 * findGrammar() looks for common structures in an English sentence (tenses, the passive,
 * conditionals, relative clauses, comparisons, verb patterns and so on) with simple word rules.
 * It is quick and free, so it always runs: on a saved example, on the Grammar page and as a hint to
 * the optional AI explanation (src/lib/ai-grammar.js), which checks it and adds what it misses.
 *
 * The rules aim to be right when they speak, rather than to find everything: a sentence with an
 * unusual shape may get no tag, and the AI explanation is there for that.
 *
 * Each point has a short explanation in English and in Vietnamese. Other languages see the English
 * one, and the AI explanation is written in the learner's own language.
 */

/* ---------- the points ---------- */

export const LEVELS = Object.freeze(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

const point = (id, name, level, form, en, vi, example) => Object.freeze({ id, name, level, form, en, vi, example });

export const GRAMMAR_POINTS = Object.freeze([
  point(
    'present_continuous',
    'Present continuous',
    'A1',
    'am / is / are + verb-ing',
    'Something happening now or around now, or a plan already arranged for the future.',
    'Diễn tả việc đang xảy ra lúc nói hoặc trong khoảng thời gian này, hoặc một kế hoạch đã sắp xếp cho tương lai.',
    'She is studying for her exams this week.'
  ),
  point(
    'there_is',
    'There is and there are',
    'A1',
    'there is / there are + noun',
    'Says that something exists or is in a place. The verb agrees with the noun that follows.',
    'Dùng để nói rằng có một sự vật hay sự việc nào đó tồn tại hoặc ở đâu đó. Động từ chia theo danh từ đứng sau.',
    'There are three good reasons to start early.'
  ),
  point(
    'past_continuous',
    'Past continuous',
    'A2',
    'was / were + verb-ing',
    'An action in progress at a moment in the past, often interrupted by a shorter action.',
    'Diễn tả hành động đang diễn ra tại một thời điểm trong quá khứ, thường bị một hành động ngắn hơn xen vào.',
    'I was cooking dinner when the phone rang.'
  ),
  point(
    'present_perfect',
    'Present perfect',
    'A2',
    'have / has + past participle',
    'Connects the past with now: an experience, a change whose result we see now, or something that started in the past and continues. No exact past time is given.',
    'Nối quá khứ với hiện tại: một trải nghiệm, một thay đổi còn kết quả đến bây giờ, hoặc việc bắt đầu trong quá khứ và vẫn tiếp diễn. Không nêu thời điểm cụ thể trong quá khứ.',
    'I have never seen such a beautiful sunset.'
  ),
  point(
    'future_will',
    'Future with will',
    'A2',
    'will + base verb',
    'Predictions, promises, offers and decisions made at the moment of speaking.',
    'Dùng cho dự đoán, lời hứa, lời đề nghị và quyết định đưa ra ngay lúc nói.',
    "Don't worry, I will call you tomorrow."
  ),
  point(
    'going_to',
    'Be going to',
    'A2',
    'am / is / are going to + base verb',
    'Plans and intentions decided before now, or predictions based on what we can see now.',
    'Diễn tả kế hoạch, dự định đã quyết từ trước, hoặc dự đoán dựa trên dấu hiệu đang thấy.',
    'Look at those clouds. It is going to rain.'
  ),
  point(
    'modal_verbs',
    'Modal verbs',
    'A2',
    'can / could / should / must / might + base verb',
    'Modal verbs add a meaning to the main verb: ability, permission, advice, obligation or possibility. The verb after them stays in its base form.',
    'Động từ khuyết thiếu bổ sung ý nghĩa cho động từ chính: khả năng, sự cho phép, lời khuyên, nghĩa vụ hoặc khả năng xảy ra. Động từ theo sau luôn ở dạng nguyên mẫu.',
    'You should try this recipe at home.'
  ),
  point(
    'comparative',
    'Comparatives',
    'A2',
    'adjective-er than / more + adjective than',
    'Compares two people or things. Short adjectives take -er, longer ones take more.',
    'So sánh hơn giữa hai người hoặc hai vật. Tính từ ngắn thêm -er, tính từ dài dùng more.',
    'This phone is cheaper than the old one, and more reliable.'
  ),
  point(
    'superlative',
    'Superlatives',
    'A2',
    'the + adjective-est / the most + adjective',
    'Picks out one person or thing as the top of a group. Short adjectives take -est, longer ones take the most.',
    'So sánh nhất, chỉ ra người hoặc vật đứng đầu trong một nhóm. Tính từ ngắn thêm -est, tính từ dài dùng the most.',
    'It was the best day of my life.'
  ),
  point(
    'used_to',
    'Used to',
    'A2',
    'used to + base verb',
    'A habit or a state in the past that is no longer true.',
    'Diễn tả thói quen hoặc trạng thái trong quá khứ mà nay không còn nữa.',
    'I used to live in Hanoi.'
  ),
  point(
    'verb_to',
    'Verb + to + verb',
    'A2',
    'verb + to + base verb',
    'Some verbs, such as want, need, decide, hope, plan, try and learn, are followed by to and a base verb.',
    'Một số động từ như want, need, decide, hope, plan, try và learn đi kèm to và động từ nguyên mẫu.',
    'We decided to take the early bus.'
  ),
  point(
    'purpose',
    'Purpose with in order to',
    'A2',
    'in order to / so as to + base verb',
    'Explains why someone does something.',
    'Chỉ mục đích, giải thích lý do ai đó làm việc gì.',
    'She saves money in order to travel next year.'
  ),
  point(
    'too_enough',
    'Too and enough',
    'B1',
    'too + adjective + to / adjective + enough + to',
    'Too means more than is needed or possible; enough means as much as is needed. Both are often followed by to and a base verb.',
    'Too nghĩa là quá mức cần thiết hoặc quá mức có thể; enough nghĩa là đủ. Cả hai thường đi với to và động từ nguyên mẫu.',
    'The box is too heavy to lift, but he is strong enough to carry it.'
  ),
  point(
    'present_perfect_continuous',
    'Present perfect continuous',
    'B1',
    'have / has been + verb-ing',
    'An activity that started in the past and is still going on, or has just stopped, with the focus on how long it has lasted.',
    'Diễn tả hoạt động bắt đầu trong quá khứ và vẫn đang tiếp diễn hoặc vừa mới dừng, nhấn mạnh vào khoảng thời gian kéo dài.',
    'We have been waiting here for an hour.'
  ),
  point(
    'past_perfect',
    'Past perfect',
    'B1',
    'had + past participle',
    'Something that happened before another moment or event in the past. It makes the order of past events clear.',
    'Diễn tả việc đã xảy ra trước một thời điểm hoặc một sự việc khác trong quá khứ, giúp làm rõ thứ tự các sự việc.',
    'When we arrived, the film had already started.'
  ),
  point(
    'passive',
    'Passive voice',
    'B1',
    'be + past participle',
    'Puts the focus on the action, or on who or what receives it, rather than on who does it. The doer can be added with by.',
    'Câu bị động nhấn mạnh vào hành động hoặc đối tượng chịu tác động, không phải người thực hiện. Có thể thêm người thực hiện bằng by.',
    'This bridge was built in 1890.'
  ),
  point(
    'conditional_first',
    'First conditional',
    'B1',
    'if + present, will + base verb',
    'A real possibility in the future and its likely result.',
    'Câu điều kiện loại 1: một điều có thể xảy ra trong tương lai và kết quả nhiều khả năng sẽ đến.',
    'If it rains tomorrow, we will stay at home.'
  ),
  point(
    'conditional_second',
    'Second conditional',
    'B1',
    'if + past, would + base verb',
    'An imaginary or unlikely situation, now or in the future, and its result.',
    'Câu điều kiện loại 2: một tình huống giả định, không có thật hoặc khó xảy ra ở hiện tại hay tương lai, và kết quả của nó.',
    'If I had more time, I would learn to play the piano.'
  ),
  point(
    'relative_clause',
    'Relative clauses',
    'B1',
    'noun + who / which / whose / where + clause',
    'Adds information about the noun just before it: who for people, which for things, whose for possession and where for places.',
    'Mệnh đề quan hệ bổ sung thông tin cho danh từ đứng ngay trước: who cho người, which cho vật, whose cho sở hữu, where cho nơi chốn.',
    'The woman who lives next door is a doctor.'
  ),
  point(
    'verb_ing',
    'Verb + verb-ing',
    'B1',
    'verb + verb-ing',
    'Some verbs, such as enjoy, avoid, finish, keep, mind, suggest and consider, are followed by a verb ending in -ing, not by to.',
    'Một số động từ như enjoy, avoid, finish, keep, mind, suggest và consider đi kèm động từ thêm -ing, không dùng to.',
    'He keeps asking the same question.'
  ),
  point(
    'reported_speech',
    'Reported speech',
    'B1',
    'said that / told someone that / asked if',
    'Reports what someone said or asked without quoting the exact words. The verb often moves one step back in time.',
    'Câu tường thuật thuật lại lời nói hoặc câu hỏi của người khác mà không trích nguyên văn. Động từ thường lùi một thì.',
    'She said that she was tired.'
  ),
  point(
    'contrast',
    'Although and despite',
    'B1',
    'although / even though + clause, despite + noun or verb-ing',
    'Joins two ideas that contrast. Although and even though are followed by a clause; despite and in spite of by a noun or a verb ending in -ing.',
    'Nối hai ý trái ngược nhau. Sau although và even though là một mệnh đề; sau despite và in spite of là danh từ hoặc động từ thêm -ing.',
    'Although it was late, we kept working.'
  ),
  point(
    'conditional_third',
    'Third conditional',
    'B2',
    'if + had + past participle, would have + past participle',
    'An imaginary past: how things would have been different if something else had happened. Often used for regret.',
    'Câu điều kiện loại 3: giả định trái với quá khứ, nói về kết quả đã có thể khác đi. Thường dùng để bày tỏ sự hối tiếc.',
    'If we had left earlier, we would have caught the train.'
  ),
  point(
    'modal_perfect',
    'Modal + have + past participle',
    'B2',
    'should / could / might / must + have + past participle',
    'Talks about the past with a modal meaning: regret or criticism (should have), a chance that was missed (could have), or a guess about the past (might have, must have).',
    'Nói về quá khứ kèm sắc thái của động từ khuyết thiếu: hối tiếc hoặc trách móc (should have), khả năng đã không xảy ra (could have), hoặc phỏng đoán về quá khứ (might have, must have).',
    'You should have told me earlier.'
  ),
  point(
    'be_used_to',
    'Be used to and get used to',
    'B2',
    'be / get used to + noun or verb-ing',
    'Being or becoming familiar with something, so that it no longer feels strange. The word after to is a noun or a verb ending in -ing.',
    'Diễn tả việc đã quen hoặc dần quen với điều gì, nên không còn thấy lạ. Sau to là danh từ hoặc động từ thêm -ing.',
    'She is used to working late.'
  ),
  point(
    'wish',
    'Wishes',
    'B2',
    'wish + past / wish + had + past participle',
    'A wish about the present takes a past form; a regret about the past takes had and a past participle.',
    'Câu ước: ước về hiện tại dùng động từ ở quá khứ; tiếc nuối về quá khứ dùng had và quá khứ phân từ.',
    'I wish I knew the answer.'
  ),
  point(
    'so_such_that',
    'So and such ... that',
    'B2',
    'so + adjective + that / such + noun + that',
    'Shows a cause and its result: something was so strong, big or good that something else happened.',
    'Diễn tả nguyên nhân và kết quả: tính chất ở mức cao đến nỗi dẫn đến một kết quả.',
    'The film was so long that I fell asleep.'
  ),
  point(
    'causative',
    'Have something done',
    'B2',
    'have / get + something + past participle',
    'Someone else does a job or a service for you, such as a repair or a haircut.',
    'Thể sai khiến: nhờ hoặc thuê người khác làm việc gì cho mình, như sửa chữa hay cắt tóc.',
    'I had my car repaired last week.'
  ),
]);

export const GRAMMAR_IDS = Object.freeze(GRAMMAR_POINTS.map((p) => p.id));
const BY_ID = new Map(GRAMMAR_POINTS.map((p) => [p.id, p]));

export const pointOf = (id) => BY_ID.get(id) || null;

/** The explanation of a point in the learner's language: Vietnamese, or English for any other. */
export const explanationOf = (p, lang) => (lang === 'vi' ? p.vi : p.en);

/* ---------- words ---------- */

const set = (text) => new Set(text.trim().split(/\s+/));

// Irregular verbs as "base past participle": the forms that can follow have, had and be.
const IRREGULAR = `be was been|become became become|begin began begun|bend bent bent|bet bet bet|bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|break broke broken|bring brought brought|build built built|burn burnt burnt|buy bought bought|catch caught caught|choose chose chosen|come came come|cost cost cost|creep crept crept|cut cut cut|deal dealt dealt|dig dug dug|do did done|draw drew drawn|dream dreamt dreamt|drink drank drunk|drive drove driven|eat ate eaten|fall fell fallen|feed fed fed|feel felt felt|fight fought fought|find found found|flee fled fled|fly flew flown|forbid forbade forbidden|forget forgot forgotten|forgive forgave forgiven|freeze froze frozen|get got gotten|give gave given|go went gone|grind ground ground|grow grew grown|hang hung hung|have had had|hear heard heard|hide hid hidden|hit hit hit|hold held held|hurt hurt hurt|keep kept kept|know knew known|lay laid laid|lead led led|leave left left|lend lent lent|let let let|lie lay lain|light lit lit|lose lost lost|make made made|mean meant meant|meet met met|overcome overcame overcome|pay paid paid|put put put|quit quit quit|read read read|ride rode ridden|ring rang rung|rise rose risen|run ran run|say said said|see saw seen|seek sought sought|sell sold sold|send sent sent|set set set|shake shook shaken|shine shone shone|shoot shot shot|show showed shown|shut shut shut|sing sang sung|sink sank sunk|sit sat sat|sleep slept slept|speak spoke spoken|spend spent spent|spin spun spun|split split split|spread spread spread|stand stood stood|steal stole stolen|stick stuck stuck|sting stung stung|strike struck struck|swear swore sworn|sweep swept swept|swim swam swum|take took taken|teach taught taught|tear tore torn|tell told told|think thought thought|throw threw thrown|understand understood understood|undertake undertook undertaken|upset upset upset|wake woke woken|wear wore worn|weep wept wept|win won won|wind wound wound|withdraw withdrew withdrawn|write wrote written`
  .split('|')
  .map((line) => line.split(' '));
const IRREGULAR_PP = new Set(IRREGULAR.map(([, , pp]) => pp).concat(['got', 'born', 'borne', 'proven', 'learnt', 'spelt', 'spoilt']));
const IRREGULAR_PAST = new Set(IRREGULAR.map(([, past]) => past));
// Participles that look just like the base verb, so after "'d" they may as well be "would go".
const SAME_AS_BASE = new Set(IRREGULAR.filter(([base, , pp]) => base === pp).map(([base]) => base));

const ED_NOT_VERB = set('need feed seed speed bleed breed deed greed weed heed reed creed steed tweed indeed proceed succeed exceed red bed shed wed sled shred hundred sacred naked wicked rugged ragged kindred embed');
// Words in -ed and -ing that are usually adjectives after be ("is interested", "is interesting").
const ED_ADJECTIVES = set('interested bored tired excited worried surprised married scared pleased satisfied disappointed embarrassed confused amazed annoyed frightened terrified shocked relaxed delighted exhausted fascinated thrilled stressed depressed ashamed aged beloved skilled talented crowded complicated sophisticated experienced qualified related');
const ING_NOT_VERB = set('interesting boring amazing exciting surprising confusing annoying tiring charming disappointing embarrassing frightening terrifying shocking satisfying relaxing fascinating challenging promising outstanding convincing overwhelming encouraging inspiring rewarding demanding misleading refreshing thing something nothing anything everything morning evening ceiling during king ring sing bring spring string wing sibling darling pudding wedding');
const NOT_A_VERB = set('the a an my your his her its our their this that these those some any no every each all of and or but to for with by from at in on as than school work bed church class home hospital university college town');
const NOT_A_COMPARATIVE = set('other rather either neither whether together never ever over under after');
const NOT_A_SUPERLATIVE = set('rest test west interest request forest guest chest quest nest contest protest honest modest harvest suggest digest invest manifest arrest pest vest crest conquest inquest unrest breast priest');
const ASKS_A_QUESTION = set('know knew known wonder wondered ask asked asking tell told see saw decide decided sure idea out explain explained understand matter choose remember forget show learn care doubt check');

const isParticiple = (word) => IRREGULAR_PP.has(word) || (word.length >= 4 && word.endsWith('ed') && !ED_NOT_VERB.has(word));
const isPastForm = (word) => IRREGULAR_PAST.has(word) || (word.length >= 4 && word.endsWith('ed') && !ED_NOT_VERB.has(word));
const isVerbIng = (word) => word.length >= 5 && word.endsWith('ing') && !ING_NOT_VERB.has(word);
// Finite forms that cannot follow will or a modal verb ("free will is").
const FINITE = set('is are was were am does did has');
const isVerb = (word) => !!word && !NOT_A_VERB.has(word) && !FINITE.has(word);
const MODAL_WORDS = set("could should would might must may can't couldn't shouldn't wouldn't mightn't mustn't");

/* ---------- patterns ---------- */

// Words are matched whole; an apostrophe counts as part of a word, so "is" is not found in "isn't".
const w = (words) => `(?<![\\w'])(?:${words})(?![\\w'])`;
// A short form after a word: "I've", "she's", "they'll".
const short = (endings) => `(?<=[a-z])'(?:${endings})(?![\\w'])`;
// A few words that may come between a helper verb and the main verb: "has just left".
const ADV = `(?:${w('not|just|already|never|ever|always|recently|finally|also|really|only|still|often|usually|sometimes|actually|probably|definitely|certainly|completely|totally|nearly|almost|hardly|barely|even|simply|now|then|all|both|newly|widely|commonly|largely|generally|mostly|fully|easily|quickly|slowly|suddenly|soon|once')}\\s+){0,2}`;
const WORD = "([a-z]+)(?![\\w'])";

const BE_NOW = `(?:${w("am|is|are|isn't|aren't")}|${short('m|re|s')})`;
const BE_PAST = w("was|were|wasn't|weren't");
const BE_ANY = `(?:${w("am|is|are|was|were|be|been|being|isn't|aren't|wasn't|weren't")}|${short('m|re')})`;
const HAVE = `(?:${w("have|has|haven't|hasn't")}|${short('ve')})`;
const HAD = `(?:${w("had|hadn't")}|${short('d')})`;
const WILL = `(?:${w("will|won't")}|${short('ll')})`;
const MODAL = w("can|could|should|must|might|may|would|can't|cannot|couldn't|shouldn't|mustn't|wouldn't|ought to");
const MODAL_HAVE = `(?:${w("could|should|would|might|must|may|can't|couldn't|shouldn't|wouldn't|mightn't|mustn't")}\\s+${ADV}have|${w("could've|should've|would've|might've|must've")}|${short('d')}\\s+have)`;
const SUBJECT = '(?:i|you|we|they|he|she|it|there)';

const pattern = (source, ok = () => true, span = null) => ({ re: new RegExp(source, 'gid'), ok, span });
const low = (m, i) => (m[i] || '').toLowerCase();
const after = (text, end) => (/^\s+([a-z']+)/i.exec(text.slice(end))?.[1] || '').toLowerCase();
const before = (text, start) => (/([a-z']+)\W*$/i.exec(text.slice(0, start))?.[1] || '').toLowerCase();
const madeWith = (m, short) => m[0].toLowerCase().includes(short);

/** going, then to and a verb: "going to rain", not "going to school". */
const goingToVerb = (text, end) => /^\s+to\s+([a-z]+)/i.test(text.slice(end)) && isVerb(/^\s+to\s+([a-z]+)/i.exec(text.slice(end))[1].toLowerCase());

/* The ing word of a continuous tense, which is not "going" in "going to" plus a verb. */
const continuous = (m, text) => isVerbIng(low(m, 1)) && !(low(m, 1) === 'going' && goingToVerb(text, m.indices[0][1]));

/* One clause from an index: up to the next comma or full stop, and at most max words. */
function clauseFrom(text, start, max = 8) {
  const rest = text.slice(start);
  const stop = rest.search(/[,;:.!?)(]|\s[-\u2013\u2014]\s/);
  const piece = stop < 0 ? rest : rest.slice(0, stop);
  const words = [...piece.matchAll(/\S+/g)].slice(0, max);
  const last = words[words.length - 1];
  return last ? [start, start + last.index + last[0].length] : [start, start];
}

const DETECTORS = {
  present_perfect_continuous: [pattern(`${HAVE}\\s+${ADV}been\\s+${ADV}([a-z]+ing)(?![\\w'])`, (m) => isVerbIng(low(m, 1)))],
  present_perfect: [
    pattern(`${HAVE}\\s+${ADV}(?:been\\s+${ADV})?${WORD}`, (m, text) => {
      const verb = low(m, 1);
      if (!isParticiple(verb)) return false;
      if (verb === 'been' && isVerbIng(after(text, m.indices[0][1]))) return false; // the continuous form
      if (verb === 'got' && after(text, m.indices[0][1]) === 'to') return false; // "have got to", must
      return !MODAL_WORDS.has(before(text, m.indices[0][0])) && !/'d$/.test(before(text, m.indices[0][0])); // "should have told" is the modal form
    }),
    pattern(`${w("have|has|haven't|hasn't")}\\s+${SUBJECT}\\s+${ADV}${WORD}`, (m) => isParticiple(low(m, 1))),
  ],
  past_perfect: [
    pattern(`${HAD}\\s+${ADV}(?:been\\s+${ADV})?${WORD}`, (m) => {
      const verb = low(m, 1);
      if (/\bbeen\s/i.test(m[0]) && isVerbIng(verb)) return true; // the continuous form, "had been waiting"
      if (!isParticiple(verb)) return false;
      return !(madeWith(m, "'d") && SAME_AS_BASE.has(verb)); // "I'd come" is "I would come"
    }),
  ],
  present_continuous: [pattern(`${BE_NOW}\\s+${ADV}([a-z]+ing)(?![\\w'])`, continuous)],
  past_continuous: [pattern(`${BE_PAST}\\s+${ADV}([a-z]+ing)(?![\\w'])`, continuous)],
  going_to: [
    pattern(`(?:${BE_NOW}|${BE_PAST})\\s+${ADV}going\\s+to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
    pattern(`(?:${BE_NOW}|${BE_PAST})\\s+${ADV}gonna\\s+${WORD}`, (m) => isVerb(low(m, 1))),
  ],
  future_will: [pattern(`${WILL}\\s+${ADV}${WORD}`, (m, text) => isVerb(low(m, 1)) && !NOT_A_VERB.has(before(text, m.indices[0][0])))],
  modal_perfect: [pattern(`${MODAL_HAVE}\\s+${ADV}(?:been\\s+)?${WORD}`, (m) => isParticiple(low(m, 1)))],
  modal_verbs: [
    pattern(`${MODAL}\\s+${ADV}${WORD}`, (m, text) => {
      const verb = low(m, 1);
      if (!isVerb(verb) || NOT_A_VERB.has(before(text, m.indices[0][0]))) return false; // "a can of beans"
      if (verb === 'have' && isParticiple(after(text, m.indices[0][1]))) return false; // the perfect form
      // "May" in the middle of a sentence is the month.
      return !(m[0].startsWith('May') && m.indices[0][0] > 0 && !/[.!?]\s*$/.test(text.slice(0, m.indices[0][0])));
    }),
  ],
  passive: [
    pattern(`${BE_ANY}\\s+${ADV}${WORD}`, (m, text) => {
      const verb = low(m, 1);
      if (verb === 'been' || !isParticiple(verb) || ED_ADJECTIVES.has(verb)) return false;
      // "is used to working" is being used to something, not the passive.
      if (verb === 'used' && /^\s+to\s+(?:[a-z]+ing|the|a|an|it|this|that|my|your|his|her|our|their)\b/i.test(text.slice(m.indices[0][1]))) return false;
      return true;
    }),
  ],
  there_is: [
    pattern(`${w('there')}\\s+(?:${w("is|are|was|were|isn't|aren't|wasn't|weren't")}|will\\s+be|has\\s+been|have\\s+been|used\\s+to\\s+be|might\\s+be|must\\s+be|seems?\\s+to\\s+be)(?![\\w'])`),
    pattern(`${w("there's|there're")}`),
    pattern(`${w('is|are|was|were')}\\s+there(?![\\w'])`),
  ],
  relative_clause: [
    pattern(
      `(?<=[a-z],?\\s)(?:${w('who|which|whose|whom|where')})\\s+[a-z']+`,
      (m, text) => !ASKS_A_QUESTION.has(before(text, m.indices[0][0])) && !/[?]/.test(text.slice(m.indices[0][1])),
      (m, text) => clauseFrom(text, m.indices[0][0], 4)
    ),
  ],
  comparative: [
    pattern(`${w('more|less|fewer')}\\s+(?:[a-z]+\\s+)?than(?![\\w'])`),
    pattern(`${w('better|worse')}\\s+than(?![\\w'])`),
    pattern(`(?<![\\w'])([a-z]{3,}er)\\s+than(?![\\w'])`, (m) => !NOT_A_COMPARATIVE.has(low(m, 1))),
  ],
  superlative: [
    pattern(`${w('the')}\\s+(?:most|least)\\s+[a-z]+`),
    pattern(`${w('the|my|your|his|her|our|their|its')}\\s+(best|worst|[a-z]{3,}est)(?![\\w'])`, (m) => !NOT_A_SUPERLATIVE.has(low(m, 1))),
  ],
  be_used_to: [
    pattern(`(?:${BE_ANY}|${w('get|gets|got|getting|become|became')})\\s+${ADV}used\\s+to\\s+(${w('the|a|an|my|your|his|her|our|their|this|that|these|those')}\\s+)?${WORD}`, (m) => {
      const next = low(m, 2);
      return !!m[1] || next.endsWith('ing') || ['it', 'me', 'him', 'them', 'us', 'you', 'people', 'life', 'work'].includes(next);
    }),
  ],
  used_to: [
    pattern(`${w('used')}\\s+to\\s+${WORD}`, (m, text) => {
      const next = low(m, 1);
      const prev = before(text, m.indices[0][0]);
      if (next.endsWith('ing') || !isVerb(next) || ['it', 'me', 'him', 'them', 'us'].includes(next)) return false;
      return !['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'get', 'gets', 'got', 'getting', 'become', 'became'].includes(prev) && !/'(?:m|re|s)$/.test(prev);
    }),
    pattern(`${w("didn't|did")}\\s+(?:[a-z]+\\s+)?use\\s+to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
  ],
  verb_ing: [
    pattern(
      `${w('enjoy|enjoys|enjoyed|enjoying|avoid|avoids|avoided|avoiding|finish|finishes|finished|keep|keeps|kept|keeping|mind|minds|minded|suggest|suggests|suggested|consider|considers|considered|considering|imagine|imagines|imagined|risk|risks|risked|practise|practises|practised|practice|practices|practiced|miss|misses|missed|deny|denies|denied|admit|admits|admitted|stop|stops|stopped|quit|quits|recommend|recommends|recommended|postpone|postponed|delay|delayed|appreciate|appreciated|involve|involves|involved|mention|mentioned|resist|resisted|go on|goes on|went on|carry on|carried on|give up|gave up|can\'t help|couldn\'t help|look forward to|looking forward to|looked forward to')}\\s+${ADV}([a-z]+ing)(?![\\w'])`,
      (m) => isVerbIng(low(m, 1))
    ),
  ],
  verb_to: [
    pattern(
      `${w('want|wants|wanted|wanting|need|needs|needed|decide|decides|decided|plan|plans|planned|planning|hope|hopes|hoped|hoping|try|tries|tried|trying|learn|learns|learned|learnt|agree|agrees|agreed|refuse|refuses|refused|manage|manages|managed|promise|promises|promised|expect|expects|expected|seem|seems|seemed|afford|choose|chose|chosen|offer|offers|offered|fail|fails|failed|tend|tends|tended|wish|wishes|wished|intend|intends|intended|deserve|deserves|deserved|pretend|pretended|attempt|attempted|arrange|arranged|forget|forgot|remember|remembered|would like|would love|prefer|prefers|preferred|start|started|begin|began|continue|continued')}\\s+(?:not\\s+)?to\\s+${WORD}`,
      (m) => isVerb(low(m, 1)) && !['me', 'him', 'them', 'us', 'it'].includes(low(m, 1))
    ),
    pattern(`${short('d')}\\s+(?:like|love|prefer)\\s+to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
  ],
  purpose: [pattern(`${w('in order|so as')}\\s+(?:not\\s+)?to\\s+${WORD}`, (m) => isVerb(low(m, 1)))],
  too_enough: [
    pattern(`${w('too')}\\s+[a-z]+\\s+(?:for\\s+[a-z]+\\s+)?to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
    pattern(`(?<![\\w'])[a-z]+\\s+enough\\s+(?:for\\s+[a-z]+\\s+)?to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
    pattern(`${w('enough')}\\s+[a-z]+\\s+to\\s+${WORD}`, (m) => isVerb(low(m, 1))),
  ],
  reported_speech: [
    pattern(`${w('said|says|explained|mentioned|claimed|replied|admitted|announced|reported|warned|insisted|told\\s+(?:me|him|her|us|them|you|everyone|[a-z]+)')}\\s+that(?![\\w'])`),
    pattern(`${w('asked|wondered|wanted to know')}\\s+(?:(?:me|him|her|us|them|you)\\s+)?(?:if|whether)(?![\\w'])`),
  ],
  contrast: [pattern(`${w('although|even though|though|despite|in spite of|whereas')}\\s+[a-z']+`, () => true, (m, text) => clauseFrom(text, m.indices[0][0], 5))],
  wish: [
    pattern(`${w('wish|wishes|wished')}\\s+(?:[a-z]+\\s+)?(?:${w("had|were|was|could|would|knew|did|didn't|hadn't|weren't|wasn't|couldn't")})`),
    pattern(`${w('wish|wishes|wished')}\\s+[a-z]+\\s+([a-z]+ed)(?![\\w'])`, (m) => isPastForm(low(m, 1))),
    pattern(`${w('if only')}\\s+[a-z']+\\s+[a-z']+`),
  ],
  so_such_that: [
    pattern(`${w('so')}\\s+(?:many\\s+|much\\s+|few\\s+|little\\s+)?[a-z]+\\s+that(?![\\w'])`),
    pattern(`${w('such')}\\s+(?:a\\s+|an\\s+)?(?:[a-z]+\\s+){1,2}that(?![\\w'])`),
  ],
  causative: [
    pattern(`${w('have|has|had|having|get|gets|got|getting')}\\s+(?:my|your|his|her|its|our|their|the|a|an|this|that)\\s+(?:[a-z]+\\s+)?${WORD}`, (m) => {
      const verb = low(m, 1);
      return isParticiple(verb) && !ED_ADJECTIVES.has(verb) && !SAME_AS_BASE.has(verb);
    }),
  ],
};

/* ---------- conditionals ---------- */

/** The if clause and the rest of the sentence, for the conditionals. */
function ifClause(text) {
  for (const m of text.matchAll(/(?<![\w'])(if|unless)(?![\w'])/gid)) {
    const start = m.indices[0][0];
    const prev = before(text, start);
    if (prev === 'as' || prev === 'even' || ASKS_A_QUESTION.has(prev) || prev === 'whether') continue;
    const [, end] = clauseFrom(text, start, MAX_ORDER_WORDS);
    return { start, end, clause: text.slice(start, end).toLowerCase(), rest: (text.slice(0, start) + ' ' + text.slice(end)).toLowerCase() };
  }
  return null;
}

const WOULD_HAVE = new RegExp(MODAL_HAVE, 'i');
const WOULD = /(?<![\w'])(?:would|could|might|wouldn't|couldn't)\s+(?:not\s+)?(?!have\b)[a-z]+|(?<=[a-z])'d\s+(?!have\b|been\b|better\b)[a-z]+/i;
const FUTURE = /(?<![\w'])(?:will|won't|can|may|might|should|must)(?![\w'])|(?<=[a-z])'ll(?![\w'])|going to/i;

function conditional(text) {
  const found = ifClause(text);
  if (!found) return null;
  const { clause, rest } = found;
  const words = clause.split(/[^a-z']+/).filter(Boolean);
  const span = { start: found.start, end: found.end };
  if (words.some((word, i) => words[i - 1] === 'had' && isParticiple(word)) && WOULD_HAVE.test(rest)) return { id: 'conditional_third', ...span };
  if (/(?<![\w'])would(?![\w'])/.test(clause)) return null;
  const pastInClause = words.slice(1).some((word) => ['were', 'was', 'did', "didn't", 'could', "weren't", "wasn't"].includes(word) || (isPastForm(word) && word !== 'had') || word === 'had');
  if (pastInClause && WOULD.test(rest)) return { id: 'conditional_second', ...span };
  if (!pastInClause && FUTURE.test(rest)) return { id: 'conditional_first', ...span };
  return null;
}

/* ---------- finding them ---------- */

/** A span widened to whole words, so "'ve been" becomes "I've been". */
function wholeWords(text, start, end) {
  while (start > 0 && /[A-Za-z']/.test(text[start - 1])) start -= 1;
  while (end < text.length && /[A-Za-z]/.test(text[end])) end += 1;
  while (end > start && /[\s'",;:]/.test(text[end - 1])) end -= 1;
  return [start, end];
}

/**
 * The grammar points in an English sentence, each once, in the order they appear:
 * [{ id, start, end, text }], where text is the part of the sentence that shows the point.
 */
export function findGrammar(sentence) {
  const original = String(sentence ?? '');
  if (!original.trim()) return [];
  // Curly apostrophes are made straight; the length stays the same, so the spans fit the original.
  const text = original.replace(/[‘’ʼ]/g, "'");
  const found = [];
  for (const [id, patterns] of Object.entries(DETECTORS)) {
    for (const { re, ok, span } of patterns) {
      const match = [...text.matchAll(re)].find((m) => ok(m, text));
      if (!match) continue;
      const [start, end] = wholeWords(text, ...(span ? span(match, text) : match.indices[0]));
      found.push({ id, start, end });
      break;
    }
  }
  const cond = conditional(text);
  if (cond) found.push({ id: cond.id, ...Object.fromEntries(['start', 'end'].map((k, i) => [k, wholeWords(text, cond.start, cond.end)[i]])) });
  return found
    .filter((f) => f.end > f.start)
    .sort((a, b) => a.start - b.start || GRAMMAR_IDS.indexOf(a.id) - GRAMMAR_IDS.indexOf(b.id))
    .map((f) => ({ ...f, text: original.slice(f.start, f.end) }));
}

/** Where the words of quote are in the sentence (any case), or null: for a point the AI found. */
export function spanOf(sentence, quote) {
  const text = String(sentence ?? '');
  const wanted = String(quote ?? '').trim();
  if (!wanted) return null;
  const at = text.toLowerCase().replace(/[‘’ʼ]/g, "'").indexOf(wanted.toLowerCase().replace(/[‘’ʼ]/g, "'"));
  return at < 0 ? null : { start: at, end: at + wanted.length, text: text.slice(at, at + wanted.length) };
}

/** The sentence cut into plain text and marked parts: [{ text, id? }], for showing what was found. */
export function markedGrammar(sentence, matches) {
  const text = String(sentence ?? '');
  const parts = [];
  let at = 0;
  for (const m of [...matches].sort((a, b) => a.start - b.start)) {
    if (m.start < at) continue; // overlapping parts are shown once
    if (m.start > at) parts.push({ text: text.slice(at, m.start) });
    parts.push({ text: text.slice(m.start, m.end), id: m.id });
    at = m.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

/* ---------- practice ---------- */

export const MIN_ORDER_WORDS = 2;
export const MAX_ORDER_WORDS = 9;

/** A small seeded random number generator, so a round can be built again the same way in tests. */
function random(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/**
 * An exercise to put the words of the marked part back in order: { before, after, answer, words },
 * where words are the pieces in a mixed order. null when the part is too short or too long.
 */
export function orderExercise(sentence, match, seed = 1) {
  const text = String(sentence ?? '');
  const answer = text.slice(match.start, match.end);
  const words = answer.split(/\s+/).filter(Boolean);
  if (words.length < MIN_ORDER_WORDS || words.length > MAX_ORDER_WORDS || new Set(words.map((x) => x.toLowerCase())).size < 2) return null;
  const next = random(seed);
  let mixed = words;
  for (let tries = 0; tries < 8 && mixed.join(' ') === words.join(' '); tries += 1) {
    mixed = words.slice();
    for (let i = mixed.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
    }
  }
  if (mixed.join(' ') === words.join(' ')) mixed = [...words.slice(1), words[0]];
  return { before: text.slice(0, match.start), after: text.slice(match.end), answer, words: mixed };
}

const tidy = (text) => String(text ?? '').toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[.,!?;:"]/g, '').replace(/\s+/g, ' ').trim();

/** Whether the words were put back in the right order (case and punctuation do not count). */
export const isRightOrder = (typed, answer) => tidy(typed) === tidy(answer);

/**
 * Sentences grouped by grammar point, for the Grammar page. sentences: [{ text, key, ... }];
 * notes: points the AI found, as { [text]: [{ topic, quote }] }. Returns
 * { [id]: [{ ...sentence, match: { start, end, text }, byAi }] }, with each sentence once per point.
 */
export function groupByPoint(sentences, notes = {}) {
  const groups = {};
  for (const sentence of sentences) {
    const found = new Map(findGrammar(sentence.text).map((m) => [m.id, { match: m, byAi: false }]));
    for (const { topic, quote } of notes[sentence.text] || []) {
      if (!BY_ID.has(topic) || found.has(topic)) continue;
      const span = spanOf(sentence.text, quote);
      if (span) found.set(topic, { match: { id: topic, ...span }, byAi: true });
    }
    for (const [id, { match, byAi }] of found) (groups[id] ||= []).push({ ...sentence, match, byAi });
  }
  return groups;
}

/* ---------- explanations kept on this computer ---------- */

export const NOTES_KEY = 'grammarNotes'; // chrome.storage.local: { [noteKey]: note }, see src/lib/ai-grammar.js
export const MAX_NOTES = 300;

/** A small, stable hash of a sentence (FNV-1a). */
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Where the explanation of a sentence in one language is kept. */
export const noteKey = (sentence, lang) => `${lang || 'en'}:${hash(String(sentence ?? '').replace(/\s+/g, ' ').trim()).toString(36)}`;

/** The notes with one more, the oldest left out beyond the limit. */
export function addNote(notes, key, note, limit = MAX_NOTES) {
  const next = { ...(notes || {}), [key]: note };
  const keys = Object.keys(next);
  if (keys.length <= limit) return next;
  for (const old of keys.sort((a, b) => (next[a].at || 0) - (next[b].at || 0)).slice(0, keys.length - limit)) delete next[old];
  return next;
}

/** The points the AI found, by sentence, for groupByPoint: { [sentence]: [{ topic, quote }] }. */
export function pointsBySentence(notes) {
  const out = {};
  for (const note of Object.values(notes || {})) if (note?.sentence && Array.isArray(note.points)) (out[note.sentence] ||= []).push(...note.points.map(({ topic, quote }) => ({ topic, quote })));
  return out;
}

/* ---------- practice results, quick questions and suggestions ---------- */

export const PRACTICE_KEY = 'grammarPractice'; // chrome.storage.local: { [point id]: { tried, right, last } }

/** The practice results with one more answer for a point. */
export function recordGrammar(stats, id, right, today) {
  const before = stats?.[id] || { tried: 0, right: 0 };
  return { ...(stats || {}), [id]: { tried: before.tried + 1, right: before.right + (right ? 1 : 0), last: today } };
}

// Points that are easy to mix up, so a wrong choice in a question teaches something.
const FAMILIES = [
  ['present_continuous', 'past_continuous', 'present_perfect', 'present_perfect_continuous', 'past_perfect', 'future_will', 'going_to', 'passive'],
  ['conditional_first', 'conditional_second', 'conditional_third', 'wish'],
  ['verb_to', 'verb_ing', 'used_to', 'be_used_to', 'purpose', 'modal_verbs', 'modal_perfect'],
  ['comparative', 'superlative', 'too_enough', 'so_such_that'],
  ['relative_clause', 'reported_speech', 'contrast', 'there_is', 'causative'],
];

/** Whether a review card asks a quick grammar question today: about one card in three, the same all day. */
export const asksGrammarQuestion = (key, today) => hash(`${key}|${today}`) % 3 === 0;

/**
 * A quick question about one point in a sentence: "Which grammar point is marked?" Returns
 * { match, answer, options: [three ids, mixed] }, or null when the sentence has no point. The wrong
 * options are points the sentence does not use, from the same family where possible.
 */
export function grammarQuestion(sentence, seed = 1) {
  const found = findGrammar(sentence);
  if (!found.length) return null;
  const next = random(seed);
  const match = found[Math.floor(next() * found.length)];
  const used = new Set(found.map((m) => m.id));
  const family = FAMILIES.find((f) => f.includes(match.id)) || [];
  const pick = (list) => list.filter((id) => !used.has(id)).sort(() => next() - 0.5);
  const others = [...new Set([...pick(family), ...pick(GRAMMAR_IDS)])].slice(0, 2);
  const options = [match.id, ...others].sort(() => next() - 0.5);
  return { match, answer: match.id, options };
}

/**
 * Up to three points to practise next, each with its reason: [{ id, reason }].
 * groups: from groupByPoint. stats: the grammar practice results. sentenceStats: the results of
 * Sentence practice by word ({ [key]: { lastRating } }).
 */
export function suggestPoints(groups, stats = {}, sentenceStats = {}, limit = 3) {
  const scored = [];
  for (const [id, sentences] of Object.entries(groups || {})) {
    if (!BY_ID.has(id)) continue;
    const missed = sentences.filter((s) => ['missed', 'partly'].includes(sentenceStats[s.key]?.lastRating)).length;
    const s = stats[id];
    const weak = s?.tried >= 2 && s.right / s.tried < 0.7;
    const score = missed * 2 + (weak ? 3 : 0);
    if (!score) continue;
    const reason = weak
      ? `${s.right} of ${s.tried} right so far`
      : `In ${missed} ${missed === 1 ? 'sentence' : 'sentences'} you missed or got partly in Sentence practice`;
    scored.push({ id, reason, score, count: sentences.length });
  }
  scored.sort((a, b) => b.score - a.score || b.count - a.count);
  // Then points in the learner's sentences that were never practised, the most used first.
  const fresh = Object.entries(groups || {})
    .filter(([id]) => BY_ID.has(id) && !stats[id]?.tried && !scored.some((p) => p.id === id))
    .sort((a, b) => b[1].length - a[1].length)
    .map(([id, list]) => ({ id, reason: `In ${list.length} of your sentences, not practised yet` }));
  return [...scored, ...fresh].slice(0, limit).map(({ id, reason }) => ({ id, reason }));
}
