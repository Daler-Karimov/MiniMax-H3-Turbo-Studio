# MiniMax H3 Turbo Studio — Portable Setup & Launch Guide

This setup runs **FreeVideo** (MiniMax H3 / VDN video & audio generation with Studio timeline editor) together with **SwarmUI** and **ComfyUI** in a single self-contained project directory.

---

## Portable Cache & File Isolation

All caches, temporary files, and downloads are isolated inside the project root (`<PROJECT_ROOT>`):

- **Hugging Face cache:** `<PROJECT_ROOT>\cache\huggingface`
- **PyTorch cache:** `<PROJECT_ROOT>\cache\torch`
- **Triton cache:** `<PROJECT_ROOT>\cache\triton`
- **ModelScope cache:** `<PROJECT_ROOT>\cache\modelscope`
- **pip / uv cache:** `<PROJECT_ROOT>\cache\pip`, `<PROJECT_ROOT>\cache\uv`
- **Temporary files (`TEMP`/`TMP`):** `<PROJECT_ROOT>\tmp`
- **Outputs:** `<PROJECT_ROOT>\output` and `SwarmUI\Output`
- **Models:** `<PROJECT_ROOT>\models` and `SwarmUI\dlbackend\comfy\ComfyUI\models`

---

## Launch via SwarmUI

Run **`Start_SwarmUI.bat`** from the project root:

1. Safe startup cache cleanup runs automatically (`scripts\clean_cache.ps1 -Startup`).
2. SwarmUI starts with the ComfyUI backend and opens **`http://localhost:7801`** once ready.
3. Open the **Comfy Workflow** tab and select **`FreeVideo-All-in-One`** (or switch directly to **Studio** mode from the FreeVideo toolbar).

---

## Direct ComfyUI Launch

To open the standalone ComfyUI node graph and FreeVideo Studio interface directly:

- Run **`Start_ComfyUI_Directly.bat`** (opens at **`http://127.0.0.1:8188`**).

---

## Cache Cleanup

Run **`Clean_Cache.bat`** (or `scripts\clean_cache.ps1 -DryRun` to preview) to clean temporary files, stale merged LoRA caches (`vdn-online-lora-*`), and unreferenced uploaded inputs without touching active projects or pending two-pass previews.
