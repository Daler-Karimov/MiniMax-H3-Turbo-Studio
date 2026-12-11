<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="web/assets/freevideo.svg">
    <img alt="MiniMax H3 Turbo Studio (FreeVideo Fork)" src="web/assets/freevideo-light.svg" width="60%">
  </picture>

  <h1>MiniMax H3 Turbo Studio</h1>
  <p>
    Enhanced Studio edition of <a href="https://github.com/FlashML-org/FreeVideo"><b>FreeVideo</b></a> — local MiniMax H3 (<a href="https://openvdn.github.io/">Video DeltaNet / VDN-H3</a>) video &amp; audio generation, timeline editing, smart LoRA tooling, real-time two-pass color grading, and SwarmUI / ComfyUI integration on consumer GPUs (from 8 GB VRAM / 16 GB RAM).
  </p>
</div>

https://github.com/user-attachments/assets/ecda7d0d-7fbe-4e0c-8c29-8f3315bafc15

<p align="center"><a href="https://freevideo-community.pages.dev/#gallery">More clips and the four quality levels side by side in the gallery →</a></p>

---

## What's New Over Upstream FreeVideo

This fork builds on [FlashML-org/FreeVideo](https://github.com/FlashML-org/FreeVideo) and adds a full **Studio** production workflow along with major usability, LoRA, prompt-enhancement, and stability upgrades:

### 1. Unified **Studio** Workspace
- **3-column Studio layout** combining generation settings (left), dual **Main / Preview** video stage (center), tabbed **Media / Adjust** inspector (right), and a multi-track timeline (bottom).
- **Start / End keyframe slots** supporting both images and extracted video frames for `I2V`, `L2V`, `FL2VA`, seamless clip continuations, and gap/bridge transitions.
- **Project-scoped media library**: filter between **All** and **Project** media, inspect full generation metadata via the **Media Info** dialog, and safely delete unwanted generations.
- **Per-project state persistence**: prompts, LoRA stacks, reference assets, seed behavior (`New each run` / `Keep fixed` / `Increment` / `Decrement`), and color presets stay isolated per project and survive ComfyUI restarts.

### 2. Two-Pass Workflow & Real-Time Color Grading
- **Fast preview-first two-pass flow**: generate a quick first-pass preview and upgrade selected clips with **Run second pass** directly from the sidebar or Preview stage.
- **Configurable `Second-pass steps`**: changing `Second-pass steps` (`refine_steps`) in `Advanced` is respected by **Run second pass** without invalidating cached first-pass latents or triggering a full re-run.
- **Stable INT8 online LoRA cache**: refreshed file timestamps are tracked in a sidecar file (`lora-file-stamps.json`) so NTFS metadata churn no longer breaks preview resume (`preview_mismatch`).
- **Non-destructive Real-Time Two-Pass Color Correction**:
  - Project defaults in **Advanced → Two-pass color** with an **Auto** preset (`Brightness`, `Contrast`, `Saturation`, `Gamma`, `Sharpness`, `Blur`) that automatically applies to newly completed and default-tracking two-pass clips.
  - Compact **`Color`** control directly below the video player (both **Main** and **Preview** views) with an **`Auto color`** toggle (automatically unchecks on manual per-clip tweaks, re-checking restores Auto; **`Reset`** zeroes all 6 sliders).
  - Live GPU preview via sRGB SVG filters (`feComponentTransfer`, `feColorMatrix`, `feGaussianBlur`, `feComposite` unsharp mask) with **1-to-1 sRGB parity** baked into MP4 exports.

### 3. Smart LoRA Management & Algorithmic Compatibility Advisor
- **Folder-aware LoRA Picker**: browse nested LoRA directories with instant search, recent chips, and collapsible tree view.
- **Automatic CivitAI & `.safetensors` Lookup**: identifies LoRAs by SHA-256 hash, caches descriptions, trigger words, recommended strengths, sample prompts, and preview media locally, and shows them in the **LoRA Info** modal.
- **Algorithmic LoRA Advisor**: inspects `.safetensors` headers (zero weight loading) plus cached metadata to detect:
  - layer scope (`MLP only`, `Attn only`, `Attn+MLP`) and rank,
  - intended task modes (`T2V`, `I2V / FL2VA`, `Ref2VA`) vs. current generation mode,
  - static-image or promptless (`caption_dropout=1.0`) training flags and `INT8` skipped layers,
  - multi-LoRA attention overlap / stack overload — shown inline as live badges and a pre-generation confirmation modal.

### 4. Cast Library with Per-Character Reference Voice
- Manage reusable characters with reference images **and optional per-character reference audio/voice clips**.
- Mention characters with `@Name` in prompts to automatically attach their `<Subject N>`, `<Picture N>`, and `<Audio N>` references.

### 5. Local GGUF Prompt Enhancer (VLM)
- Supports local `llama.cpp` GGUF vision/text models under `models/prompt-vlm/` with automatic `mmproj` matching and family-aware prompt formatting (ChatML and native templates).
- Context-aware rewriting for **image references**, **active LoRAs** (triggers and non-conflicting phrasing), **connected Cast characters**, and **video continuation** (automatically feeds the previous clip's last frame and prior prompt for seamless single-take continuations).

### 6. SwarmUI Integration, Portable Caching & Stability Fixes
- **SwarmUI & ComfyUI sync**: automatic synchronization of generated videos and previews between FreeVideo outputs, SwarmUI History, and ComfyUI Assets, plus SwarmUI image-generation backend support.
- **Portable Windows launchers & cache maintenance**:
  - `Start_SwarmUI.bat` and `Start_ComfyUI_Directly.bat` isolate all Hugging Face / PyTorch / Triton / pip / temp caches inside the project directory.
  - `Clean_Cache.bat` (`scripts/clean_cache.ps1`) prunes stale temp/LoRA caches and orphaned uploads while protecting every file referenced by saved projects and active two-pass previews.
- **Encoder & server reliability**: BF16 vision tower execution, improved ViT VRAM reservation and offloading OOM protection, safe CUDA async error recovery, and aiohttp route deduplication for reverse proxies (e.g. SwarmUI `/ComfyBackendDirect`).

---

## Core Engine Capabilities (Inherited from FreeVideo)

Powered by [OpenVDN](https://github.com/OpenVDN)'s 8-step [VDN-H3](https://huggingface.co/OpenVDN/vdn-minimax-h3) model and [Video DeltaNet](https://openvdn.github.io/) hybrid attention:

- **Hardware-adaptive execution**: automatically selects INT8 / FP8 precision and probes compatible attention kernels for your GPU.
- **Low-memory inference**: weight streaming, asynchronous prefetching, and chunked computation enable MiniMax H3 video+audio generation starting from **8 GB VRAM and 16 GB RAM**.
- **Multimodal inputs**: text prompts, first/last frames, image/video/audio references, and community MiniMax H3 LoRAs ([LoRA guide](docs/LoRA.md)).
- **Workflow metadata in MP4**: drag generated videos back into ComfyUI to recover their prompt, seed, and settings.

---

## Getting Started

### Option 1 — ComfyUI Custom Node (Windows / Linux / macOS)

Clone directly into ComfyUI's `custom_nodes` directory:

```bash
cd ComfyUI/custom_nodes
git clone https://github.com/Daler-Karimov/MiniMax-H3-Turbo-Studio.git FreeVideo
```

Restart ComfyUI, open **Workflow → Browse Templates → FreeVideo → FreeVideo-All-in-One**, and finish model/environment setup inside FreeVideo **Settings**.

### Option 2 — Portable SwarmUI / ComfyUI Bundle (Windows)

See [README_START.md](README_START.md) for portable directory layout and one-click launchers:
- **`Start_SwarmUI.bat`** — launches SwarmUI (`http://localhost:7801`) with isolated project caches and automatic startup cache cleanup.
- **`Start_ComfyUI_Directly.bat`** — launches ComfyUI directly (`http://127.0.0.1:8188`).
- **`Clean_Cache.bat`** — cleans temporary files and stale merged LoRA caches safely (`-DryRun` supported).

### Option 3 — Linux Terminal / Server Setup

```bash
git clone https://github.com/Daler-Karimov/MiniMax-H3-Turbo-Studio.git FreeVideo && cd FreeVideo
./setup.sh
```

See the [Linux guide](docs/Linux.md) and [Mac guide](docs/Mac.md) for platform-specific instructions.

### Optional: Local GGUF Prompt Enhancer

Place any compatible GGUF LLM (and matching `*mmproj*.gguf` for vision grounding) into `models/prompt-vlm/` and `llama.cpp` binaries (`llama-cli` / `llama-mtmd-cli` / `llama-completion`) into `bin/` or `PATH`. FreeVideo detects them automatically with no extra configuration.

---

## Documentation

- [Portable Setup & Launch Guide](README_START.md)
- [FreeVideo Adaptive Execution Planner](docs/execution-planning.md)
- [MiniMax H3 LoRA Examples](docs/LoRA.md)
- [Community Results](docs/community-results.md)

---

## Upstream & Acknowledgments

This project is a fork of [**FlashML-org/FreeVideo**](https://github.com/FlashML-org/FreeVideo). Full credit for the core VDN-H3 inference engine, adaptive execution planner, and ComfyUI integration goes to the original FreeVideo & OpenVDN teams:

- [OpenVDN / Video DeltaNet (VDN-H3)](https://github.com/OpenVDN/vdn-minimax-h3)
- [MiniMax H3](https://huggingface.co/MiniMaxAI/MiniMax-H3)
- [ComfyUI](https://github.com/Comfy-Org/ComfyUI), [SwarmUI](https://github.com/mcmonkeyprojects/SwarmUI), [Diffusers](https://github.com/huggingface/diffusers), [SageAttention](https://github.com/thu-ml/SageAttention), [llama.cpp](https://github.com/ggml-org/llama.cpp), the [MiniMax H3 latent upscaler](https://huggingface.co/LBH-123-AI/Minimax_h3_latent_Upscaler), and the [H3 text encoder for ComfyUI](https://huggingface.co/t8star/Vdn-Minimax-H3-Comfy).

### Citation

If you use VDN-H3 / FreeVideo in research, please cite the [Video DeltaNet paper](https://arxiv.org/abs/2609.20744):

```bibtex
@article{xi2026videodeltanet,
  title={Video DeltaNet: A Video-Native Hybrid Attention for Livestream Video Generation},
  author={Xi, Haocheng and Xie, Yiming and Zhao, Hexu and Zhang, Yiwen and Liu, Michael and Creavin, Thomas and Keutzer, Kurt and Li, Xiuyu and Lv, Zhaoyang and Xu, Chenfeng and Feng, Haiwen},
  journal={arXiv preprint arXiv:2609.20744},
  year={2026}
}
```

---

## License

The code is released under the [Apache License 2.0](LICENSE). Model weights are governed by their respective upstream licenses, including the [MiniMax H3 Community License](https://huggingface.co/OpenVDN/vdn-minimax-h3-edge/blob/main/LICENSE).
