"""MiniMax H3 rewrite contract, derived from the official writing guides.

https://github.com/MiniMax-AI/MiniMax-H3/tree/main/skills/h3-prompt-writing
The public guide describes a prompt format, not a released Context-IR model.
"""
import math
import re

BASE_FIELDS = ('integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music')
REF_FIELDS = ('subject_definitions', 'summary', 'retention_analysis', 'detailed_description',
              'overall_soundscape', 'non_diegetic_music')


def request(value):
    if not isinstance(value, dict):
        raise ValueError('invalid_request')
    prompt, seconds, media = value.get('text'), value.get('seconds'), value.get('media', [])
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 12000:
        raise ValueError('invalid_prompt')
    if type(seconds) not in (float, int) or not math.isfinite(seconds) or not 1 <= seconds <= 60:
        raise ValueError('invalid_duration')
    if isinstance(media, dict):
        converted = []
        for r in ('first', 'last'):
            if media.get(r):
                converted.append({'file': str(media[r]), 'role': r, 'kind': 'image'})
        media = converted
    elif not isinstance(media, list):
        media = []
    if len(media) > 8:
        raise ValueError('too_many_images')
    roles = []
    for row in media:
        # kind and number say which <Picture N> / <Video N> label the scene uses for the row; connected
        # nodes and audio are left out of the list, so the numbers can skip.
        if (not isinstance(row, dict) or not {'file', 'role'} <= set(row) <= {'file', 'role', 'kind', 'number'} or
                not isinstance(row['file'], str) or row['role'] not in ('first', 'last', 'reference') or
                row.get('kind', 'image') not in ('image', 'video') or
                (row.get('kind') == 'video' and row['role'] != 'reference') or
                (type(row.get('number', 1)) is not int or not 1 <= row.get('number', 1) <= 99)):
            raise ValueError('unsupported_media')
        roles.append(row['role'])
    if 'reference' in roles and any(r in roles for r in ('first', 'last')):
        raise ValueError('mixed_media')
    if roles.count('first') > 1 or roles.count('last') > 1:
        raise ValueError('mixed_media')
    mode = ('ref2va' if 'reference' in roles else 'fl2va' if 'first' in roles and 'last' in roles
            else 'i2va' if 'first' in roles else 'l2va' if 'last' in roles else 't2va')
    # Anchor numbering must match the encoder even when the UI added last first.
    if mode != 'ref2va':
        media = sorted(media, key=lambda r: r['role'] != 'first')
    if len({'number' in row for row in media}) > 1:
        raise ValueError('unsupported_media')
    counters, rows = {}, []
    for row in media:
        kind = row.get('kind', 'image')
        counters[kind] = counters.get(kind, 0) + 1
        rows.append(dict(file=row['file'], role=row['role'], kind=kind, number=row.get('number', counters[kind])))
    media = rows
    if len({label(row) for row in media}) != len(media):
        raise ValueError('unsupported_media')

    active_loras = []
    if value.get('loras'):
        try:
            from ..lora_civitai import get_active_loras_summary
            active_loras = get_active_loras_summary(value.get('loras'))
        except Exception:
            pass

    continued = bool(value.get('continued', False))
    previous_prompt = value.get('previous_prompt')
    if isinstance(previous_prompt, str):
        previous_prompt = previous_prompt.strip()[:2000]
    else:
        previous_prompt = ''
    continuation_video = value.get('continuation_video')
    if isinstance(continuation_video, str) and len(continuation_video.strip()) <= 512:
        continuation_video = continuation_video.strip()
    else:
        continuation_video = ''

    return dict(
        text=prompt,
        seconds=float(seconds),
        media=media,
        mode=mode,
        active_loras=active_loras,
        continued=continued,
        previous_prompt=previous_prompt,
        continuation_video=continuation_video,
    )


LABEL = re.compile(r'<(Picture|Video|Audio) (\d+)>')


def label(row):
    return '<%s %d>' % ('Video' if row['kind'] == 'video' else 'Picture', row['number'])


def unseen_labels(value):
    """Labels the scene uses for media the model cannot look at (audio, connected nodes)."""
    shown = {label(row) for row in value['media']}
    found = []
    for match in LABEL.finditer(value['text']):
        if match.group(0) not in shown and match.group(0) not in found:
            found.append(match.group(0))
    return found


def required_labels(value):
    return [label(row) for row in value['media']] + unseen_labels(value)


SUBJECT_DEF_RE = re.compile(
    r'(?m)^[ \t]*subject_definitions[ \t]*:[ \t]*(.+?)(?:\n[ \t]*\n|\Z)',
    re.S,
)
SUBJECT_TAG_RE = re.compile(r'<Subject \d+>')


def extract_subject_definitions(text):
    """Return the subject_definitions body if present in text, else ''."""
    if not isinstance(text, str):
        return ''
    m = SUBJECT_DEF_RE.search(text)
    return m.group(1).strip() if m else ''


def split_cast_prefix(text):
    """Separate a leading cast subject_definitions block (from expandCast) from the rest of the prompt.

    Only strips the prefix when it is NOT already followed by full 6-section ref2va headings
    (summary/retention_analysis/detailed_description), so editing a full 6-section prompt still works.
    Also preserves cast_defs if the user typed edit instructions before subject_definitions:.
    Returns (cast_defs, remaining_text).
    """
    if not isinstance(text, str):
        return '', ''
    m = re.match(r'^[ \t]*subject_definitions[ \t]*:[ \t]*(.+?)(?:\n[ \t]*\n+|\Z)', text, re.S)
    if not m:
        # User may have written edit instructions BEFORE an existing 6-section prompt starting with subject_definitions:.
        return extract_subject_definitions(text), text
    cast_defs = m.group(1).strip()
    rest = text[m.end():].strip()
    if not rest:
        return cast_defs, ''
    # If the rest is the remainder of an already-structured 6-section prompt, keep the whole prompt intact
    # so split_edit_instruction can still recognize it as a full structured draft.
    if re.match(r'^[ \t]*(?:summary|retention_analysis|detailed_description)[ \t]*:', rest, re.I):
        return cast_defs, text
    return cast_defs, rest


def output_fields(value):
    """Use MiniMax H3's 6-section ref2va format whenever reference media or <Subject N> definitions are present,
    and the 3-section base format for text/keyframe-only modes."""
    if value.get('mode') == 'ref2va':
        return REF_FIELDS
    raw = value.get('text') or ''
    if re.search(r'(?m)^[ \t]*subject_definitions[ \t]*:', raw) or SUBJECT_TAG_RE.search(raw):
        return REF_FIELDS
    return BASE_FIELDS


NON_LIVE_ACTION_RE = re.compile(
    r'\b(?:cgi|3d\s+(?:render|animated|animation|cgi|model|style)|animated|animation|cartoon|anime|illustration|2d\s+art|pixar|disney|stylized\s+3d|anthropomorphic\s+cgi)\b',
    re.IGNORECASE,
)
CONFLICTING_STYLE_TRIGGER_RE = re.compile(
    r'(?:^|(?<=[\s,]))(?:live[\s-]*action|photorealistic|real[\s-]*life)(?:[\s,]+|$)',
    re.IGNORECASE,
)


def _is_non_live_action_scene(*texts):
    return any(isinstance(t, str) and NON_LIVE_ACTION_RE.search(t) for t in texts)


def _filter_lora_trigger(phrase, *, non_live=False):
    if not isinstance(phrase, str):
        return ''
    cleaned = phrase.strip()
    if not cleaned:
        return ''
    if non_live:
        cleaned = CONFLICTING_STYLE_TRIGGER_RE.sub(' ', cleaned)
        cleaned = re.sub(r'\s{2,}', ' ', cleaned).strip(' ,;')
    return cleaned


def instruction(value):
    fields = output_fields(value)
    use_ref = fields == REF_FIELDS
    has_media = bool(value.get('media'))
    continued = bool(value.get('continued'))
    has_cont_frame = bool(value.get('continuation_frame'))
    raw_text = value.get('text', '')
    cast_defs, body_text = split_cast_prefix(raw_text)
    existing, edits = split_edit_instruction(body_text)
    non_live = _is_non_live_action_scene(raw_text, value.get('previous_prompt', ''))

    motion_precision = (
        "Motion & Translation Precision: translate action and movement verbs (especially from non-English prompts) "
        "into concrete physical mechanics — specify starting contact/position, direction of motion, "
        "and resulting end state. Avoid vague verbs like 'emerge' or 'appear' when concrete directional motion is requested.\n"
        "Pose & Action Override: User text ALWAYS overrides any static posture or limb placement shown in an attached image or previous clip. "
        "When the user requests a change in pose or limb position, do not describe the old static pose from the reference frame; "
        "instead, animate the transition clearly at the start of [Shot 1] into the requested target state.\n"
        "Concrete Expressions & Movement: Avoid vague abstractions like 'show emotions'. "
        "Translate requested expressions and head/body dynamics into concrete visible cues "
        "(gaze shifts, brow and mouth movement, natural head turns, posture and weight shifts), removing conflicting static-pose phrasing from older drafts.\n"
        "Non-Speech Audio Fidelity: Keep requested non-speech sounds (ambient audio, footsteps, breathing, laughter, sighs, or other vocalizations) "
        "reflected both in subtle visual cues in the scene description and explicitly in overall_soundscape.\n"
    )

    if existing and edits:
        # Concise, edit-first system prompt so local VLMs prioritize the user's edits
        # and return clean, direct scene prose without meta-commentary or extra filler sections.
        rule = (
            "You are a concise English video prompt editor.\n"
            "The user gives an outdated scene draft plus MANDATORY EDIT INSTRUCTIONS.\n"
            "Actively rewrite the scene in English so EVERY requested change (pose, orientation, actions, movement, framing, audio constraints, etc.) is clearly described.\n"
            "NEVER copy the outdated draft unchanged. Replace or remove any old phrases that conflict with the edit instructions.\n"
            "Write DIRECTLY as a clean video prompt in present tense — NO meta-commentary (never write 'as requested', 'updated', 'as before', 'no longer', or parenthetical notes).\n"
            "If the user specifies no speech or silence, state simply that the subject remains silent with no dialogue.\n"
            "Keep non-conflicting character identity, LoRA trigger words, art style, visible appearance, setting, and camera continuity directives "
            "(such as 'Continuous seamless single-take shot without cuts', 'same camera angle', 'continuing directly from the previous frame')"
            + (", and <Picture N> references.\n" if use_ref else ".\n")
            + motion_precision
        )
        if has_media:
            if use_ref:
                rule += (
                    "Inspect <Picture N>: preserve its exact visual art style, lighting, visible appearance, "
                    "and background environment without inventing unshown elements, while applying the user's requested pose/orientation/motion changes.\n"
                )
            else:
                rule += (
                    "Inspect the attached keyframe image(s): preserve their exact visual art style, lighting, visible appearance, "
                    "and background environment without inventing unshown elements, while applying the user's requested pose/orientation/motion changes.\n"
                )
    else:
        rule = (
            "Rewrite the user scene as a clean, direct English video prompt. Follow every requested action, pose, "
            "orientation, camera angle, camera movement, and negative constraint (e.g. silence / no speech) exactly.\n"
            "User text instructions (in any language) have the HIGHEST PRIORITY.\n"
            "Keep dialogue, lyrics and visible writing verbatim in their original language. "
            "Add concrete motion, framing, lighting and sounds; prefer concrete details over abstract words like 'cinematic'. "
            "Do not invent dialogue, captions or music. No meta-commentary or parenthetical explanations.\n"
            "Use [Shot 1] for the opening; only add [Shot 2] At MM:SS.mmm if the user wants cuts.\n"
            "Spoken words never go in quotation marks; format spoken lines as (S1) <d>[Language] exact words</d> in the first section only.\n"
            + motion_precision
        )
        if has_media:
            if use_ref:
                rule += (
                    "Visual Grounding (<Picture N>): treat <Picture N> as ground truth for subject identity, visible appearance "
                    "(do not invent unshown accessories or clothing), background environment/location, and art style. "
                    "Explicitly describe the visual art style and maintain aesthetic consistency with <Picture N>. "
                    "However, actions, movement, turning, expressions, and pose changes MUST follow the user's explicit prompt instructions.\n"
                )
            else:
                rule += (
                    "Visual Grounding (attached keyframe image(s)): treat the attached keyframe image(s) as ground truth for subject identity, visible appearance "
                    "(do not invent unshown accessories or clothing), background environment/location, and visual art style. "
                    "However, actions, movement, turning, expressions, and pose changes MUST follow the user's explicit prompt instructions.\n"
                )

    if continued:
        rule += (
            "Video Continuation Mode (CRITICAL): this clip is a DIRECT SEAMLESS CONTINUATION immediately following the previous video clip.\n"
            "Keep the same camera angle, framing, lighting, and setting in one continuous single-take shot without cuts or scene resets, "
            "transitioning immediately from the previous clip's ending frame into the user's NEW requested action and pose.\n"
            "If the user's new prompt changes posture, action, or composition from the previous clip, "
            "explicitly animate that transition right at the opening of [Shot 1] instead of repeating the previous pose.\n"
            "Explicitly preserve single-take continuity phrasing (e.g., continuing seamlessly from the previous frame with the same camera angle and lighting).\n"
        )
        if has_cont_frame:
            rule += (
                "You are also shown the last frame of the previous video clip strictly as visual continuity context for lighting, camera angle, and brief frame-0 handoff — "
                "NEVER let the static pose in that frame override the user's requested changes. "
                + (
                    "Do NOT invent or output an extra <Picture N> tag for that continuation frame — only output the supplied <Picture N> reference labels listed below.\n"
                    if use_ref else
                    "Do NOT invent or output any <Picture N> tag for that continuation frame.\n"
                )
            )

    rule += (
        "Return ONLY the required sections below, each starting on its own line with its heading and a colon, "
        "separated by one blank line. No preface, commentary, markdown fences or JSON.\n"
    )

    if use_ref:
        rule += (
            "subject_definitions: Define EVERY character, person, creature, or key visual subject in MiniMax H3 format as <Subject 1>, <Subject 2>, etc., "
            "stating identity, concise visual appearance/style, and exact media tag(s): "
            '"<Subject 1> is <name/role and visual traits>. <Picture 1> shows its appearance." '
            '(or "<Picture 1> to <Picture 2> show its appearance." when multiple pictures show one subject). '
            "Tie every supplied <Picture N>/<Video N> to its subject(s).\n"
            "summary: [reference generation] One concise English sentence stating the scene using <Subject 1>, <Subject 2>, etc.\n"
            "retention_analysis: For each <Subject N>, state its retention level (fully_preserved, partially_preserved, attribute_transfer, or weak_reference) "
            "and what traits from <Picture N> are kept.\n"
            "detailed_description: [Shot 1] Write one clean, direct English description of the target video, consistently referring to characters/subjects as "
            "<Subject 1>, <Subject 2>, etc. throughout every action, interaction, pose, and camera move while preserving the visual style and attire state from <Picture N>.\n"
        )
        if cast_defs:
            rule += (
                "Connected Cast Characters (MANDATORY): Preserve the exact <Subject N> numbering, names, and <Picture M> bindings from the provided subject_definitions. "
                "You may enrich concise visual traits observed in <Picture M>, but NEVER renumber or drop any <Subject N> or <Picture M> mapping, "
                "and ALWAYS use <Subject 1>, <Subject 2>, etc. in summary, retention_analysis, and detailed_description.\n"
            )
    else:
        rule += (
            "integrated_multimodal_description: [Shot 1] Write one clean, direct English description of the target video, starting directly with [Shot 1]. "
            "Clearly establish every subject at the opening of [Shot 1] with concrete visual traits and refer to each unambiguously throughout the shot.\n"
        )
        if value['media']:
            roles_list = [row['role'] for row in value['media']]
            if 'first' in roles_list and 'last' in roles_list:
                rule += (
                    "Use the attached opening (0.00s) and ending keyframe images for visual identity, attire state, setting, lighting, and art style, "
                    "while smoothly animating the user's requested actions, pose transitions, and expressions between them. "
                    "Do NOT prepend boilerplate 'preserve the aesthetic of <Picture N>' sentences before [Shot 1].\n"
                )
            elif 'first' in roles_list:
                rule += (
                    "Use the attached opening keyframe (0.00s) for visual identity, attire state, setting, lighting, and art style, "
                    "while immediately animating the user's requested actions, pose changes, and expressions from [Shot 1]. "
                    "Do NOT prepend boilerplate 'preserve the aesthetic of <Picture N>' sentences before [Shot 1].\n"
                )
            elif 'last' in roles_list:
                rule += (
                    "Use the attached ending keyframe for visual identity, attire state, setting, lighting, and art style, "
                    "building naturally into that final state. Do NOT prepend boilerplate '<Picture N>' sentences before [Shot 1].\n"
                )
    rule += (
        "overall_soundscape: Concise environmental sounds plus any requested non-speech sounds (footsteps, ambient noise, vocalizations, contact sounds), or literally N/A (with no extra notes or parentheses).\n"
        "non_diegetic_music: Music only if requested, otherwise literally N/A (with no extra notes or parentheses).\n"
        "Use only supplied media labels; do not invent audio or video references.\n"
    )
    unseen = unseen_labels(value)
    if unseen:
        rule += ('Keep these media labels as written where relevant: ' + ', '.join(unseen) + '.\n')

    active_loras = value.get('active_loras') or []
    if active_loras:
        lora_lines = []
        for lora in active_loras:
            name = lora.get('model_name') or lora.get('name')
            strength = lora.get('strength', 1.0)
            raw_trigs = lora.get('trained_words') or []
            trigs = [t for t in (_filter_lora_trigger(p, non_live=non_live) for p in raw_trigs) if t]
            summary = (lora.get('summary') or lora.get('description') or '').strip()
            if len(summary) > 240:
                summary = summary[:237].rstrip(' ,;') + '...'
            sample = (lora.get('sample_prompt') or '').strip()
            if len(sample) > 320:
                sample = sample[:317].rstrip(' ,;') + '...'
            line = f'- Model: "{name}" (strength: {strength:.2f})'
            if trigs:
                line += f' | Triggers: {", ".join(trigs)}'
            if summary:
                line += f' | Summary: {summary}'
            if sample:
                line += f' | Author example prompt (phrasing/vocabulary reference only): "{sample}"'
            lora_lines.append(line)
        rule += (
            "Active LoRAs (place non-conflicting trigger words naturally at the start of [Shot 1]; "
            "when an Author example prompt is given, borrow ONLY useful motion/lighting/action phrasing or LoRA-specific vocabulary that fits the user's requested scene — "
            "NEVER copy unrelated characters, names, outfits, or settings from an author's example; "
            "never let LoRA summaries or examples override user instructions or <Picture N>; "
            "and never insert live-action/photorealistic style triggers into CGI, 3D, cartoon, or anime scenes):\n"
            + '\n'.join(lora_lines) + '\n'
        )

    return (rule + f'Cover {value["seconds"]:.3f} seconds. All sections are required, in this order: '
            + ', '.join(fields) + f'. Begin with "{fields[0]}:".')


def sections(text, fields):
    """Each expected heading on its own paragraph, as H3 expects.

    The model sometimes runs every section into one line ("... overall_soundscape: N/A
    non_diegetic_music: N/A"), mostly when pictures are attached; only the expected
    heading names are split out, so prose is never cut.
    """
    names = '|'.join(fields)
    text = re.sub(r'(?m)^(?:#{1,3} +)?\*{0,2}(%s)\*{0,2}:\*{0,2}' % names, r'\1:', text)
    text = re.sub(r'(?<=\S)[ \t]+(%s):' % '|'.join(fields[1:]), r'\n\n\1:', text)
    text = re.sub(r'[ \t]+\n', '\n', text)
    return re.sub(r'\n+(?=(?:%s):)' % names, '\n\n', text).strip()


class InvalidOutput(ValueError):
    """Stable rejection metadata; never retain the prompt or rejected draft."""
    def __init__(self, condition, text, value):
        super().__init__('invalid_output')
        draft = text if isinstance(text, str) else ''
        required = required_labels(value)
        pictures = [int(each[len('<Picture '):-1]) for each in required if each.startswith('<Picture ')]
        indices = {int(i) for i in re.findall(r'<Picture (\d+)>', draft)}
        self.details = dict(condition=condition, output_characters=len(draft),
                            missing_pictures=sorted(i for i in pictures if f'<Picture {i}>' not in draft),
                            missing_references=[each for each in required if each not in draft],
                            out_of_range_pictures=sorted(i for i in indices if i not in pictures),
                            retried=False)


def validate_output(text, value):
    if not isinstance(text, str) or not text.strip():
        raise InvalidOutput('type_or_length', text, value)
    text = text.strip()
    if text.startswith('```') and text.endswith('```'):
        text = '\n'.join(text.splitlines()[1:-1]).strip()

    fields = output_fields(value)
    use_ref = fields == REF_FIELDS
    required = required_labels(value)
    raw_input = value.get('text', '') or ''
    cast_defs, body_input = split_cast_prefix(raw_input)

    # Strip accidental model/format artifacts like "(H3)" or parenthetical notes after "N/A"
    text = re.sub(r'[ \t]*\(H3\)', '', text)

    def _default_subject_defs():
        if cast_defs:
            return cast_defs
        if required:
            return ' '.join(
                f'<Subject {i}> is the subject shown in {lbl}. {lbl} shows its appearance.'
                for i, lbl in enumerate(required, 1)
            )
        return '<Subject 1> is the main subject of the scene.'

    def _default_retention(defs_text):
        tags = list(dict.fromkeys(SUBJECT_TAG_RE.findall(defs_text))) or ['<Subject 1>']
        return ' '.join(f'{tag} is fully_preserved.' for tag in tags)

    # Strip any preface or wrong-format preamble; always normalize into expected headings
    if use_ref:
        m_sub = list(re.finditer(r'(?m)^[ \t]*(?:#{1,3} +)?\*{0,2}subject_definitions\*{0,2}:', text))
        if m_sub:
            text = text[m_sub[-1].start():]
        if not re.search(r'(?m)^[ \t]*(?:#{1,3} +)?\*{0,2}detailed_description\*{0,2}:', text):
            text = re.sub(
                r'(?m)^[ \t]*(?:#{1,3} +)?\*{0,2}integrated_multimodal_description\*{0,2}:',
                'detailed_description:',
                text,
                count=1,
            )
    else:
        m_int = list(re.finditer(r'(?m)^[ \t]*(?:#{1,3} +)?\*{0,2}integrated_multimodal_description\*{0,2}:', text))
        if m_int:
            text = text[m_int[-1].start():]
        else:
            m_det = list(re.finditer(r'(?m)^[ \t]*(?:#{1,3} +)?\*{0,2}detailed_description\*{0,2}:', text))
            if m_det:
                text = 'integrated_multimodal_description:' + text[m_det[-1].end():]

    # Auto-heal missing sections / format into standard structure if model wrote unstructured prose
    if not any(re.search(rf'(?m)^[ \t]*(?:#{{1,3}} +)?\*{{0,2}}{f}\*{{0,2}}:', text) for f in fields):
        if use_ref:
            sub_str = _default_subject_defs()
            scene_hint = (body_input or raw_input).strip().splitlines()[0][:200] if (body_input or raw_input).strip() else 'Target video scene.'
            text = (f"subject_definitions: {sub_str}\n\n"
                    f"summary: [reference generation] {scene_hint}\n\n"
                    f"retention_analysis: {_default_retention(sub_str)}\n\n"
                    f"detailed_description: [Shot 1] {text}\n\n"
                    f"overall_soundscape: N/A\n\n"
                    f"non_diegetic_music: N/A")
        else:
            text = (f"integrated_multimodal_description: [Shot 1] {text}\n\n"
                    f"overall_soundscape: N/A\n\n"
                    f"non_diegetic_music: N/A")

    # If overall_soundscape or non_diegetic_music are missing, append them
    if 'overall_soundscape:' not in text:
        text += "\n\noverall_soundscape: N/A"
    if 'non_diegetic_music:' not in text:
        text += "\n\nnon_diegetic_music: N/A"

    text = sections(text, fields)
    # Normalize "overall_soundscape: N/A (explanation...)" -> "overall_soundscape: N/A"
    text = re.sub(r'(?m)^((?:overall_soundscape|non_diegetic_music):[ \t]*)N/A[ \t]*\([^)\n]*\)[ \t]*$', r'\1N/A', text)
    # Capitalize any stray lowercase "word:" line inside prose so it isn't mistaken for an H3 section heading
    field_set = set(fields)
    text = '\n'.join(
        (m_h.group(1).replace('_', ' ').capitalize() + ':' + m_h.group(2))
        if (m_h := re.match(r'^([a-z_]+):(.*)', line)) and m_h.group(1) not in field_set
        else line
        for line in text.splitlines()
    )
    found = re.findall(r'(?m)^([a-z_]+):', text)
    if found != list(fields) or not text.startswith(fields[0] + ':'):
        extracted = {}
        positions = [(m.start(), m.end(), m.group(1))
                     for m in re.finditer(r'(?m)^(%s):' % '|'.join(fields), text)]
        for idx, (st, en, name) in enumerate(positions):
            nxt = positions[idx + 1][0] if idx + 1 < len(positions) else len(text)
            body = text[en:nxt].strip()
            if name not in extracted or (extracted[name] in ('', 'N/A') and body):
                extracted[name] = body
        if use_ref and extracted.get('detailed_description'):
            if not extracted.get('subject_definitions'):
                extracted['subject_definitions'] = _default_subject_defs()
            if not extracted.get('summary'):
                tags = ', '.join(dict.fromkeys(SUBJECT_TAG_RE.findall(extracted['subject_definitions']))) or '<Subject 1>'
                extracted['summary'] = f'[reference generation] Video scene featuring {tags}.'
            if not extracted.get('retention_analysis'):
                extracted['retention_analysis'] = _default_retention(extracted['subject_definitions'])
        if extracted.get(fields[0]):
            text = '\n\n'.join(f"{f}: {extracted.get(f) or 'N/A'}" for f in fields)
            text = sections(text, fields)
            found = re.findall(r'(?m)^([a-z_]+):', text)
        if found != list(fields) or not text.startswith(fields[0] + ':'):
            raise InvalidOutput('headings', text, value)

    # For ref2va with connected cast characters, guarantee every authoritative <Subject N> and <Picture M> binding survived.
    if use_ref and cast_defs:
        current_defs = extract_subject_definitions(text)
        req_subjects = list(dict.fromkeys(SUBJECT_TAG_RE.findall(cast_defs)))
        req_pics = list(dict.fromkeys(m.group(0) for m in LABEL.finditer(cast_defs)))
        missing_cast = any(tag not in current_defs for tag in req_subjects) or any(pic not in current_defs for pic in req_pics)
        if missing_cast:
            # Keep any extra subjects defined beyond the connected cast, while restoring authoritative cast bindings.
            extra_parts = []
            for m_extra in re.finditer(r'(<Subject (\d+)>.*?)(?=<Subject \d+>|\Z)', current_defs, re.S):
                if f'<Subject {m_extra.group(2)}>' not in req_subjects:
                    part = m_extra.group(1).strip()
                    if part:
                        extra_parts.append(part)
            restored = cast_defs + ((' ' + ' '.join(extra_parts)) if extra_parts else '')
            text = SUBJECT_DEF_RE.sub(lambda _: f'subject_definitions: {restored}\n\n', text, count=1)
            text = sections(text, fields)

    if not re.search(r'\[Shot \d+\]', text):
        name = 'detailed_description' if use_ref else fields[0]
        text = text.replace(name + ':', name + ': [Shot 1]', 1)
    if '[Shot 1]' not in text:
        raise InvalidOutput('missing_shot_1', text, value)

    for marker in fields:
        parts = text.split(marker + ':', 1)
        if len(parts) > 1:
            section = parts[1].split('\n\n', 1)[0].strip()
            if not section:
                text = text.replace(marker + ':', marker + ': N/A', 1)

    for minutes, seconds in re.findall(r'\bAt (\d{2}):(\d{2}\.\d{3})', text):
        if int(minutes) * 60 + float(seconds) >= value.get('seconds', 5):
            text = text.replace(f'At {minutes}:{seconds}', 'At 00:01.000')

    allowed_labels = set(required)
    for found_lbl in list(LABEL.finditer(text)):
        if found_lbl.group(0) not in allowed_labels:
            text = text.replace(found_lbl.group(0), '')

    # Strip legacy boilerplate sentence if carried over from an older prompt draft before [Shot 1] in keyframe mode.
    if not use_ref:
        text = re.sub(
            r'(?m)^integrated_multimodal_description:[ \t]*The video sequence must strictly preserve[^.\n]*<Picture \d+>\.?\s*(?=\[Shot 1\])',
            'integrated_multimodal_description: ',
            text,
        )

    # Keyframe modes (i2va/l2va/fl2va) receive the image via direct latent conditioning and do NOT need
    # <Picture N> boilerplate prepended before [Shot 1]; only ref2va and explicit unseen labels (e.g. <Audio N>)
    # must appear in the text, and always AFTER [Shot 1].
    must_contain = required if use_ref else unseen_labels(value)
    for each in must_contain:
        if each not in text:
            target_sec = 'detailed_description' if use_ref else fields[0]
            shot_pat = re.compile(rf'({re.escape(target_sec)}:\s*(?:\[Shot 1\]\s*)?)', re.IGNORECASE)
            if shot_pat.search(text):
                phrase = f'Using {each} for audio reference, ' if each.startswith('<Audio') else f'Keeping the visual appearance of {each}, '
                text = shot_pat.sub(lambda m, p=phrase: f'{m.group(1)}{p}', text, count=1)

    # Ensure non-conflicting trigger words from active LoRAs are present in the description.
    # Avoid injecting style-conflicting prefixes (e.g. "Live action" in CGI/animated scenes)
    # and respect triggers intentionally omitted when editing an existing structured prompt.
    active_loras = value.get('active_loras') or []
    existing_draft, edit_instructions = split_edit_instruction(body_input)
    non_live = _is_non_live_action_scene(raw_input, text, value.get('previous_prompt', ''))
    for lora in active_loras:
        trigs = lora.get('trained_words') or []
        for phrase in trigs:
            cleaned_phrase = _filter_lora_trigger(phrase, non_live=non_live)
            if not cleaned_phrase:
                continue
            if existing_draft and edit_instructions:
                if cleaned_phrase.lower() not in raw_input.lower():
                    continue
            if cleaned_phrase.lower() not in text.lower():
                target_sec = 'detailed_description' if use_ref else fields[0]
                shot_pat = re.compile(rf'({re.escape(target_sec)}:\s*(?:\[Shot 1\]\s*)?)', re.IGNORECASE)
                text = shot_pat.sub(lambda m, p=cleaned_phrase: f"{m.group(1)}{p}, ", text, count=1)

    if len(text.strip()) < 100:
        target_sec = 'detailed_description' if use_ref else fields[0]
        shot_pat = re.compile(rf'({re.escape(target_sec)}:\s*(?:\[Shot 1\]\s*)?)', re.IGNORECASE)
        if shot_pat.search(text):
            text = shot_pat.sub(r'\1Natural motion, detailed textures, and atmospheric lighting. ', text, count=1)
        else:
            text = text.replace(target_sec + ':', f'{target_sec}: [Shot 1] Natural motion, detailed textures, and atmospheric lighting.', 1)

    if not 100 <= len(text.strip()) <= 20000:
        raise InvalidOutput('type_or_length', text, value)

    return dialogue(text, value.get('text', ''))


# Spoken lines -------------------------------------------------------------------------------------------
# H3 reads double-quoted text as writing visible on screen; speech must be (S1) <d>[Language] ...</d>.
QUOTES = {'\u201c': '\u201d', '\u300c': '\u300d', '\u300e': '\u300f', '"': '"', '\uff02': '\uff02'}
QUOTED = re.compile('|'.join('%s([^%s\n]{1,400})%s' % (re.escape(a), re.escape(b), re.escape(b))
                             for a, b in QUOTES.items()))
# Verbs that end the words right before a spoken quote. Bare 叫/道/喝 also mean "named",
# "road" or "drink", so only their speech compounds count; the strong verbs may be followed
# by a few characters (说了一句：).
CJK_SPEECH = ('说道', '喊道', '叫道', '问道', '答道', '笑道', '叹道', '骂道', '吼道', '念道', '喝道', '唤道', '回道',
              '大叫', '尖叫', '叫喊', '吆喝', '呼喊', '惊呼', '高呼', '呼唤', '念叨', '嘀咕', '嘟囔', '低语', '耳语',
              '回应', '回复', '告诉', '宣布', '感叹', '自语', '叮嘱', '嘱咐', '曰',
              '言う', '言っ', '叫ぶ', '叫ん', '囁', 'つぶや', '呟', '答え', '尋ね', '歌う', '話す',
              '말하', '외치', '묻', '대답', '속삭')
CJK_STRONG = ('说', '喊', '问', '答', '吼', '嚷', '唱', '讲', '骂')
EN_SPEECH = re.compile(r"\b(?:says?|said|saying|asks?|asked|asking|repl(?:y|ies|ied|ying)|answers?|answered|"
                       r"shouts?|shouted|shouting|yells?|yelled|yelling|whispers?|whispered|whispering|"
                       r"calls? out|called out|cries|cried|crying out|screams?|screamed|mutters?|"
                       r"muttered|murmurs?|murmured|adds?|added|exclaims?|exclaimed|sings?|sang|singing|"
                       r"tells?|told|announces?|announced|begs?|begged|pleads?|pleaded|laughs?|sighs?|sighed|"
                       r"speaks?|spoke|speaking|goes)\b[^\n.!?]{0,24}$", re.I)
NOUNS = (r'写着|写有|写的|印着|刻着|标着|显示|字样|字幕|招牌|牌子|标语|横幅|海报|屏幕|标题|文字|书名|名叫|叫做|叫作|'
         r'名为|名字|称为|号称|看板|書かれ|表示|간판|\bsigns?|\bbanners?|\bcaptions?|\btitles?|\bposters?|'
         r'\bscreens?|\blabels?|\bboards?|\bneon|\btext|\bplacards?|\bgraffiti|\bheadlines?|\bsubtitles?|'
         r'\blettering|\bnamed|\bcalled|\btitled|\bnicknamed|\bbrand\w*|\breads?|\breading|\bwritten|'
         r'\bprinted|\bpainted|\bspelled')
# Writing, not speech: a sign "OPEN", 写着“老街馄饨”, a sign that says "OPEN", a shop called "Kiko".
WRITING = re.compile(NOUNS, re.I)
SIGN_SAYS = re.compile(r'(?:%s)\w*\s+(?:that\s+|which\s+)?(?:says|said|reads|shows|displays)$' % NOUNS, re.I)


def language(words):
    if re.search('[\u3040-\u30ff]', words):
        return 'Japanese'
    if re.search('[\uac00-\ud7af]', words):
        return 'Korean'
    if re.search('[\u4e00-\u9fff]', words):
        return 'Chinese'
    if re.search('[\u0400-\u04ff]', words):
        return 'Russian'
    return 'English'


def plain(words):
    """Comparable form: no tags, speaker IDs, quotes, punctuation, spacing or case."""
    words = re.sub(r'<[^>]{1,24}>|\(S\d+(?:,S\d+)*\)|\[[A-Za-z]+\]', '', words)
    return re.sub(r'[\W_]+', '', words).lower()


def spoken_lines(scene):
    """Quoted spans the user introduced as speech (not signs or captions), in order."""
    lines = []
    for match in QUOTED.finditer(scene):
        words = next(group for group in match.groups() if group is not None).strip()
        before = scene[max(0, match.start() - 40):match.start()]
        after = scene[match.end():match.end() + 12]
        if not plain(words):
            continue
        lead = before.rstrip(' :：,，\u3000')
        if SIGN_SAYS.search(lead):
            continue
        writing = max((m.end() for m in WRITING.finditer(lead)), default=-1)
        cues = [len(lead) for verb in CJK_SPEECH if lead.endswith(verb)]
        cues += [lead.rfind(verb) + len(verb) for verb in CJK_STRONG if verb in lead[-6:]]
        cues += [m.start() + 1 for m in EN_SPEECH.finditer(lead)]
        if cues:
            # Whichever cue is nearer the quote decides: 招牌亮着，老板说：“…” is speech.
            speech = max(cues) > writing
        else:
            speech = (writing < 0 or writing < len(lead) - 8) and bool(
                re.match(r'[\s,，。.!?！？]*(?:と|って)?\s*(?:[^\s,，。.!?！？]{0,6}?)(?:%s)'
                         % '|'.join(CJK_SPEECH + CJK_STRONG), after)
                or re.match(r'[\s,]*(?:\w+\s+){0,3}(?:says|said|asks|asked|replies|replied|shouts|shouted|'
                            r'whispers|whispered|calls|called|cries|cried)\b', after, re.I))
        if speech:
            lines.append(words)
    return lines


def split_source(text):
    """Description, sound sections and spoken lines, using only the prompt's text."""
    sound = re.search(r'(?m)^[ \t]*overall_soundscape[ \t]*:', text)
    scene, soundscape = (text[:sound.start()], text[sound.start():]) if sound else (text, '')
    tagged = re.findall(r'<(?:d|en|zh|ja|ko|cn)>\s*(.*?)\s*</(?:d|en|zh|ja|ko|cn)>', scene, re.S)
    lines = [line for line in tagged if plain(line)] + spoken_lines(scene)
    return scene, soundscape, list(dict.fromkeys(lines))


def dialogue(text, scene):
    """Turn the user's spoken lines that came back quoted into H3 dialogue, verbatim.

    Matching is by words only, so a changed full stop or added <en> tag still matches;
    the user's own words and punctuation are restored. On-screen text stays quoted.
    """
    lines = spoken_lines(scene) if isinstance(scene, str) else []
    by_words = {plain(line): line for line in lines}
    single = len(set(by_words)) == 1
    def tag(match):
        body = match.group(1).strip()
        return '<d>[%s] %s</d>' % (language(body), body)
    # <d>speech</d> without a language, or <en>speech</en>-style tags.
    text = re.sub(r'<d>(?!\s*\[)\s*([^<\n]{1,400}?)\s*</d>', tag, text)
    text = re.sub(r'<(?:en|zh|ja|ko|cn)>\s*([^<\n]{1,400}?)\s*</(?:en|zh|ja|ko|cn)>', tag, text)
    if not by_words:
        return text
    # Speech belongs in the description; the sound sections (last in every mode) only summarise.
    found = re.search(r'(?m)^overall_soundscape:', text)
    body_end = found.start() if found else len(text)
    def match_line(words):
        key = plain(words)
        if key in by_words:
            return by_words[key]
        for other, line in by_words.items():
            if len(key) >= 2 and (key in other or other in key) and min(len(key), len(other)) >= .8 * max(
                    len(key), len(other)):
                return line
        return None
    pieces, position = [], 0
    for match in QUOTED.finditer(text):
        words = next(group for group in match.groups() if group is not None)
        line = match_line(words)
        if line is None:
            continue
        pieces.append(text[position:match.start()])
        if match.start() >= body_end:
            # Sound sections only summarise; keep the words without on-screen quotes.
            pieces.append(line)
        else:
            lead = ''.join(pieces)[-24:]
            speaker = '' if re.search(r'\(S\d+(?:,S\d+)*\)[^()<]{0,16}$', lead) else '(S1) ' if single else ''
            replacement = '%s<d>[%s] %s</d>' % (speaker, language(line), line)
            gloss = re.match(r'\s*\([A-Za-z][^()\n]{0,80}\)', text[match.end():])
            if gloss and language(line) != 'English':
                # A translation gloss after the line would be read as more speech.
                pieces.append(replacement)
                position = match.end() + gloss.end()
                continue
            pieces.append(replacement)
        position = match.end()
    pieces.append(text[position:])
    text = ''.join(pieces)
    if len(by_words) == 1 and not re.search(r'\(S\d+', text):
        # One speaker in the scene: give the line its stable ID.
        text = re.sub(r'(?<!\) )<d>\[', '(S1) <d>[', text)
    missing = missing_lines(text, scene)
    if missing:
        # Last resort after the worker's retry: never drop the user's dialogue silently.
        ids = [int(n) for n in re.findall(r'\(S(\d+)', text)]
        speaker = 'S%d' % (max(ids) + 1 if ids else 1)
        said = ' '.join('The speaker (%s) says: <d>[%s] %s</d>' % (speaker, language(line), line) for line in missing)
        found = re.search(r'(?m)^overall_soundscape:', text)
        end = found.start() if found else len(text)
        text = text[:end].rstrip() + ' ' + said + ('\n\n' + text[end:] if end < len(text) else '')
    return text


def missing_lines(text, scene):
    """The user's spoken lines that the rewrite does not contain at all."""
    have = plain(text)
    return [line for line in dict.fromkeys(spoken_lines(scene)) if plain(line) not in have]


DIALOGUE_RETRY = ('Your rewrite left out these spoken lines. Rewrite the whole prompt again in the same format and '
                  'include each line once, verbatim, at the moment it is spoken, as (S1) <d>[Language] ...</d>:\n')


STRUCTURED_START = re.compile(
    r'(?m)^[ \t]*(?P<prefix>[^\n:]{1,200}?,\s*)?(?P<heading>(?:integrated_multimodal_description|subject_definitions|detailed_description)[ \t]*:)'
)


def split_edit_instruction(text):
    """If the user wrote modification instructions before or after an existing structured H3 prompt,
    separate (existing_prompt, edit_instructions). Also tolerates inline LoRA trigger words
    prepended on the same line right before integrated_multimodal_description:. Otherwise return (None, None)."""
    if not isinstance(text, str):
        return None, None
    start = STRUCTURED_START.search(text)
    if not start:
        return None, None
    before = text[:start.start()].strip()
    inline_prefix = (start.group('prefix') or '').strip()
    rest = text[start.start('heading'):].strip()
    if inline_prefix:
        # Preserve inline LoRA trigger words inside the structured prompt body right after [Shot 1] or heading colon
        m_shot = re.search(r'(\[Shot \d+\][ \t]*)', rest)
        if m_shot:
            rest = rest[:m_shot.end()] + inline_prefix + ' ' + rest[m_shot.end():]
        else:
            colon = rest.find(':')
            if colon >= 0:
                rest = rest[:colon + 1] + ' ' + inline_prefix + ' ' + rest[colon + 1:].lstrip()
    after = ''
    tail = re.search(r'(?m)^[ \t]*non_diegetic_music[ \t]*:[^\n]*', rest)
    if tail:
        trailing = rest[tail.end():].strip()
        if trailing:
            after = trailing
            rest = rest[:tail.end()].strip()
    edits = '\n\n'.join(part for part in (before, after) if part).strip()
    if not edits:
        return None, None
    return rest, edits


def user_text(value):
    """The user's scene, plus the spoken lines the rewrite must keep verbatim."""
    use_ref = output_fields(value) == REF_FIELDS
    cast_defs, body_text = split_cast_prefix(value['text'])
    if use_ref:
        grounding = ' (define every visible subject/character in subject_definitions as <Subject 1>, <Subject 2>, etc. tied to <Picture N>, and reuse <Subject N> in summary, retention_analysis, and detailed_description; keep <Picture N> appearance, attire state, and style consistent)'
    elif value.get('media'):
        grounding = ' (match the attached keyframe appearance, attire state, setting, and visual style while prioritizing the user\'s requested actions, pose changes, and expressions)'
    else:
        grounding = ''
    continued = bool(value.get('continued'))
    prev_prompt = (value.get('previous_prompt') or '').strip()
    existing, edits = split_edit_instruction(body_text)
    cast_block = ''
    if cast_defs:
        cast_block = (
            'CONNECTED CHARACTERS (MANDATORY — keep these exact <Subject N> and <Picture N> bindings in subject_definitions, '
            'and refer to these characters as <Subject 1>, <Subject 2>, etc. throughout every section):\n'
            f'{cast_defs}\n\n'
        )
    cont_block = ''
    if continued:
        cont_block = (
            'CONTINUATION CONTEXT: This clip directly continues the immediately preceding video clip in one continuous shot without cuts.\n'
        )
        if prev_prompt:
            prev_clean = re.sub(
                r'(?m)^[ \t]*(?:integrated_multimodal_description|subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)[ \t]*:\s*',
                '', prev_prompt
            )
            prev_clean = re.sub(r'(?m)^[ \t]*N/A[ \t]*$', '', prev_clean)
            prev_clean = re.sub(r'\[Shot \d+\]\s*', '', prev_clean)
            prev_clean = re.sub(r'\s+', ' ', prev_clean).strip()[:900]
            if prev_clean:
                cont_block += (
                    'Previous clip context (use ONLY for setting, lighting, camera angle, and brief frame-0 handoff — '
                    f'NEVER keep conflicting poses or actions from this text over the user request below): {prev_clean}\n\n'
                )
        else:
            cont_block += '\n'
    if existing and edits:
        # Strip structured H3 section headings from the outdated draft so small models
        # don't lock onto the prefix and verbatim-copy the old prompt unchanged.
        old_scene = re.sub(
            r'(?m)^[ \t]*(?:integrated_multimodal_description|subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)[ \t]*:\s*',
            '', existing
        )
        old_scene = re.sub(r'(?m)^[ \t]*N/A[ \t]*$', '', old_scene)
        old_scene = re.sub(r'\[Shot \d+\]\s*', '', old_scene)
        old_scene = re.sub(r'\n{3,}', '\n\n', old_scene).strip()
        text = (
            f'{cast_block}'
            f'{cont_block}'
            f'MANDATORY USER EDIT REQUEST (HIGHEST PRIORITY — APPLY EVERY SINGLE CHANGE, OVERRIDING ANY CONFLICTING IMAGE/DRAFT POSE){grounding}:\n'
            f'{edits}\n\n'
            f'Outdated previous draft (DO NOT copy unchanged — rewrite and modify it to fulfill the edit request above, removing any conflicting old poses while keeping non-conflicting camera/continuity constraints):\n'
            f'{old_scene}\n\n'
            f'Write the updated, direct English video prompt now with NO meta-commentary, implementing all requested changes ({edits}).'
        )
    else:
        scene_for_vlm = body_text if cast_defs else value['text']
        pose_reminder = (
            '\n\nCRITICAL REMINDER: Obey the user text above over any static pose or expression visible in the attached picture(s) or previous clip. '
            'Translate requested expressions and movement into concrete visible cues, preserve requested non-speech sounds in overall_soundscape, '
            'and animate any requested pose transitions immediately at the start of [Shot 1].'
            if (value.get('media') or continued) else ''
        )
        text = (
            f'{cast_block}'
            f'{cont_block}'
            f'User scene to rewrite (HIGHEST PRIORITY — follow every requested action, pose change, orientation, camera angle, and negative constraint exactly){grounding}:\n'
            f'{scene_for_vlm}'
            f'{pose_reminder}'
        )
    lines = spoken_lines(body_text if cast_defs else value['text'])
    if lines:
        text += '\n\nSpoken lines to keep verbatim inside <d>[Language] ...</d>:\n' + '\n'.join(
            '- [%s] %s' % (language(line), line) for line in lines)
    return text


ASK_SYSTEM = """You are a precise visual assistant for video production. The user supplies images
labelled <Image 1>, <Image 2>, etc. in the order given, then a question about them. Answer the
question directly and concretely from what is actually visible: subjects, faces, clothing,
colours, setting, framing, camera angle, lighting, motion cues and any visible text. Say plainly
when something is not visible or cannot be determined from the images; never invent details.
Answer in the language of the question unless it asks for another language."""
ASK_JSON = ('Return only one valid JSON value that answers the question. No markdown fences, '
            'no commentary before or after it.')
ASK_JSON_RETRY = ('Your previous reply was not valid JSON. Return only the corrected JSON value, '
                  'with no markdown fences or commentary.')


def ask_request(value):
    """Questions about images for agents; images are ComfyUI input files."""
    if not isinstance(value, dict) or set(value) - {'questions', 'format', 'max_tokens', 'system', 'mode'}:
        raise ValueError('invalid_request')
    if value.get('mode', 'ask') != 'ask':
        raise ValueError('invalid_request')
    questions = value.get('questions')
    if not isinstance(questions, list) or not 1 <= len(questions) <= 8:
        raise ValueError('invalid_request')
    answer_format = value.get('format', 'text')
    if answer_format not in ('text', 'json'):
        raise ValueError('invalid_request')
    max_tokens = value.get('max_tokens', 600)
    if type(max_tokens) is not int or not 16 <= max_tokens <= 1500:
        raise ValueError('invalid_request')
    system = value.get('system')
    if system is not None and (not isinstance(system, str) or not system.strip() or len(system) > 4000):
        raise ValueError('invalid_prompt')
    rows, total = [], 0
    for question in questions:
        if not isinstance(question, dict) or set(question) - {'text', 'images'}:
            raise ValueError('invalid_request')
        text, images = question.get('text'), question.get('images', [])
        if not isinstance(text, str) or not text.strip() or len(text) > 8000:
            raise ValueError('invalid_prompt')
        if not isinstance(images, list) or len(images) > 16:
            raise ValueError('too_many_images')
        selected = []
        for image in images:
            if (not isinstance(image, dict) or set(image) - {'file', 'label'}
                    or not isinstance(image.get('file'), str) or not image['file']):
                raise ValueError('unsupported_media')
            label = image.get('label')
            if label is not None and (not isinstance(label, str) or len(label) > 80):
                raise ValueError('invalid_request')
            # One line: a label cannot add instructions after its image.
            label = ' '.join(label.split()) if label else ''
            selected.append(dict(file=image['file'], **({'label': label} if label else {})))
        total += len(selected)
        rows.append(dict(text=text, images=selected))
    if total > 24:
        raise ValueError('too_many_images')
    return dict(mode='ask', questions=rows, format=answer_format, max_tokens=max_tokens,
                system=system.strip() if system else None)


def ask_instruction(value):
    system = value.get('system') or ASK_SYSTEM
    return system + ('\n' + ASK_JSON if value['format'] == 'json' else '')


def image_tokens(count):
    """Vision tokens per image, so up to 16 frames fit the input limit."""
    return max(64, min(512, 4800 // max(1, count)))


def parse_json(text):
    """The JSON value in a reply, tolerating fences or a short preface."""
    if not isinstance(text, str):
        raise ValueError('invalid_json')
    text = text.strip()
    if text.startswith('```'):
        lines = text.splitlines()[1:]
        if lines and lines[-1].strip().startswith('```'):
            lines = lines[:-1]
        text = '\n'.join(lines).strip()
    import json
    try:
        return text, json.loads(text)
    except ValueError:
        pass
    starts = [index for index in (text.find('{'), text.find('[')) if index >= 0]
    if starts:
        start = min(starts)
        end = text.rfind('}' if text[start] == '{' else ']')
        if end > start:
            try:
                return text[start:end + 1], json.loads(text[start:end + 1])
            except ValueError:
                pass
    raise ValueError('invalid_json')


ANSWER_KEYS = {'text', 'json', 'tokens', 'seconds', 'error', 'truncated', 'retried'}


def validate_answers(answers, value):
    """Worker output shape for an ask job: one answer per question, in order."""
    if not isinstance(answers, list) or len(answers) != len(value['questions']):
        raise ValueError('invalid_output')
    for answer in answers:
        if not isinstance(answer, dict) or set(answer) - ANSWER_KEYS or not isinstance(answer.get('text', ''), str):
            raise ValueError('invalid_output')
        if 'error' not in answer and not answer.get('text', '').strip():
            raise ValueError('invalid_output')
        if 'error' in answer and answer['error'] not in ('invalid_json', 'context_length'):
            raise ValueError('invalid_output')
    return answers


# Long videos: one description per part --------------------------------------------------------------------
# Every part of a long video is generated from its own text. Handing each part the whole description makes
# the model play the story from the start again in every part: the opening pause, the first line and the
# first action come back after each seam. Each part instead gets the shared look and sound plus only what
# happens during its own seconds.
#
# The small local model only sorts the events: spoken lines become placeholders it places, and the shared
# description, the sound sections and the words themselves are put back by code, so they cannot drift.
SPLIT_MAX_PARTS = 8
# Asking for no pause, or for everything in progress to keep going, makes the model keep talking past the
# seam with invented words; the plain sentence keeps the picture going without that.
CONTINUE = 'Continuing from the previous moment.'
SPEAKER = re.compile(r'(?:\(S\d+(?:,S\d+)*\)\s*)?<d>(\[[A-Za-z]+\])?\s*([^<\n]{1,400}?)\s*</d>')


def split_request(value):
    if not isinstance(value, dict) or set(value) - {'text', 'seconds', 'mode', 'continued'}:
        raise ValueError('invalid_request')
    text, seconds = value.get('text'), value.get('seconds')
    if type(value.get('continued', False)) is not bool:
        raise ValueError('invalid_request')
    if not isinstance(text, str) or not text.strip() or len(text) > 12000:
        raise ValueError('invalid_prompt')
    if (not isinstance(seconds, list) or not 2 <= len(seconds) <= SPLIT_MAX_PARTS or
            any(type(s) not in (float, int) or not math.isfinite(s) or not 1 <= s <= 60 for s in seconds)):
        raise ValueError('invalid_duration')
    return dict(mode='split', text=text, seconds=[float(s) for s in seconds],
                continued=value.get('continued', False))


def speech_seconds(words):
    """Rough speaking time: about 2.6 English words or 4.5 CJK characters a second."""
    cjk = len(re.findall(r'[぀-ヿ㐀-鿿가-힯]', words))
    return round(cjk / 4.5 + len(re.findall(r'[A-Za-z0-9À-ɏ]+', words)) / 2.6, 1)


def part_source(text):
    """(body, sound sections, lines): the description with each spoken line as [L1], [L2], ...

    H3 prompts keep their sound sections apart; they describe the whole video and are repeated as written.
    """
    body, sound = text.strip(), ''
    found = re.search(r'(?m)^overall_soundscape:', body)
    if body.startswith('integrated_multimodal_description:') and found:
        body, sound = body[:found.start()].strip(), body[found.start():].strip()
        body = body[len('integrated_multimodal_description:'):].strip()
        body = re.sub(r'^\[Shot 1\]\s*', '', body)
    lines = []
    def tagged(match):
        lines.append(match.group(0))
        return '[L%d]' % len(lines)
    body = SPEAKER.sub(tagged, body)
    spoken = set(spoken_lines(body))
    def quoted(match):
        words = next(group for group in match.groups() if group is not None).strip()
        if words not in spoken:
            return match.group(0)
        lines.append(match.group(0))
        return '[L%d]' % len(lines)
    if spoken:
        body = QUOTED.sub(quoted, body)
    numbers = [int(n) for n in re.findall(r'\[L(\d+)\]', body)]
    if numbers != list(range(1, len(lines) + 1)):
        raise ValueError('invalid_prompt')
    return body, sound, lines


def split_instruction(value):
    count = len(value['seconds'])
    rows, start = [], 0.
    for i, length in enumerate(value['seconds'], 1):
        rows.append(f'Part {i}: {start:.0f}-{start + length:.0f} s')
        start += length
    opening = 'continues an earlier video' if value.get('continued') else 'is the opening'
    return f"""A long video is made of {count} parts generated one after another; each part continues where the
previous one ended. Sort the user's description into what stays the same and what happens in each part:
{chr(10).join(rows)}
Shared: who is in the scene and how they look, the place, the lighting, the camera, the style and the
background sound. Copy these words from the description. Leave out every action, event, change, every [L]
marker and all talking: how someone speaks belongs next to their marker.
Part N: only what happens during that part, in the order of the description, so each action happens
once. Part 1 {opening}; each later part picks up where the previous part ended. When the story is
shorter than the video, the later parts go on with small, calm, silent actions instead of repeating it.
The markers [L1], [L2], ... stand for spoken lines; their speaking time is given. Put each marker in
exactly one part, in order, where it is said, as "he says [L2]" or "她说 [L2]"; spread them so each
part's speech fits its seconds. Do not write any other speech: nobody talks, keeps talking or goes
on speaking except at a marker.
Example for a 2-part video. Description: A girl in a yellow raincoat stands on a wooden pier at dawn,
filmed in a wide shot, gulls crying. She waves and shouts [L1], runs to the end of the pier and jumps
into the sea. Speaking time: [L1] 2 s
Shared: A girl in a yellow raincoat on a wooden pier at dawn, filmed in a wide shot, gulls crying.
Part 1: She waves and shouts [L1], then starts running along the pier.
Part 2: She reaches the end of the pier and jumps into the sea.
Write in the language of the description. Answer with exactly these lines and nothing else:
Shared: ...
{chr(10).join(f'Part {i}: ...' for i in range(1, count + 1))}"""


def split_user_text(value):
    body, _, lines = part_source(value['text'])
    text = f'Description of the whole {sum(value["seconds"]):.0f}-second video:\n{body}'
    if lines:
        text += '\n\nSpeaking time: ' + ', '.join('[L%d] %.0f s' % (i, max(1, speech_seconds(line)))
                                                 for i, line in enumerate(lines, 1))
    return text


def split_answer(text, count):
    if not isinstance(text, str):
        raise ValueError('invalid_output')
    text = text.strip().strip('`').strip()
    found = list(re.finditer(r'(?m)^[ \t*#]*(Shared|Part[ \t]+(\d+))[ \t*]*[:：]', text))
    names = [m.group(2) or 'shared' for m in found]
    if names != ['shared'] + [str(i) for i in range(1, count + 1)] or text[:found[0].start()].strip(' \t\n*#'):
        raise ValueError('invalid_output')
    ends = [m.start() for m in found[1:]] + [len(text)]
    values = [' '.join(text[m.end():end].split()).strip('* ') for m, end in zip(found, ends)]
    return values[0], values[1:]


def place_lines(body, lines, seconds):
    """Spoken lines to parts, in order, when the model did not place them.

    A line starts halfway between where an even spread of the speech puts it and where it stands in the
    story between the first and the last line; a line that would run into the next part starts early enough to fit.
    """
    total, lengths = sum(seconds), [max(1., speech_seconds(line)) for line in lines]
    ends = [sum(seconds[:i + 1]) for i in range(len(seconds))]
    gap = max(0., total - sum(lengths)) / len(lines)
    first = body.index('[L1]')
    span = max(1, body.index('[L%d]' % len(lines)) - first)  # Scenery after the last line is not story time.
    placed, clock = [], 0.
    for index, length in enumerate(lengths):
        even = sum(lengths[:index]) + index * gap
        story = (body.index('[L%d]' % (index + 1)) - first) / span * total
        start = max(clock, min((even + story) / 2, total - sum(lengths[index:])))
        part = next((n for n, end in enumerate(ends) if start < end), len(ends) - 1)
        opening = ends[part - 1] if part else 0.
        if start + length > ends[part] and part < len(ends) - 1:
            if ends[part] - length >= max(clock, opening):
                start = ends[part] - length
            elif start - opening > seconds[part] / 2:  # A long line starting early in a part stays there.
                part, start = part + 1, max(start, ends[part])
        placed.append(part)
        clock = start + length
    return placed


def spoken(line, words):
    """A line put back by code: H3 lines carry their own speaker tag; plain quotes need a speech verb."""
    if '<d>' in line:
        return line
    return ('说：' if language(words) in ('Chinese', 'Japanese') else 'says: ') + line


def validate_split(text, value, *, strict=False):
    """Part texts built from the model's sorting; every spoken line kept once, in order.

    A part with nothing new carries on from the previous one; a misplaced line is placed by speaking time.
    Only an answer without the expected layout or a usable shared description fails; strict also
    fails when the model did not place every line once and in order, so it can be asked again.
    """
    body, sound, lines = part_source(value['text'])
    shared, events = split_answer(text, len(value['seconds']))
    shared = ' '.join(re.sub(r'\[L\d+\]', '', shared).split())
    if not 20 <= len(shared) <= 4000:
        raise ValueError('invalid_output')
    seen, cleaned = {plain(shared), plain(body)}, []
    for event in events:
        key = plain(re.sub(r'\[L\d+\]', '', event))
        if len(event) > 4000 or not key or key in seen or key in plain(shared):
            key = ''
        seen.add(key)
        cleaned.append(event if key else ' '.join(re.findall(r'\[L\d+\]', event)))
    events = cleaned
    placed = [int(n) for event in events for n in re.findall(r'\[L(\d+)\]', event)]
    if placed != list(range(1, len(lines) + 1)) and strict:
        raise ValueError('invalid_output')
    if placed != list(range(1, len(lines) + 1)):
        # The model lost or reordered a line: keep its events, place the lines by time.
        events = [' '.join(re.sub(r'\s*\[L\d+\]\s*[:：,，]?', ' ', event).split()).rstrip(':：,，') for event in events]
        for number, part in enumerate(place_lines(body, lines, value['seconds']), 1):
            events[part] = (events[part] + ' [P%d]' % number).strip()
    def restore(words):
        # [L] stands where the model put a line in its own words; [P] where code placed it.
        return re.sub(r'\[([LP])(\d+)\]', lambda m: (lines[int(m.group(2)) - 1] if m.group(1) == 'L'
                                                      else spoken(lines[int(m.group(2)) - 1], shared)), words)
    parts = []
    for index, event in enumerate(events):
        if index == 0 and not re.sub(r'\[[LP]\d+\]', '', event).strip():
            # Nothing sorted into the opening: it is the user's own description, without later lines.
            mine = set(re.findall(r'\[[LP](\d+)\]', event))
            words = re.sub(r'\[L(\d+)\]', lambda m: m.group(0) if m.group(1) in mine else '', body)
            words = restore(' '.join(words.split()))
        else:
            words = ' '.join(([CONTINUE] if index or value.get('continued') else []) + [shared] +
                             ([restore(event)] if event else []))
        if sound:
            words = 'integrated_multimodal_description: [Shot 1] ' + words + '\n\n' + sound
        parts.append(words)
    return parts


SOUND_SECTIONS = re.compile(r'\n\n(?:overall_soundscape|non_diegetic_music):')
SENTENCE_END = '.。!！?？'


def own_words(texts):
    """Where each split part's own events stand in its text: [start, end] in UTF-16 units, or None.

    The continuation sentence, the shared description, subject definitions, LoRA trigger words and sound
    sections are put there by code and are the same in every part; the page shows and edits only the rest.
    The shared description is what the parts start with in common, up to a sentence end before a space.
    """
    starts, ends = [], []
    for text in texts:
        found = SOUND_SECTIONS.search(text)
        ends.append(found.start() if found else len(text))
        at = text.find(CONTINUE + ' ')
        starts.append(at + len(CONTINUE) + 1 if at >= 0 else None)
    # The opening part has no continuation sentence; what stands before it elsewhere comes first there too.
    lead = next((texts[i][:at - len(CONTINUE) - 1] for i, at in enumerate(starts) if at is not None), None)
    if lead is not None and starts and starts[0] is None and texts[0].startswith(lead):
        starts[0] = len(lead)
    known = [texts[i][at:ends[i]] for i, at in enumerate(starts) if at is not None and at <= ends[i]]
    if len(known) < 2:
        return [None] * len(texts)
    common = known[0]
    for words in known[1:]:
        common = common[:next((i for i, (a, b) in enumerate(zip(common, words)) if a != b), min(len(common), len(words)))]
    shared = next((k for k in range(len(common), 19, -1) if common[k - 1] in SENTENCE_END
                   and all(len(words) == k or words[k] == ' ' for words in known)), None)
    if shared is None:
        return [None] * len(texts)
    def units(text, index):
        return len(text[:index].encode('utf-16-le')) // 2
    spans = []
    for text, at, end in zip(texts, starts, ends):
        if at is None or at > end or not text[at:end].startswith(common[:shared]):
            spans.append(None)
            continue
        begin = at + shared + 1
        # A part with nothing of its own shows the shared description it repeats.
        spans.append([units(text, at), units(text, end)] if begin >= end
                     else [units(text, begin), units(text, end)])
    return spans


def validate_parts(parts, value):
    """Worker output shape for a split job: one non-empty text per part."""
    if (not isinstance(parts, list) or len(parts) != len(value['seconds'])
            or any(not isinstance(part, str) or not 40 <= len(part) <= 20000 for part in parts)):
        raise ValueError('invalid_output')
    return parts


SPLIT_RETRY = ('Answer again with exactly one "Shared:" line and the "Part N:" lines, every [L] marker exactly once '
               'and in order, and no marker in Shared.')
