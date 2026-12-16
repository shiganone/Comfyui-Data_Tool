# ComfyUI Data Tool

[简体中文](#comfyui-data-tool) | [English](#english)

这是一套为 ComfyUI 设计的用于常用数据处理的工具节点。

每个节点右上角均有“❓”按钮。点击即可展开详细的说明面板，解答各参数的功能。

启动时会自动安装 `blosc` 和 `zstandard` 这两个压缩算法包。会优先从准备好的离线包 `wheel` 文件夹寻找对应 Python 版本安装，如果没有对应版本则自动联网下载安装。建议环境中安装 `opencv-python` (`cv2`) 以获得更快的姿态渲染速度，未安装时将自动降级为纯 Numpy 模式运行。

---

## 📂 节点功能目录

### 1. 通用批次操作 (Data Any)
*   **✂️ 批次截取**：从图像、遮罩、Latent（支持同步截取 `noise_mask`）、2D Keypoint 或 3D NLF 骨骼数据中，提取出指定范围的帧或片段。
*   **💉 批次替换**：将一个数据批次中的指定片段，替换为另一组同类型的批次数据（支持图像、遮罩、Latent 及骨骼数据）。
*   **🔗 批次组合**：动态增减输入接口，将多个相同类型的图像、遮罩、Latent 或骨骼批次合并拼接成一个完整的批次。
*   **🎞️ 批次帧率转换**：对图像、遮罩、Latent 或骨骼等任意时序批次，按目标帧率进行抽帧或补帧重采样。
*   **📦 容器内容提取**：从列表、元组或字典等容器中，根据索引或键名提取对应元素，并支持在节点面板预览字典的全部可用键名。
*   **📦 容器内容写入**：向列表、元组或字典容器的指定索引或键名写入新数据，输出更新后的容器并预览字典全部键名。

### 2. 姿态与骨骼处理 (Data Pose)
*   **📐 关键点分辨率重映射**：对 2D 骨骼分辨率进行缩放，支持拉伸、自适应、裁切、九宫格对齐、平移微调及相对/绝对坐标输出。
*   **🎯 关键点置信度修改器**：通过文本框快捷指令，批量修改指定帧范围与关键点的置信度，或直接物理删除指定关键点。
*   **✋ 手部关键点过滤器**：根据与手腕根节点的距离阈值，自动过滤并清除超出范围的手部噪点。
*   **🦶 SDPose转ViTPose脚部**：将 SDPose 的三点脚格式转换为 ViTPose 的单点脚格式。
*   **🧭 获取NLF骨骼朝向**：从 3D NLF 骨骼数据中提取出胸腔和骨盆的旋转朝向角度数据。
*   **🧭 NLF朝向解析器**：将骨骼旋转角度解析为易读的方向标签（支持 26 个空间方向，并自动单帧去重）。
*   **🧭 朝向修改器**：批量替换解析出的朝向标签（例如将 R 改为 L），并自动进行单帧去重。
*   **🎨 通用型pose渲染**：放开面部与脚部点位数量限制，在画布或背景图上渲染各类格式的 2D 骨骼，支持输出图像与背景遮罩。
*   **✏️ 通用型pose编辑**：功能完善的多格式 2D 骨骼编辑器，支持多图层背景参考、框选变换、层级树管理以及 3D 手部捏形与预设模板管理。

### 3. 数据保存与加载 (Data Save Load)
*   **💾 保存 / 📂 加载 NLF Pose**：3D NLF 骨骼序列的 JSON 格式保存与按帧范围切片加载。
*   **💾 保存 / 📂 加载 Keypoints**：2D 骨骼序列的 JSON 格式保存与按帧范围切片加载。
*   **💾 保存 / 📂 加载遮罩 (二进制张量)**：遮罩数据的高压离线保存、高速读取与按帧切片加载。
*   **💾 保存 / 📂 加载图像 (二进制张量)**：图像数据的高压离线保存、高速读取与按帧切片加载。
*   **💾 保存 / 📂 加载 Latent (二进制张量)**：Latent 潜空间的高压离线保存与按帧切片加载（可完整保留 `noise_mask` 等附加数据）。

### 4. 通用张量操作 (Data Tensor)
*   **✂️ 张量截取**：从纯张量或直连 Latent 的指定维度中截取数据片段（支持拆分为列表输出）。
*   **💉 张量替换**：在纯张量或直连 Latent 的指定维度上，用新的张量或张量列表数据进行覆盖替换。
*   **🗂️ 张量折叠**：对纯张量或直连 Latent 按固定长度进行切分、重塑和升维（支持交织或顺序排列及列表输出）。
*   **🔗 张量组合**：动态增减输入接口，在指定维度上将多个张量或 Latent 拼接合并，并严格校验其余维度的形状一致性。
*   **🔁 张量复制**：在指定维度上将输入张量或 Latent 复制拼接指定次数（复制次数为 0 时安全输出空张量）。
*   **🧮 张量维度长度**：获取输入张量在指定维度上的具体长度数值，并在面板实时预览完整形状。
*   **🎨 遮罩绘制颜色**：为输入遮罩赋予自定义色彩，支持自定义背景图像及叠加多层附加遮罩。

### 5. ComfyUI 专用数据操作 (Data Comfy)
*   **🔍 条件字典提取**：从 ComfyUI 的条件（黄线）中根据键名提取底层字典数据。
*   **✍️ 条件字典写入**：修改或写入数据到 ComfyUI 的条件（黄线）内部字典中。
*   **🔄 张量/Latent 转换器**：在纯张量和 Latent 潜空间格式之间快速互转，支持压入或分离 `noise_mask` 遮罩。

---

## 🛠️ 安装方法

将本仓库下载并放置到您的 `ComfyUI/custom_nodes/` 目录下，或者在 `custom_nodes` 目录下使用终端运行：
```bash
git clone https://github.com/shiganone/Comfyui-Data_Tool.git
```

---
---

# English

[简体中文](#comfyui-data-tool) | [English](#english)

A suite of utility nodes designed for common data processing in ComfyUI.

Each node features a "❓" button in the top right corner. Click it to expand a detailed help panel explaining the functions of each parameter.

Automatically installs the `blosc` and `zstandard` compression packages on startup. It prioritizes local wheel files in the `wheel` folder matching your Python version. If no matching version is found, it will automatically download and install from the network. Installing `opencv-python` (`cv2`) is recommended for faster pose rendering; otherwise, it automatically falls back to pure Numpy mode.

---

## 📂 Node Directory

### 1. Batch Data Manipulation (Data Any)
*   **✂️ Batch Data Extractor**: Extract specific ranges of frames or segments from image, mask, latent (with `noise_mask` support), 2D keypoint, or 3D NLF pose batches.
*   **💉 Batch Replacer**: Overwrite a portion of a data batch with another batch of the same type (supports images, masks, latents, and skeletons).
*   **🔗 Batch Combiner**: Dynamically add ports to merge and concatenate multiple batches of images, masks, latents, or skeletons into one complete batch.
*   **🎞️ Batch FrameRate Converter**: Resample frames by extracting or duplicating to change the framerate of any sequence batch (images, masks, latents, skeletons, etc.).
*   **📦 Container Element Extractor**: Extract elements from a list, tuple, or dictionary container by index or key name, with live dictionary key preview on the node.
*   **📦 Container Element Writer**: Write new data into a list, tuple, or dictionary container at a specified index or key name, outputting the updated container with key preview.

### 2. Pose & Skeleton Processing (Data Pose)
*   **📐 Rescale 2D Keypoints**: Scale 2D skeleton resolution, supporting stretch, fit, crop, grid alignment, translation offsets, and relative/absolute coordinate output.
*   **🎯 Keypoint Confidence Modifier**: Batch modify confidence scores or physically delete target keypoints across a frame range using shortcut text commands.
*   **✋ Keypoint Hand Filter**: Automatically filter and zero out hand noise exceeding a distance threshold from the wrist root.
*   **🦶 SDPose To ViTPose Foot**: Convert SDPose 3-point feet format to ViTPose 1-point feet format.
*   **🧭 Get NLF Pose Orientation**: Extract chest and pelvis rotation orientation angles from 3D NLF skeleton data.
*   **🧭 NLF Orientation Parser**: Parse skeleton rotation angles into readable direction labels (up to 26 spatial directions with automatic intra-frame deduplication).
*   **🧭 Direction Modifier**: Batch replace parsed direction labels (e.g., replace R with L) with automatic intra-frame deduplication.
*   **🎨 Universal Pose Renderer**: Remove limits on face and foot keypoint counts, rendering various 2D keypoint formats on a canvas or background image with both image and mask outputs.
*   **✏️ Universal Pose Editor**: A full-featured 2D keypoint editor supporting multi-layer reference backgrounds, box-select transforms, keypoint hierarchy tree, and 3D hand customization with preset management.

### 3. Data Saving & Loading (Data Save Load)
*   **💾 Save / 📂 Load NLF Pose**: Save and slice-load 3D NLF skeleton sequences in standard JSON format.
*   **💾 Save / 📂 Load Keypoints**: Save and slice-load 2D skeleton sequences in standard JSON format.
*   **💾 Save / 📂 Load Mask (Bin Tensor)**: High-compression offline saving, fast loading, and frame-range slicing of mask data.
*   **💾 Save / 📂 Load Image (Bin Tensor)**: High-compression offline saving, fast loading, and frame-range slicing of image data.
*   **💾 Save / 📂 Load Latent (Bin Tensor)**: High-compression offline saving and frame-range slicing of latent data (fully preserving attributes like `noise_mask`).

### 4. Tensor Manipulations (Data Tensor)
*   **✂️ Tensor Extractor**: Extract sliced data from raw tensors or direct latent inputs along a specific dimension (supports output as list).
*   **💉 Tensor Replacer**: Overwrite raw tensor or direct latent data along a specific dimension with a replacement tensor or tensor list.
*   **🗂️ Tensor Folder**: Split, reshape, and increase the dimensionality of raw tensors or direct latent inputs (supports interleaved/sequential order and list output).
*   **🔗 Tensor Combiner**: Dynamically add ports to concatenate multiple tensors or latents along a specified dimension, strictly verifying shape consistency.
*   **🔁 Tensor Repeater**: Repeat and concatenate a tensor or latent along a specified dimension (safely outputs an empty tensor when repeats is 0).
*   **🧮 Tensor Dimension Length**: Get the length of an input tensor along a specified dimension and preview its full shape in real time.
*   **🎨 Mask Draw Color**: Apply custom colors to input masks on a solid color or custom background image, supporting layered extra masks.

### 5. ComfyUI Specific Operations (Data Comfy)
*   **🔍 Conditioning Getter**: Extract underlying dictionary data from ComfyUI conditioning (yellow line) by key name.
*   **✍️ Conditioning Setter**: Modify or write data into the internal dictionary of ComfyUI conditioning (yellow line).
*   **🔄 Tensor/Latent Converter**: Fast conversion between pure Tensor and Latent formats, supporting packing or extracting `noise_mask`.

---

## 🛠️ Installation

Download and place this repository into your `ComfyUI/custom_nodes/` directory, or run the following command in the `custom_nodes` directory:
```bash
git clone https://github.com/shiganone/Comfyui-Data_Tool.git
```