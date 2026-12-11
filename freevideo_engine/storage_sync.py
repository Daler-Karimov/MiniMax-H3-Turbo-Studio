import os
import shutil
import logging
import datetime
import subprocess
from pathlib import Path

logger = logging.getLogger('FreeVideo.StorageSync')

def find_swarm_video_base(output_root):
    """Locate SwarmUI/Output/local/Video based on ComfyUI's output directory."""
    root = Path(output_root).resolve()
    # Typical path: C:/.../FreeVideo/SwarmUI/dlbackend/comfy/ComfyUI/output
    for parent in [root, *root.parents]:
        swarm_output = parent / 'SwarmUI' / 'Output' / 'local' / 'Video'
        if swarm_output.is_dir():
            return swarm_output
        if parent.name.lower() == 'swarmui':
            cand = parent / 'Output' / 'local' / 'Video'
            cand.mkdir(parents=True, exist_ok=True)
            return cand
    # Fallback to direct relative check from FreeVideo repo root
    cand = root.parent.parent.parent.parent / 'Output' / 'local' / 'Video'
    cand.mkdir(parents=True, exist_ok=True)
    return cand

def _clean_snippet(text, max_len=30):
    clean = "".join(c for c in text[:max_len] if c.isalnum() or c in (' ', '_', '-')).strip().replace(' ', '_')
    return f"-{clean}" if clean else ""

def _generate_webp_preview(mp4_path, webp_path):
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg or webp_path.is_file():
        return
    try:
        cmd = [
            ffmpeg, '-y', '-i', str(mp4_path),
            '-vcodec', 'libwebp',
            '-filter:v', 'fps=fps=6,scale=-1:128',
            '-lossless', '0',
            '-compression_level', '2',
            '-q:v', '60',
            '-loop', '0',
            '-preset', 'picture',
            '-an',
            '-t', '5',
            str(webp_path)
        ]
        subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
    except Exception as err:
        logger.debug("Failed to generate animated webp preview: %s", err)

def sync_new_video(output_mp4, output_root):
    """Sync newly generated video to SwarmUI History and ComfyUI Assets."""
    try:
        mp4 = Path(output_mp4).resolve()
        if not mp4.is_file():
            return

        date_str = mp4.parent.parent.name
        uuid_str = mp4.parent.name
        hash_prefix = uuid_str[:8]

        swarm_base = find_swarm_video_base(output_root)
        target_date_dir = swarm_base / date_str
        target_date_dir.mkdir(parents=True, exist_ok=True)

        prompt_snippet = ""
        prompt_file = mp4.parent / 'prompt.txt'
        if prompt_file.is_file():
            try:
                prompt_snippet = _clean_snippet(prompt_file.read_text(encoding='utf-8').strip())
            except Exception:
                pass

        mtime = mp4.stat().st_mtime
        dt = datetime.datetime.fromtimestamp(mtime)
        time_str = dt.strftime('%H%M%S')

        target_name = f"{time_str}_{hash_prefix}{prompt_snippet}.mp4"
        target_path = target_date_dir / target_name

        if not target_path.is_file():
            shutil.copy2(mp4, target_path)
            logger.info("Synced video to SwarmUI History: %s", target_path.name)

        # Copy or create previews
        thumb_jpg = mp4.parent / 'video.thumbnail.jpg'
        preview_jpg = target_path.with_suffix('.swarmpreview.jpg')
        if thumb_jpg.is_file() and not preview_jpg.is_file():
            shutil.copy2(thumb_jpg, preview_jpg)

        preview_webp = target_path.with_suffix('.swarmpreview.webp')
        if not preview_webp.is_file():
            _generate_webp_preview(target_path, preview_webp)

        # Notify ComfyUI Asset Manager and Clients if present
        try:
            from server import PromptServer
            server = PromptServer.instance
            if server:
                if getattr(server, 'asset_manager', None) and server.asset_manager.enabled:
                    server.asset_manager.queue_output_scan()
                server.send_sync('freevideo_storage_sync', {
                    'action': 'created',
                    'video': f"{date_str}/{uuid_str}/video.mp4",
                    'id': f"{date_str}/{uuid_str}",
                    'timestamp': datetime.datetime.now().isoformat()
                })
        except Exception:
            pass

    except Exception as err:
        logger.warning("Error syncing new video to SwarmUI/Assets: %s", err)

def sync_deleted_video(output_root, identity):
    """Remove matching video and previews from SwarmUI History and ComfyUI Assets."""
    try:
        parts = identity.strip('/').split('/')
        if len(parts) < 2:
            return
        date_str, uuid_str = parts[0], parts[1]
        hash_prefix = uuid_str[:8]

        swarm_base = find_swarm_video_base(output_root)
        target_date_dir = swarm_base / date_str
        if target_date_dir.is_dir():
            for f in list(target_date_dir.glob(f"*{hash_prefix}*")):
                try:
                    f.unlink()
                    logger.info("Deleted synced file from SwarmUI History: %s", f.name)
                except Exception as e:
                    logger.debug("Could not delete %s: %s", f, e)

        # Trigger ComfyUI asset scan and notify clients
        try:
            from server import PromptServer
            server = PromptServer.instance
            if server:
                if getattr(server, 'asset_manager', None) and server.asset_manager.enabled:
                    server.asset_manager.queue_output_scan()
                server.send_sync('freevideo_storage_sync', {
                    'action': 'deleted',
                    'id': identity,
                    'timestamp': datetime.datetime.now().isoformat()
                })
        except Exception:
            pass

    except Exception as err:
        logger.warning("Error syncing video deletion to SwarmUI/Assets: %s", err)

def sync_all_existing(output_root):
    """Perform a full synchronization across FreeVideo output, SwarmUI History, and ComfyUI Assets."""
    try:
        root = Path(output_root).resolve() / 'FreeVideo'
        swarm_base = find_swarm_video_base(output_root)
        if not root.is_dir():
            return

        # 1. Gather all active FreeVideo mp4s
        active_creations = {}
        for mp4 in root.glob('*/*/video.mp4'):
            if '.deleted' in mp4.parts or '.result-cache' in mp4.parts:
                continue
            date_str = mp4.parent.parent.name
            uuid_str = mp4.parent.name
            hash_prefix = uuid_str[:8]
            active_creations[hash_prefix] = mp4
            # Ensure it is in SwarmUI
            target_date_dir = swarm_base / date_str
            target_date_dir.mkdir(parents=True, exist_ok=True)
            existing_matches = list(target_date_dir.glob(f"*{hash_prefix}*.mp4"))
            if not existing_matches:
                sync_new_video(mp4, output_root)
            else:
                # Ensure previews exist for existing match
                for match in existing_matches:
                    p_jpg = match.with_suffix('.swarmpreview.jpg')
                    thumb = mp4.parent / 'video.thumbnail.jpg'
                    if not p_jpg.is_file() and thumb.is_file():
                        shutil.copy2(thumb, p_jpg)
                    p_webp = match.with_suffix('.swarmpreview.webp')
                    if not p_webp.is_file():
                        _generate_webp_preview(match, p_webp)

        # 2. Clean up any orphaned videos in SwarmUI History that were deleted from FreeVideo
        if swarm_base.is_dir():
            for mp4 in swarm_base.glob('*/*.mp4'):
                # Format: {time}_{hash_prefix}{prompt}.mp4
                base_name = mp4.stem
                parts = base_name.split('_')
                if len(parts) >= 2:
                    h = parts[1][:8]
                    if len(h) == 8 and h.isalnum() and h not in active_creations:
                        # File was deleted from FreeVideo! Clean from SwarmUI History
                        logger.info("Cleaning orphaned video from SwarmUI History: %s", mp4.name)
                        for related in mp4.parent.glob(f"*{h}*"):
                            try:
                                related.unlink()
                            except Exception:
                                pass

        # 3. Request ComfyUI Asset scan
        try:
            from server import PromptServer
            server = PromptServer.instance
            if server and getattr(server, 'asset_manager', None) and server.asset_manager.enabled:
                server.asset_manager.queue_output_scan()
        except Exception:
            pass

    except Exception as err:
        logger.warning("Error in sync_all_existing: %s", err)
