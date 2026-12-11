"""Civitai API integration and local caching for LoRA models and triggers.

Provides automatic model metadata retrieval via SHA256 hash lookup on Civitai,
local persistent caching, HTML-to-text cleaning, and trigger word discovery.
"""
import hashlib
import html
import json
import os
from pathlib import Path
import re
import struct
import tempfile
import threading
import urllib.request
import urllib.error

from .long_paths import io_path
from .lora_triggers import settings_directory, fingerprint, resolve_name

CIVITAI_CACHE_FILE = 'lora-civitai-cache.json'
_LOCK = threading.RLock()
USER_AGENT = 'FreeVideo/1.0 (ComfyUI/SwarmUI)'
CHUNK_BYTES = 1024 * 1024


def clean_html(raw):
    """Convert HTML from Civitai descriptions to clean, readable plain text."""
    if not raw or not isinstance(raw, str):
        return ''
    text = html.unescape(raw)
    # Turn <br> and paragraph endings into newlines
    text = re.sub(r'<br\s*/?>', '\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</p>', '\n\n', text, flags=re.IGNORECASE)
    text = re.sub(r'</li>', '\n', text, flags=re.IGNORECASE)
    # Remove all other tags
    text = re.sub(r'<[^>]+>', ' ', text)
    # Clean up whitespace
    text = re.sub(r'[ \t]+', ' ', text)
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()


def extract_triggers_from_text(text):
    """Extract trigger words mentioned in descriptions if trainedWords is empty."""
    if not text:
        return []
    pattern = re.compile(
        r'(?:trigger\s*words?|triggers?|trigger\s*tag)\s*(?:/\s*tips)?(?:\s*for\s*style)?\s*[:=\-]\s*([^\n\r]+)',
        re.I
    )
    m = pattern.search(text)
    if m:
        raw = m.group(1).split('.')[0].split('(')[0].strip()
        tags = [t.strip() for t in raw.split(',') if t.strip()]
        return tags[:5]
    return []


_BOILERPLATE_PARAGRAPH = re.compile(
    r'(?:'
    r'disclaimer\s*(?:&|and)?\s*terms of use'
    r'|this model is provided\s*"?as is"?'
    r'|you may not:'
    r'|every single bit of support helps'
    r'|feel free to mirror'
    r')',
    re.IGNORECASE,
)


def _strip_description_boilerplate(text):
    """Remove licensing, disclaimers, and donation links from Civitai descriptions."""
    if not text:
        return ''
    clean = clean_html(text)
    clean = re.sub(r'https?://\S+', '', clean)
    clean = re.sub(r'(?:Patreon|Twitter|X\.com|Ko-fi|Buy me a coffee)[^\n]*', '', clean, flags=re.IGNORECASE)
    # Truncate anything starting from formal Disclaimer / Terms of Use sections
    clean = re.split(r'(?i)(?:^|\n)\s*disclaimer\s*(?:&|and)?\s*terms of use\b', clean, maxsplit=1)[0]
    kept = []
    for para in re.split(r'\n+', clean):
        line = re.sub(r'[ \t]+', ' ', para).strip()
        if not line or re.fullmatch(r'[_=\-—*•\s]{4,}', line):
            continue
        if _BOILERPLATE_PARAGRAPH.search(line):
            continue
        kept.append(line)
    return '\n'.join(kept).strip()


def summarize_description(text, max_len=700):
    """Condense description into a concise summary suitable for LLM prompt context."""
    if not text:
        return ''
    clean = _strip_description_boilerplate(text)
    if len(clean) <= max_len:
        return clean
    # Truncate at word boundary
    truncated = clean[:max_len]
    last_space = truncated.rfind(' ')
    if last_space > max_len * 0.7:
        truncated = truncated[:last_space]
    return truncated.strip() + '...'


def _read_json(path):
    try:
        p = io_path(path)
        if p.is_file():
            return json.loads(p.read_text(encoding='utf-8'))
    except Exception:
        pass
    return None


def _write_json(path, value):
    path = io_path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent,
                                         prefix=path.name + '.', suffix='.tmp', delete=False) as stream:
            temporary = Path(stream.name)
            json.dump(value, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def get_cache_path():
    return settings_directory() / CIVITAI_CACHE_FILE


def load_cache():
    cache_path = get_cache_path()
    data = _read_json(cache_path)
    if isinstance(data, dict) and 'by_hash' in data:
        return data

    # Initialize empty cache structure
    cache = {
        'version': 1,
        'by_hash': {},
        'by_name': {}
    }
    _write_json(cache_path, cache)
    return cache


def save_cache(cache):
    _write_json(get_cache_path(), cache)


def _civitai_thumb_url(url, kind):
    """Derive a fast static JPEG thumbnail URL from a Civitai CDN media URL."""
    if not isinstance(url, str) or 'image.civitai.com/' not in url:
        return url if kind == 'image' else None
    transform = '/anim=false,transcode=true,width=450/' if kind == 'video' else '/width=450/'
    replaced, count = re.subn(r'/original=[^/]+/', transform, url, count=1)
    if count:
        return replaced
    return url if kind == 'image' else None


def _extract_civitai_media(images, limit=8):
    """Extract normalized image/video preview entries from Civitai version images."""
    if not isinstance(images, list):
        return []
    items = []
    seen = set()
    for img in images:
        if not isinstance(img, dict):
            continue
        url = img.get('url')
        if not isinstance(url, str) or not url.startswith(('https://', 'http://')) or url in seen:
            continue
        seen.add(url)
        raw_type = str(img.get('type') or '').lower()
        is_video = raw_type == 'video' or bool(re.search(r'\.(?:mp4|webm|mov)(?:\?|$)', url, re.I))
        kind = 'video' if is_video else 'image'
        meta = img.get('meta') if isinstance(img.get('meta'), dict) else {}
        prompt = meta.get('prompt') if isinstance(meta.get('prompt'), str) and meta.get('prompt').strip() else None
        items.append({
            'url': url,
            'thumb_url': _civitai_thumb_url(url, kind),
            'kind': kind,
            'width': img.get('width'),
            'height': img.get('height'),
            'prompt': prompt,
        })
        if len(items) >= limit:
            break
    return items


def fetch_civitai_by_hash(sha256):
    """Query Civitai API by SHA256 file hash.

    Returns dict with model_id, version_id, model_name, version_name, civitai_url,
    trained_words, description, model_description, version_description, base_model,
    creator, media, sample_prompt, or None if model is not on Civitai.
    """
    sha256 = sha256.upper()
    url = f"https://civitai.com/api/v1/model-versions/by-hash/{sha256}"
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            model_info = data.get('model') or {}
            model_id = data.get('modelId')
            version_id = data.get('id')

            version_desc = clean_html(data.get('description') or '')
            model_desc = clean_html(model_info.get('description') or '')
            creator = None
            m_data = None

            # Fetch full model record so we get the main model description and creator
            if model_id:
                try:
                    m_url = f"https://civitai.com/api/v1/models/{model_id}"
                    m_req = urllib.request.Request(m_url, headers={'User-Agent': USER_AGENT})
                    with urllib.request.urlopen(m_req, timeout=7) as m_resp:
                        m_data = json.loads(m_resp.read().decode('utf-8'))
                        if m_data.get('description'):
                            model_desc = clean_html(m_data.get('description'))
                        creator = (m_data.get('creator') or {}).get('username')
                except Exception:
                    pass

            if model_desc and version_desc and version_desc != model_desc and version_desc not in model_desc:
                cleaned_desc = f"{model_desc}\n\n— Version notes ({data.get('name') or 'version'}) —\n{version_desc}"
            else:
                cleaned_desc = model_desc or version_desc

            trained_words = [str(w).strip() for w in (data.get('trainedWords') or []) if str(w).strip()]
            if not trained_words:
                trained_words = extract_triggers_from_text(cleaned_desc)

            raw_images = data.get('images') or []
            if not raw_images and isinstance(m_data, dict):
                versions = m_data.get('modelVersions') or []
                match = next((v for v in versions if isinstance(v, dict) and v.get('id') == version_id), None)
                if match and match.get('images'):
                    raw_images = match['images']
                elif versions and isinstance(versions[0], dict):
                    raw_images = versions[0].get('images') or []
            media = _extract_civitai_media(raw_images)

            # Extract sample prompt if available
            sample_prompt = next((item['prompt'] for item in media if item.get('prompt')), None)
            if not sample_prompt:
                for img in raw_images:
                    meta = img.get('meta') or {}
                    if meta.get('prompt'):
                        sample_prompt = meta.get('prompt')
                        break

            if model_id and version_id:
                civitai_url = f"https://civitai.com/models/{model_id}?modelVersionId={version_id}"
            elif model_id:
                civitai_url = f"https://civitai.com/models/{model_id}"
            else:
                civitai_url = None

            return {
                'sha256': sha256.lower(),
                'model_id': model_id,
                'version_id': version_id,
                'model_name': model_info.get('name') or data.get('name') or 'Civitai LoRA',
                'version_name': data.get('name') or '',
                'base_model': data.get('baseModel') or '',
                'creator': creator,
                'civitai_url': civitai_url,
                'trained_words': trained_words,
                'description': cleaned_desc,
                'model_description': model_desc,
                'version_description': version_desc,
                'summary': summarize_description(cleaned_desc),
                'media': media,
                'sample_prompt': sample_prompt,
                'source': 'civitai'
            }
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None  # Model not found on Civitai
        return {'error': f"HTTP {e.code}"}
    except Exception as e:
        return {'error': str(e)}


def read_safetensors_metadata(file_path):
    """Read metadata header from a .safetensors file directly."""
    try:
        path = io_path(file_path)
        with path.open('rb') as f:
            raw_size = f.read(8)
            if len(raw_size) != 8:
                return {}
            header_size = struct.unpack('<Q', raw_size)[0]
            if header_size > 50 * 1024 * 1024:  # Protect against corrupted headers
                return {}
            header_bytes = f.read(header_size)
            header = json.loads(header_bytes.decode('utf-8'))
            return header.get('__metadata__', {})
    except Exception:
        return {}


def extract_metadata_info(file_path, sha256):
    """Extract triggers and description from local .safetensors header metadata."""
    meta = read_safetensors_metadata(file_path)
    base_name = os.path.basename(file_path)
    title = meta.get('modelspec.title') or meta.get('ss_output_name') or os.path.splitext(base_name)[0]
    description = meta.get('modelspec.description') or ''

    # Extract trigger words from tag frequency or h3_dop_trigger
    triggers = []
    tag_freq = meta.get('ss_tag_frequency')
    if tag_freq:
        try:
            tf = json.loads(tag_freq) if isinstance(tag_freq, str) else tag_freq
            for d in tf.values():
                if isinstance(d, dict):
                    sorted_tags = sorted(d.items(), key=lambda x: x[1], reverse=True)
                    for tag, count in sorted_tags[:5]:
                        if tag and tag not in triggers:
                            triggers.append(tag)
        except Exception:
            pass

    dop_trig = meta.get('ss_h3_dop_trigger')
    if dop_trig and dop_trig != 'none' and dop_trig not in triggers:
        triggers.append(dop_trig)

    if not triggers and description:
        triggers.extend(extract_triggers_from_text(description))

    # Check training info for context
    training_info = meta.get('training_info')
    if training_info and not description:
        try:
            ti = json.loads(training_info) if isinstance(training_info, str) else training_info
            if isinstance(ti, dict) and 'description' in ti:
                description = str(ti['description'])
        except Exception:
            pass

    return {
        'sha256': sha256.lower(),
        'model_id': None,
        'model_name': title,
        'version_name': title,
        'civitai_url': None,
        'trained_words': triggers,
        'description': clean_html(description),
        'summary': summarize_description(description) or f"LoRA model: {title}",
        'source': 'safetensors'
    }


def get_lora_info(name, folders=None, *, refresh=False):
    """Retrieve full LoRA info (Civitai metadata + URL + triggers + description).

    Looks up in persistent cache first. Upgrades legacy/seeded cache entries that lack
    a Civitai URL, or forces a live re-query when `refresh=True`. Falls back cleanly
    to `.safetensors` metadata if the model is not found on Civitai.
    """
    with _LOCK:
        cache = load_cache()
        by_hash = cache.setdefault('by_hash', {})
        by_name = cache.setdefault('by_name', {})

        existing = None
        if name in by_name and by_name[name] in by_hash:
            existing = by_hash[by_name[name]]

        def _is_complete(entry):
            if not isinstance(entry, dict):
                return False
            src = entry.get('source')
            if src == 'civitai':
                return bool(entry.get('civitai_url')) and isinstance(entry.get('media'), list)
            if src == 'safetensors':
                return True
            return False

        if not refresh and _is_complete(existing):
            return dict(existing, file_name=name)

        # Resolve path and compute SHA256 (cached by file size/mtime in lora-fingerprints.json)
        path = resolve_name(name, folders)
        directory = settings_directory()
        digest = fingerprint(path, directory).lower()

        if digest in by_hash:
            existing = by_hash[digest]
            if not refresh and _is_complete(existing):
                by_name[name] = digest
                save_cache(cache)
                return dict(existing, file_name=name)

        # Query Civitai API by SHA256 hash
        info = fetch_civitai_by_hash(digest)
        if isinstance(info, dict) and not info.get('error'):
            by_hash[digest] = info
            by_name[name] = digest
            save_cache(cache)
            return dict(info, file_name=name)

        # Network/API error: preserve any cached data instead of clobbering it
        if isinstance(info, dict) and info.get('error'):
            fallback = existing if isinstance(existing, dict) else extract_metadata_info(path, digest)
            return dict(fallback, file_name=name, sha256=digest, lookup_error=info['error'])

        # 404 Not found on Civitai: extract from safetensors file metadata (keep seeded description if better)
        local_info = extract_metadata_info(path, digest)
        if isinstance(existing, dict):
            if not local_info.get('description') and existing.get('description'):
                local_info['description'] = existing['description']
                local_info['summary'] = existing.get('summary') or local_info['summary']
            if not local_info.get('trained_words') and existing.get('trained_words'):
                local_info['trained_words'] = existing['trained_words']
        local_info['not_found_on_civitai'] = True
        by_hash[digest] = local_info
        by_name[name] = digest
        save_cache(cache)
        return dict(local_info, file_name=name)


def get_cached_lora_info(name):
    """Instant, non-network cache lookup for a LoRA's Civitai/local info, or None if not cached yet."""
    if not name or not isinstance(name, str):
        return None
    with _LOCK:
        cache = load_cache()
        by_hash = cache.get('by_hash') or {}
        by_name = cache.get('by_name') or {}
        digest = by_name.get(name)
        if not digest:
            norm = name.replace('\\', '/')
            for k, v in by_name.items():
                if k.replace('\\', '/') == norm:
                    digest = v
                    break
        entry = by_hash.get(digest) if digest else None
        if not isinstance(entry, dict):
            return None
        return dict(entry, file_name=name)


_REC_RANGE_RE = re.compile(
    r'(?:recommended(?:\s+starting)?\s+strength|strength(?:\s+range)?|use\s+str(?:ength)?(?:\s+about)?|start\s+at(?:\s+a)?\s+strength\s+of)'
    r'[\s:=~]*([0-9]+(?:\.[0-9]+)?)(?:\s*(?:[-–—~]|to|or)\s*([0-9]+(?:\.[0-9]+)?))?',
    re.I,
)


def merge_civitai_profile(profile, info):
    """Merge cached/fetched Civitai metadata signals into a lora_check profile dict (returns a new dict)."""
    base = dict(profile or {})
    if not isinstance(info, dict):
        return base
    out = dict(base)
    out['civitai_checked'] = True
    if info.get('model_name'):
        out['model_name'] = str(info['model_name'])[:120]
    if info.get('version_name'):
        out['version_name'] = str(info['version_name'])[:120]

    layer_scope = out.get('layer_scope')
    train_modes = list(out.get('train_modes') or [])
    flags = list(out.get('flags') or [])

    title_text = ' '.join(str(info.get(k) or '') for k in ('model_name', 'version_name')).lower()
    vdesc = str(info.get('version_description') or '').lower()
    desc = str(info.get('description') or '').lower()
    full_text = f'{title_text}\n{vdesc}\n{desc}'

    # Detect target task modes from title/version first, then description.
    if not train_modes:
        has_ref_title = bool(re.search(r'\bref2v(?:a)?\b', title_text))
        has_fl_title = bool(re.search(r'\b(?:fl2v(?:a)?|i2v(?:a)?)\b', title_text))
        has_t2v_title = bool(re.search(r'\bt2v(?:a)?\b', title_text))
        has_t2v_only = bool(re.search(r'\bpure\s+t2v\b|\bnot\s+i2v\b|\bt2v\s+only\b', full_text))

        if has_t2v_only:
            train_modes.append('t2v')
        elif has_ref_title and has_fl_title:
            # Dual-release LoRA trained for both FL2VA and Ref2VA works across all modes.
            train_modes.extend(['ref2va', 'i2v', 'fl2va', 't2v'])
        elif has_ref_title:
            train_modes.append('ref2va')
        elif has_fl_title:
            train_modes.extend(['i2v', 'fl2va'])
            if has_t2v_title:
                train_modes.append('t2v')
        elif has_t2v_title:
            train_modes.append('t2v')
        else:
            # Fallback to version description / body when title did not name the mode
            scope_txt = vdesc or desc[:900]
            has_ref = bool(re.search(r'\btrained\s+for\s+[^\n.]{0,30}ref2v(?:a)?\b|\bref2v(?:a)?\s+version\b', scope_txt))
            has_i2v = bool(re.search(r'\b(?:i2v(?:a)?|fl2v(?:a)?)\b', scope_txt))
            has_t2v = bool(re.search(r'\bt2v(?:a)?\b', scope_txt))
            if has_ref and not has_i2v:
                train_modes.append('ref2va')
            elif has_i2v and has_ref:
                train_modes.extend(['i2v', 'fl2va', 'ref2va'])
            elif has_i2v:
                train_modes.extend(['i2v', 'fl2va'])
            elif has_t2v:
                train_modes.append('t2v')

    # Reasoning / VBVR detection
    if re.search(r'\b(?:vbvr|video\s+reasoning)\b', title_text) or re.search(r'\bvbvr\b', vdesc):
        flags.append('reasoning')

    # Static / image-only dataset detection from author notes
    if re.search(r'\bsynthetically?\s+generated\s+images\b|\btrained\s+on\s+(?:about\s+)?\d+\w*\s+(?:synthetic\w*\s+)?images\b|\bpure\s+t2v,\s*not\s+i2v\b', full_text):
        flags.append('static_dataset')

    # Extract recommended strength from version description first, then general description.
    for text_src in (vdesc, desc[:1500]):
        if not text_src:
            continue
        m = _REC_RANGE_RE.search(text_src)
        if m:
            try:
                lo = float(m.group(1))
                hi = float(m.group(2)) if m.group(2) else lo
                if 0.05 <= lo <= 2.5 and 0.05 <= hi <= 2.5:
                    out['recommended_strength'] = [min(lo, hi), max(lo, hi)]
                    break
            except ValueError:
                pass

    out['train_modes'] = list(dict.fromkeys(train_modes))
    out['flags'] = list(dict.fromkeys(flags))
    return out


_LOGO_SPLASH_RE = re.compile(r'\b(?:logo reveal|logos? themselves|cinematic logo|brand logo|intro logo)\b', re.IGNORECASE)
_REF_PREAMBLE_LINE = re.compile(
    r'^(?:'
    r'subject\s+(?:references|definitions)\s*:?'
    r'|<subject\s+\d+>\s+is\b'
    r'|all\s+\w+\s+reference\s+images?\b'
    r'|@\w+.*?(?:facial identity|reference|do not reproduce|influence camera)'
    r'|preserve\s+<subject\s+\d+>'
    r'|the outfit must remain consistent'
    r'|do not reproduce the original backgrounds'
    r'|for the target video,?\s*at\s+\d'
    r')',
    re.IGNORECASE,
)


def _extract_scene_prose(text):
    """Jump past Ref2VA reference/boilerplate headers to the actual action/camera prose."""
    if not isinstance(text, str):
        return ''
    s = text.strip()
    # 1. If a structured H3 section heading exists, jump directly to its content.
    m = re.search(r'(?im)^[ \t]*(?:detailed_description|integrated_multimodal_description)[ \t]*:[ \t]*(?:\[Shot \d+\][ \t]*)?', s)
    if m:
        body = s[m.end():].strip()
        if len(body) >= 24:
            s = body
    else:
        # 2. If timestamped/shot blocks exist after a Subject references preamble, jump to the first block.
        if re.match(r'(?i)^(?:subject\s+(?:references|definitions)|for the target video)', s):
            shot_m = re.search(r'(?m)^[ \t]*(?:\[\d+:\d+(?:-\d+:\d+)?\]|\[Shot \d+\])', s)
            if shot_m:
                s = s[shot_m.start():].strip()
            else:
                kept = [p.strip() for p in re.split(r'\n{2,}', s) if p.strip() and not _REF_PREAMBLE_LINE.search(p.strip())]
                if kept:
                    s = ' '.join(kept)
    # 3. Strip residual leading "For the target video..." or "[Shot 1]" markers.
    s = re.sub(r'(?i)^for the target video[^.\n]*is fully referenced\.?\s*', '', s).strip()
    s = re.sub(r'(?i)^(?:detailed_description|integrated_multimodal_description)\s*:\s*', '', s).strip()
    s = re.sub(r'^\[Shot \d+\]\s*', '', s, flags=re.IGNORECASE).strip()
    return s


def _clean_sample_prompt(text, limit=320):
    if not isinstance(text, str):
        return ''
    extracted = _extract_scene_prose(text)
    cleaned = re.sub(r'https?://\S+', '', extracted)
    cleaned = re.sub(r'[\x00-\x1f\x7f]+', ' ', cleaned)
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    if len(cleaned) > limit:
        cut = cleaned[:limit - 3]
        last_space = cut.rfind(' ')
        if last_space > limit * 0.7:
            cut = cut[:last_space]
        cleaned = cut.rstrip(' ,;') + '...'
    return cleaned


def _collect_sample_prompts(info, max_items=2, limit=320):
    if not isinstance(info, dict):
        return []
    candidates = []
    for item in (info.get('media') or []):
        if isinstance(item, dict) and item.get('prompt'):
            candidates.append(item['prompt'])
    if info.get('sample_prompt'):
        candidates.append(info['sample_prompt'])
    # Prefer real scene prompts over logo-reveal / intro splash clips when real scenes exist.
    non_splash = [c for c in candidates if not _LOGO_SPLASH_RE.search(str(c))]
    ordered = non_splash if non_splash else candidates
    out, seen = [], set()
    for raw in ordered:
        cleaned = _clean_sample_prompt(raw, limit=limit)
        key = cleaned.lower()
        if cleaned and key not in seen:
            seen.add(key)
            out.append(cleaned)
            if len(out) >= max_items:
                break
    return out


def _best_lora_summary(info, max_len=260):
    """Prefer the installed version's notes over generic/legacy model descriptions, without boilerplate."""
    if not isinstance(info, dict):
        return ''
    parts = []
    v_desc = _strip_description_boilerplate(info.get('version_description') or '')
    m_desc = _strip_description_boilerplate(info.get('model_description') or info.get('description') or '')
    if v_desc:
        parts.append(v_desc)
    if m_desc and m_desc not in (v_desc or ''):
        parts.append(m_desc)
    combined = '\n'.join(parts).strip() or _strip_description_boilerplate(info.get('summary') or '')
    if not combined:
        return ''
    if len(combined) <= max_len:
        return combined
    cut = combined[:max_len - 3]
    last_space = cut.rfind(' ')
    if last_space > max_len * 0.7:
        cut = cut[:last_space]
    return cut.rstrip(' ,;') + '...'


def get_active_loras_summary(loras, folders=None):
    """Given a list of LoRA row dicts from FreeVideoLoRAStack (adapters widget),

    returns rich metadata for only those that are currently enabled and have non-zero strength.
    """
    if not isinstance(loras, list):
        return []

    active_rows = []
    for row in loras:
        if not isinstance(row, dict):
            continue
        name = row.get('name')
        if not name or not isinstance(name, str):
            continue
        enabled = row.get('enabled', True)
        strength = row.get('strength', 1.0)
        try:
            strength_num = float(strength)
        except (ValueError, TypeError):
            strength_num = 1.0

        if enabled is not False and strength_num != 0.0:
            active_rows.append({
                'name': name,
                'strength': strength_num
            })

    summaries = []
    for item in active_rows:
        try:
            info = get_lora_info(item['name'], folders=folders)
            samples = _collect_sample_prompts(info)
            clean_summary = _best_lora_summary(info, max_len=260) or info.get('model_name') or item['name']
            summaries.append({
                'name': item['name'],
                'strength': item['strength'],
                'model_name': info.get('model_name') or item['name'],
                'trained_words': info.get('trained_words') or [],
                'description': info.get('description') or '',
                'summary': clean_summary,
                'sample_prompt': samples[0] if samples else '',
                'sample_prompts': samples,
                'source': info.get('source', 'unknown')
            })
        except Exception as e:
            # If a model file is missing or inaccessible, still provide basic entry
            summaries.append({
                'name': item['name'],
                'strength': item['strength'],
                'model_name': item['name'],
                'trained_words': [],
                'description': '',
                'summary': item['name'],
                'sample_prompt': '',
                'sample_prompts': [],
                'source': 'fallback'
            })

    return summaries
