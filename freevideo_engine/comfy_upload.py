"""Stream browser media to ComfyUI input without buffering a clip in RAM."""
import asyncio
import json
import os
from pathlib import Path, PureWindowsPath
import re
import shutil
import uuid

from .comfy_assets import media_kind

MAX_BYTES = 2 * 1024 ** 3
CHUNK_BYTES = 256 * 1024


class UploadError(ValueError):
    def __init__(self, message, code):
        super().__init__(message)
        self.code = code


async def receive(reader, input_directory):
    part = await reader.next()
    if part is None or part.name != 'file' or not part.filename:
        raise UploadError('Choose a media file', 'unsupported')
    name = PureWindowsPath(part.filename).name
    if not name or name in ('.', '..') or any(c in name for c in ('/', '\\', ':', '\x00')):
        raise UploadError('Invalid media filename', 'invalid')
    try:
        media_kind(name)
    except ValueError as error:
        raise UploadError(str(error), 'unsupported') from error
    base = Path(input_directory).resolve()
    folder = base / 'freevideo' / uuid.uuid4().hex
    folder.resolve().relative_to(base)
    folder.mkdir(parents=True, exist_ok=False)
    # An upload that fails or is interrupted leaves nothing behind.
    try:
        temporary = folder / (name + '.partial')
        destination = folder / name
        size = 0
        with temporary.open('xb') as output:
            while True:
                chunk = await part.read_chunk(size=CHUNK_BYTES)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_BYTES:
                    raise UploadError('Media file exceeds 2 GiB; trim the clip before uploading', 'too_large')
                output.write(chunk)
        if size == 0:
            raise UploadError('Media file is empty', 'empty')
        if await reader.next() is not None:
            raise UploadError('Upload one media file at a time', 'multiple')
        from .file_ops import publish
        publish(temporary, destination)
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return {'file': destination.relative_to(base).as_posix(), 'bytes': size}


_SKIPPED_LORA_EXT = re.compile(r'\.(?:ckpt|pt|pth|bin|sft)$', re.IGNORECASE)


def list_lora_catalog(folders):
    """Return available .safetensors LoRA names plus all created subfolders (including empty ones)."""
    listed = folders.get_filename_list('loras') or []
    files = [name for name in listed if isinstance(name, str) and name.lower().endswith('.safetensors')]
    skipped = sum(1 for name in listed if isinstance(name, str) and _SKIPPED_LORA_EXT.search(name))
    folder_set = set()
    # Include ancestor folders of every listed file (covers symlinked directories too).
    for name in files:
        parts = name.replace('\\', '/').split('/')
        for i in range(1, len(parts)):
            folder = '/'.join(parts[:i])
            if folder:
                folder_set.add(folder)
    # Also walk configured LoRA roots so newly created empty folders appear right away.
    get_paths = getattr(folders, 'get_folder_paths', None)
    roots = get_paths('loras') if callable(get_paths) else ()
    for root in roots or ():
        root_path = Path(root)
        if not root_path.is_dir():
            continue
        try:
            for dirpath, dirnames, _ in os.walk(root_path, followlinks=False):
                dirnames[:] = [d for d in dirnames if d and not d.startswith('.') and d != '__pycache__']
                for d in dirnames:
                    rel = Path(dirpath, d).relative_to(root_path).as_posix()
                    if rel and rel != '.':
                        folder_set.add(rel)
        except OSError:
            continue
    return {
        'files': files,
        'folders': sorted(folder_set, key=lambda s: s.casefold()),
        'skipped': skipped,
    }


def register():
    from aiohttp import web
    import folder_paths
    from server import PromptServer
    server = PromptServer.instance
    if server is None or getattr(server, '_freevideo_upload_registered', False):
        return

    @server.routes.post('/freevideo/media/upload')
    async def upload(request):
        try:
            result = await receive(await request.multipart(), folder_paths.get_input_directory())
        except (OSError, ValueError) as error:
            return web.json_response({'error': str(error), 'code': getattr(error, 'code', 'failed')}, status=400)
        return web.json_response(result)

    from .lora_triggers import get_trigger, set_trigger

    @server.routes.get('/freevideo/lora/triggers')
    async def lora_triggers(request):
        try:
            result = await asyncio.to_thread(get_trigger, request.query.get('name'), folders=folder_paths)
        except (OSError, ValueError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    @server.routes.post('/freevideo/lora/triggers')
    async def save_lora_triggers(request):
        try:
            value = await request.json()
            if not isinstance(value, dict):
                raise ValueError('A JSON object is required')
            result = await asyncio.to_thread(set_trigger, value.get('name'), value.get('words'),
                                             folders=folder_paths)
        except (OSError, ValueError, TypeError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    @server.routes.get('/freevideo/lora/check')
    async def lora_check(request):
        from .comfy_assets import resolve_loras
        from .lora_check import check_installed_file
        from .lora_civitai import get_cached_lora_info, get_lora_info, merge_civitai_profile
        try:
            name = request.query.get('name')
            with_civitai = request.query.get('civitai') in ('1', 'true', 'yes')
            resolved = resolve_loras(json.dumps([dict(name=name)]), folder_paths.get_filename_list('loras'),
                                     lambda n: folder_paths.get_full_path_or_raise('loras', n))[0]
            path = resolved['path']
            canonical_name = resolved.get('name') or name
            result = await asyncio.to_thread(check_installed_file, path)
            if isinstance(result, dict) and result.get('usable') is not False:
                info = await asyncio.to_thread(get_lora_info, canonical_name) if with_civitai else await asyncio.to_thread(get_cached_lora_info, canonical_name)
                if info is not None:
                    result = dict(result, profile=merge_civitai_profile(result.get('profile'), info))
        except (OSError, ValueError, TypeError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    @server.routes.get('/freevideo/lora/info')
    async def lora_info(request):
        from .lora_civitai import get_lora_info
        try:
            name = request.query.get('name')
            if not name:
                return web.json_response({'error': 'name parameter required'}, status=400)
            refresh = str(request.query.get('refresh', '')).lower() in ('1', 'true', 'yes')
            result = await asyncio.to_thread(get_lora_info, name, folders=folder_paths, refresh=refresh)
        except (OSError, ValueError, TypeError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    @server.routes.get('/freevideo/lora/folders')
    async def lora_folders(request):
        try:
            result = await asyncio.to_thread(list_lora_catalog, folder_paths)
        except (OSError, ValueError, TypeError) as error:
            return web.json_response({'error': str(error)}, status=400)
        return web.json_response(result, headers={'Cache-Control': 'no-store'})

    server._freevideo_upload_registered = True
