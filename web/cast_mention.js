// @-mentions of library characters in the prompt box.
// While editing, the text keeps the character's name ("@Su Wan"); the character's pictures are ordinary reference rows
// of the media list that carry `cast: {id, name, description}`. When a request is made the names become <Subject N>
// and the subject definitions go in front, the same wording the Agent's drama planner writes (agent/drama.py).
export const MAX_PEOPLE = 3;
export const MAX_PICTURES_EACH = 2;
export const MAX_REFERENCES = 32;
// Which of a card's pictures stands for the person after the sheet; the others follow in the card's own order.
export const PICTURE_ORDER = ['face', 'front', 'three_quarter'];

// subjects: [{name, description, pictures: [first, last] | null, audio: number | null}]. This is the one JS place for
// the wording; its Python twin is subject_definitions() and tests/fixtures/subject_definitions.json holds the cases
// both sides must reproduce character for character.
export function subjectDefinitions(subjects) {
    const parts = subjects.map((subject, index) => {
        let text = `<Subject ${index + 1}> is ${subject.name}`;
        const description = String(subject.description || '').trim().replace(/\.+$/, '');
        text += description ? `: ${description}.` : '.';
        const tags = [];
        if (subject.pictures) {
            // One [first, last] pair, or several when the person's pictures are not side by side.
            const ranges = typeof subject.pictures[0] === 'number' ? [subject.pictures] : subject.pictures;
            const pictures = ranges.map(([a, b]) => a === b ? `<Picture ${a}>` : `<Picture ${a}> to <Picture ${b}>`).join(', ');
            const single = ranges.length === 1 && ranges[0][0] === ranges[0][1];
            tags.push(`${pictures} show${single ? 's' : ''} its appearance`);
        }
        if (subject.audio) tags.push(`<Audio ${subject.audio}> is its voice`);
        if (tags.length) text += ' ' + tags.join('; ') + '.';
        return text;
    });
    return 'subject_definitions: ' + parts.join(' ');
}

const IMAGE = /\.(png|jpe?g|webp|bmp|tiff?)$/i;
const AUDIO = /\.(wav|mp3|flac|ogg|m4a|aac|opus)$/i;
const enabled = row => row && row.enabled !== false;
// The number H3 gives each reference picture: images in list order (connected inputs come after the list).
// A part that continues a video keeps CONTINUE_PICTURES of them (continuation.PICTURES_MAX): the first ones, or, with two or
// more characters, the last picture of each (the face) and then the pictures of no character (continuation.pick_pictures).
export const CONTINUE_PICTURES = 3;
export function pickReferenceRows(rows, continued = false) {
    const list = Array.isArray(rows) ? rows : [];
    const picked = [];
    list.forEach((row, index) => {
        if (enabled(row) && row.role === 'reference' && IMAGE.test(row.file || '')) picked.push(index);
    });
    let kept = picked;
    if (continued) {
        const last = new Map();
        picked.forEach(index => { if (list[index].cast?.id) last.set(list[index].cast.id, index); });
        kept = last.size < 2 ? picked : [...last.values()].sort((a, b) => a - b).concat(picked.filter(index => !list[index].cast?.id));
        kept = kept.slice(0, CONTINUE_PICTURES);
    }
    return kept.map(index => list[index]);
}
function pictureNumbers(rows, continued = false) {
    const list = Array.isArray(rows) ? rows : [];
    const keptRows = new Set(pickReferenceRows(list, continued));
    const kept = [];
    list.forEach((row, index) => { if (keptRows.has(row)) kept.push(index); });
    return new Map(kept.map((index, at) => [index, at + 1]));
}
// The number H3 gives each reference audio clip: audio rows in list order (connected inputs come after the list).
// A part that continues a video drops manual audio references (comfy_media.continued), so none are numbered then.
function audioNumbers(rows, continued = false) {
    if (continued) return new Map();
    const list = Array.isArray(rows) ? rows : [];
    const kept = [];
    list.forEach((row, index) => {
        if (enabled(row) && row.role === 'reference' && AUDIO.test(row.file || '')) kept.push(index);
    });
    return new Map(kept.map((index, at) => [index, at + 1]));
}

// The characters present in the media list, in list order, with the rows that carry each one's pictures and voice.
export function castInRows(rows) {
    const people = new Map();
    (Array.isArray(rows) ? rows : []).forEach((row, index) => {
        if (!enabled(row) || !row.cast?.id || row.role !== 'reference') return;
        const file = row.file || '';
        const isImage = IMAGE.test(file);
        const isAudio = !isImage && AUDIO.test(file);
        if (!isImage && !isAudio) return;
        const name = row.cast.name || '';
        // `handle` is what the text says after the @: the name, or "name (2)" when another present character has the same name.
        const person = people.get(row.cast.id) || {id: row.cast.id, name, handle: row.cast.handle || name, description: row.cast.description || '', explicit: false, rows: [], audioRows: []};
        if (row.cast.explicit) person.explicit = true;
        if (isImage) person.rows.push(index);
        else person.audioRows.push(index);
        people.set(row.cast.id, person);
    });
    return [...people.values()];
}

// Ids of the characters present in the media list and written in the text, in list order.
export function mentionedIds(text, rows) {
    const people = castInRows(rows), handles = new Set(mentionRanges(String(text ?? ''), people).map(range => range.name));
    return people.filter(person => handles.has(person.handle)).map(person => person.id);
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Where `@name` of a present character stands in the text; longer names win, an @ right after a Latin word or an address is
// not a mention (the same rule as the @ list's), but one right after another name or a Chinese character is.
export function mentionRanges(text, people) {
    const names = [...new Set(people.map(person => person.handle ?? person.name).filter(Boolean))].sort((a, b) => b.length - a.length);
    if (!names.length || !text.includes('@')) return [];
    // A name written in Latin letters does not end in the middle of a longer word ("@Su Wanda" is not "@Su Wan").
    const whole = name => escape(name) + (/[A-Za-z0-9_]$/.test(name) ? '(?![A-Za-z0-9_])' : '');
    const pattern = new RegExp('@(' + names.map(whole).join('|') + ')', 'gu');
    const ranges = [];
    for (const match of text.matchAll(pattern)) {
        // An @ straight after the end of another mention ("@Ann@Bob") starts a mention too.
        const joined = ranges.length > 0 && ranges[ranges.length - 1].end === match.index;
        if (!joined && match.index > 0 && /[\w.%+\-]/.test(text[match.index - 1])) continue;
        ranges.push({start: match.index, end: match.index + 1 + match[1].length, name: match[1]});
    }
    return ranges;
}

// The prompt a request carries. Characters mentioned in the text are numbered in order of first mention; one whose
// pictures are gone is written as a plain name. `active: false` (first/last frames) leaves every name plain too, since
// pictures of people cannot go with those. `continued` (the part continues a video) lets the characters stay: the part
// keeps three reference pictures (see pictureNumbers) and its frames come after them, so a character whose pictures are
// not among those three is written as a plain name.
export function expandCast(text, rows, {active = true, continued = false} = {}) {
    text = String(text ?? '');
    const list = Array.isArray(rows) ? rows : [];
    const people = castInRows(list);
    const ranges = mentionRanges(text, people);
    const hasExplicit = people.some(person => person.explicit);
    if (!ranges.length && !hasExplicit) return {text, subjects: []};
    if (!continued && list.some(row => enabled(row) && (row.role === 'first' || row.role === 'last'))) active = false;
    const hasSubjectDefs = /^[ \t]*subject_definitions[ \t]*:/im.test(text);
    const numbers = pictureNumbers(list, continued);
    const audios = audioNumbers(list, continued);
    const hasMedia = person => person.rows.some(index => numbers.has(index)) || person.audioRows.some(index => audios.has(index));
    const order = [];
    if (hasSubjectDefs && active) {
        const defMatch = text.match(/^[ \t]*subject_definitions[ \t]*:[ \t]*(.+?)(?:\n[ \t]*\n|\s*$)/ims);
        const defText = defMatch ? defMatch[1] : '';
        for (const m of defText.matchAll(/<Subject (\d+)>\s+is\s+([^:.,]+)/gi)) {
            const idx = Number(m[1]) - 1, foundName = m[2].trim();
            const matched = people.find(p => p.name === foundName || p.handle === foundName);
            if (idx >= 0 && idx < MAX_PEOPLE && matched && !order.includes(matched)) order[idx] = matched;
        }
    }
    let result = '', at = 0;
    for (const range of ranges) {
        result += text.slice(at, range.start); at = range.end;
        const person = people.find(p => (p.handle ?? p.name) === range.name);
        if (!active || !person || !hasMedia(person)) { result += person ? person.name : range.name; continue; }
        let number = order.indexOf(person) + 1;
        if (!number) {
            let slot = 0;
            while (slot < MAX_PEOPLE && order[slot]) slot++;
            if (slot >= MAX_PEOPLE) { result += person.name; continue; }
            order[slot] = person; number = slot + 1;
        }
        result += `<Subject ${number}>`;
    }
    result += text.slice(at);
    if (active) {
        for (const person of people) {
            if (!person.explicit || order.includes(person)) continue;
            let slot = 0;
            while (slot < MAX_PEOPLE && order[slot]) slot++;
            if (slot >= MAX_PEOPLE) break;
            if (!hasMedia(person)) continue;
            order[slot] = person;
        }
    }
    const ordered = order.filter(Boolean);
    if (!ordered.length) return {text: result, subjects: []};
    const subjects = ordered.map(person => {
        // Consecutive picture numbers make one range; a person whose pictures are apart gets several.
        const ranges = [];
        for (const number of person.rows.map(index => numbers.get(index)).filter(Boolean).sort((a, b) => a - b)) {
            const last = ranges[ranges.length - 1];
            if (last && number === last[1] + 1) last[1] = number; else ranges.push([number, number]);
        }
        const voiceNumbers = person.audioRows.map(index => audios.get(index)).filter(Boolean).sort((a, b) => a - b);
        return {
            name: person.name,
            description: person.description,
            pictures: ranges.length ? ranges : null,
            audio: voiceNumbers.length ? voiceNumbers[0] : null,
        };
    });
    if (hasSubjectDefs) {
        let patched = result;
        const missingAudio = subjects
            .map((subject, idx) => ({tag: `<Subject ${idx + 1}>`, audio: subject.audio}))
            .filter(item => item.audio && !new RegExp(`<Audio\\s+${item.audio}>`, 'i').test(patched));
        if (missingAudio.length) {
            patched = patched.replace(/^([ \t]*subject_definitions[ \t]*:[ \t]*)(.+?)(\n[ \t]*\n|\s*$)/ims, (all, lead, body, tail) => {
                let nextBody = body;
                for (const {tag, audio} of missingAudio) {
                    const subjRe = new RegExp(`(${escape(tag)}[\\s\\S]*?)(?=<Subject\\s+\\d+>|$)`, 'i');
                    if (subjRe.test(nextBody)) {
                        nextBody = nextBody.replace(subjRe, seg => {
                            const trimmed = seg.trimEnd();
                            const sep = seg.slice(trimmed.length);
                            const withVoice = /\.$/.test(trimmed)
                                ? `${trimmed.slice(0, -1)}; <Audio ${audio}> is its voice.`
                                : `${trimmed} <Audio ${audio}> is its voice.`;
                            return withVoice + sep;
                        });
                    }
                }
                return lead + nextBody + tail;
            });
        }
        return {text: patched, subjects};
    }
    return {text: subjectDefinitions(subjects) + '\n\n' + result, subjects};
}

// The pictures of a card to put in the media list, as the Agent carries them (agent/drama.py person_pictures): the sheet of
// every view (the card's own, else the one the library made), then the face close-up, else the front view. A card with no
// sheet (one picture, or none could be made) carries its face alone.
export function cardPictures(card) {
    const rank = new Map(PICTURE_ORDER.map((label, index) => [label, index]));
    const usable = (card?.images || []).map((image, index) => ({image, index}))
        .filter(({image}) => image?.media?.file && IMAGE.test(image.media.file));
    const views = usable.filter(({image}) => image.label !== 'sheet')
        .sort((a, b) => (rank.get(a.image.label) ?? PICTURE_ORDER.length) - (rank.get(b.image.label) ?? PICTURE_ORDER.length) || a.index - b.index)
        .map(({image}) => image.media.file);
    const sheet = usable.find(({image}) => image.label === 'sheet')?.image.media.file
        || (IMAGE.test(card?.sheet?.file || '') ? card.sheet.file : null);
    if (!sheet) return views.slice(0, 1);
    return [sheet, ...views.slice(0, 1).filter(file => file !== sheet)];
}

// The trimmed WAV voice reference clip of a card, if one was saved.
export function cardVoice(card) {
    const file = card?.voice?.clip?.file;
    return file && AUDIO.test(file) ? file : null;
}

// Total reference rows a full card or list summary row adds (pictures + optional voice).
export function cardReferenceCount(card) {
    if (!card || typeof card !== 'object') return 0;
    if (typeof card.images === 'number') {
        return Math.min(MAX_PICTURES_EACH, Math.max(0, card.images)) + (card.voice ? 1 : 0);
    }
    return cardPictures(card).length + (cardVoice(card) ? 1 : 0);
}

// Whether a character can be mentioned now; `reason` is the one thing in the way.
// `count` is how many references the card would add when only its list row is known.
export function mentionState(rows, card, count = cardReferenceCount(card), {continued = false} = {}) {
    const list = Array.isArray(rows) ? rows : [];
    const people = castInRows(list);
    if (people.some(person => person.id === card.id)) return {ok: true, present: true};
    if (!continued && list.some(row => enabled(row) && (row.role === 'first' || row.role === 'last'))) return {ok: false, reason: 'frames'};
    if (people.length >= MAX_PEOPLE) return {ok: false, reason: 'people'};
    if (continued && pictureNumbers(list).size >= CONTINUE_PICTURES) return {ok: false, reason: 'continued'};
    if (list.filter(enabled).length + count > MAX_REFERENCES) return {ok: false, reason: 'full'};
    return {ok: true, present: false};
}

// What the text says after the @ for this card: its name, unless another character in the list already goes by that
// name (the library allows two cards with one name); then "name (2)", "name (3)" … so each @ points at one card.
// `pending` maps ids of characters chosen a moment ago, whose rows have not landed yet, to the handle already typed.
export function mentionHandle(rows, card, pending = new Map()) {
    const people = castInRows(rows), present = people.find(person => person.id === card.id);
    if (present) return present.handle;
    if (pending.has(card.id)) return pending.get(card.id);
    const taken = new Set([...people.map(person => person.handle), ...pending.values()]);
    let handle = card.name, number = 1;
    while (taken.has(handle)) handle = `${card.name} (${++number})`;
    return handle;
}

// The media list with the character's pictures (and optional voice clip) appended together, so one range covers them.
export function withCharacter(rows, card, typed = '', {explicit = false} = {}) {
    const list = Array.isArray(rows) ? rows.map(row => ({...row})) : [];
    if (castInRows(list).some(person => person.id === card.id)) {
        if (explicit) {
            for (const row of list) {
                if (row?.cast?.id === card.id) row.cast = {...row.cast, explicit: true};
            }
        }
        return list;
    }
    const handle = typed || mentionHandle(list, card);
    const cast = {id: card.id, name: card.name, description: card.description || '', ...(explicit ? {explicit: true} : {}), ...(handle === card.name ? {} : {handle})};
    const voice = cardVoice(card);
    return [
        ...list,
        ...cardPictures(card).map(file => ({file, role: 'reference', enabled: true, cast})),
        ...(voice ? [{file: voice, role: 'reference', enabled: true, cast}] : []),
    ];
}

// Update an already-present character's rows in place after editing its card (name, pictures, or voice sample).
export function syncCharacter(rows, card) {
    const list = Array.isArray(rows) ? rows.map(row => ({...row})) : [];
    if (!card?.id) return list;
    const firstIndex = list.findIndex(row => row?.cast?.id === card.id);
    if (firstIndex < 0) return list;
    const existing = list.filter(row => row?.cast?.id === card.id);
    const wasExplicit = existing.some(row => row?.cast?.explicit);
    const prevEnabledByFile = new Map(existing.map(row => [row.file, enabled(row)]));
    const prevPics = existing.filter(row => IMAGE.test(row.file || ''));
    const prevAudio = existing.filter(row => AUDIO.test(row.file || ''));
    const picsEnabled = prevPics.length ? prevPics.some(enabled) : true;
    const audioEnabled = prevAudio.length ? prevAudio.some(enabled) : true;
    const rest = list.filter(row => row?.cast?.id !== card.id);
    const handle = mentionHandle(rest, card);
    const cast = {
        id: card.id,
        name: card.name,
        description: card.description || '',
        ...(wasExplicit ? {explicit: true} : {}),
        ...(handle === card.name ? {} : {handle}),
    };
    const picRows = cardPictures(card).map(file => ({
        file, role: 'reference', enabled: prevEnabledByFile.get(file) ?? picsEnabled, cast,
    }));
    const voice = cardVoice(card);
    const voiceRow = voice ? [{
        file: voice, role: 'reference', enabled: prevEnabledByFile.get(voice) ?? audioEnabled, cast,
    }] : [];
    const nextEnabled = rest.filter(enabled).length + picRows.filter(enabled).length + voiceRow.filter(enabled).length;
    const replacement = nextEnabled <= MAX_REFERENCES ? [...picRows, ...voiceRow] : picRows;
    rest.splice(Math.min(firstIndex, rest.length), 0, ...replacement);
    return rest;
}

// Remove a character's reference rows (pictures and voice) from the media list.
export function withoutCharacter(rows, cardId) {
    return (Array.isArray(rows) ? rows : []).filter(row => row?.cast?.id !== cardId);
}
