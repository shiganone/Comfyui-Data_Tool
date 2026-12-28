import os
import re
import json
import numpy as np
import torch
import folder_paths
import comfy.model_management as mm
import pickle
import server
from comfy_api.latest import io
from ..utils import get_file_list, make_serializable, get_new_file_path, calculate_slice_indices, write_file_atomic

offload_device = mm.unet_offload_device()

_WIN_ABS_PATTERN = re.compile(r"^[a-zA-Z]:([\\/]|$)")


def _is_abs_or_drive_path(path_str: str) -> bool:
    if os.path.isabs(path_str):
        return True
    if _WIN_ABS_PATTERN.match(path_str):
        return True
    if path_str.startswith("\\\\"):
        return True
    return False


def _resolve_bin_tensor_manual_path(manual_path: str) -> str:
    raw = str(manual_path).strip()
    if (raw.startswith('"') and raw.endswith('"')) or (raw.startswith("'") and raw.endswith("'")):
        raw = raw[1:-1].strip()

    if not raw:
        raise ValueError("手动路径为空。")

    if _is_abs_or_drive_path(raw):
        candidate = os.path.abspath(raw)
    else:
        norm = raw.replace("\\", "/").strip()
        lower = norm.lower()
        if lower == "output" or lower.startswith("output/"):
            base_dir = os.path.abspath(folder_paths.get_output_directory())
            sub = norm[6:].lstrip("/")
        elif lower == "input" or lower.startswith("input/"):
            base_dir = os.path.abspath(folder_paths.get_input_directory())
            sub = norm[5:].lstrip("/")
        else:
            raise ValueError(f"路径地址不合法: '{raw}'。必须为带盘符的绝对路径，或以 output/ 、input/ 开头。")

        if not sub:
            raise ValueError(f"手动路径仅支持加载单个文件，不能直接指向根目录 '{norm}'。")

        sub_parts = [p for p in sub.split("/") if p]
        candidate = os.path.abspath(os.path.join(base_dir, *sub_parts))

    if candidate.lower().endswith(".pkl"):
        if os.path.isdir(candidate):
            raise ValueError(f"手动路径仅支持加载单个文件，不能指向文件夹: '{candidate}'")
        if not os.path.isfile(candidate):
            raise FileNotFoundError(f"找不到指定的 .pkl 文件: '{candidate}'")
        return candidate

    pkl_candidate = f"{candidate}.pkl"
    if os.path.isfile(pkl_candidate):
        return pkl_candidate

    if os.path.isdir(candidate):
        raise ValueError(f"手动路径仅支持加载单个文件，不能直接加载文件夹: '{candidate}'")

    raise FileNotFoundError(f"找不到指定的 .pkl 文件: '{pkl_candidate}'")


def _resolve_bin_tensor_input_file(selected_file: str, absolute_path: str, folder_name: str, label: str) -> str:
    manual_raw = str(absolute_path or "").strip()
    if manual_raw:
        return _resolve_bin_tensor_manual_path(manual_raw)

    if not selected_file or selected_file == "none":
        raise ValueError(f"No {label} file selected.")
    pfx, rel_path = selected_file.split("/", 1)
    base_dir = folder_paths.get_input_directory() if pfx == "input" else folder_paths.get_output_directory()
    file_path = os.path.join(base_dir, folder_name, rel_path)
    if not os.path.isfile(file_path):
        raise FileNotFoundError(f"找不到指定的 {label} .pkl 文件: '{file_path}'")
    return file_path


class SaveNLFPose(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="SaveNLFPose",
            display_name="💾 Save NLF Pose",
            category="Data_Tool/Data_Save_Load",
            is_output_node=True,
            inputs=[
                io.Custom("NLFPRED").Input("nlf_poses", tooltip="NLF pose"),
                io.String.Input("filename_prefix", default="3d_nlf_pose"),
                io.Combo.Input(
                    "save_mode",
                    options=["追加编号 (Append)", "覆盖保存 (Overwrite)"],
                    default="追加编号 (Append)",
                    tooltip="追加编号：自动递增序号保存新文件；覆盖保存：按前缀名直接覆盖已有文件",
                ),
            ],
            outputs=[
                io.Custom("NLFPRED").Output(display_name="NLFPRED"),
            ],
        )

    # 加入 fingerprint_inputs，强制 ComfyUI 每次点击运行都必须执行该节点，禁止缓存跳过
    @classmethod
    def fingerprint_inputs(cls, **kwargs) -> any:
        return float("NaN")

    @classmethod
    def execute(
        cls,
        nlf_poses: any,
        filename_prefix: str = "3d_nlf_pose",
        save_mode: str = "追加编号 (Append)",
    ) -> io.NodeOutput:
        tensors = nlf_poses['joints3d_nonparam'][0]
        data = [t.cpu().numpy().tolist() for t in tensors]
        output_dir = os.path.join(folder_paths.get_output_directory(), "nlfpose_data")
        is_overwrite = ("覆盖" in save_mode or "Overwrite" in save_mode)
        file_path, display_path = get_new_file_path(output_dir, filename_prefix, ext=".json", overwrite=is_overwrite)
        write_file_atomic(file_path, lambda f: json.dump({'joints3d_nonparam': [data]}, f), binary=False)

        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": "nlfpose_data"})

        return io.NodeOutput(nlf_poses, ui={"update_path": [display_path]})


class LoadNLFPose:
    @classmethod
    def INPUT_TYPES(s): 
        return {
            "required": {
                "pose_file": (get_file_list("nlfpose_data", ext=".json"), ),
                "absolute_path": ("STRING", {"default": "", "tooltip": "若填写带盘符的绝对路径，优先读取。若无效将打印警告并回退。"}),
                "frame_start_index": ("INT", {"default": 0, "min": -100000, "max": 100000, "step": 1}),
                "frame_count": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1}),
                "reverse_direction": ("BOOLEAN", {"default": False, "tooltip": "True为向左(前)提取"}),
            }
        }
    RETURN_TYPES = ("NLFPRED",)
    FUNCTION = "load"
    CATEGORY = "Data_Tool/Data_Save_Load"

    def load(self, pose_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        abs_path = absolute_path.strip()
        file_path = None
        if abs_path:
            if os.path.isabs(abs_path) and os.path.exists(abs_path): file_path = abs_path
            else: print(f"\n⚠️ [NLF Warning] 绝对路径无效或不存在: '{abs_path}'，自动回退到下拉菜单！\n")
        
        if file_path is None:
            if pose_file == "none": raise ValueError("No NLF pose file selected.")
            pfx, rel_path = pose_file.split("/", 1)
            base_dir = folder_paths.get_input_directory() if pfx == "input" else folder_paths.get_output_directory()
            file_path = os.path.join(base_dir, "nlfpose_data", rel_path)
            
        with open(file_path, 'r') as f: data = json.load(f)
        all_frames = data['joints3d_nonparam'][0]
        
        # 🔥 调用统一时序切割算法
        s, e = calculate_slice_indices(len(all_frames), frame_start_index, frame_count, reverse_direction)
        sliced_frames = all_frames[s:e]
        
        tensors =[torch.tensor(frame, dtype=torch.float32, device=offload_device) for frame in sliced_frames]
        return ({'joints3d_nonparam':[tensors]},)


class SaveKeypoints(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="SaveKeypoints",
            display_name="💾 Save Keypoints",
            category="Data_Tool/Data_Save_Load",
            is_output_node=True,
            inputs=[
                io.Custom("POSE_KEYPOINT").Input("keypoints", tooltip="keypoints"),
                io.String.Input("filename_prefix", default="2d_keypoints"),
                io.Combo.Input(
                    "save_mode",
                    options=["追加编号 (Append)", "覆盖保存 (Overwrite)"],
                    default="追加编号 (Append)",
                    tooltip="追加编号：自动递增序号保存新文件；覆盖保存：按前缀名直接覆盖已有文件",
                ),
            ],
            outputs=[
                io.Custom("POSE_KEYPOINT").Output(display_name="POSE_KEYPOINT"),
            ],
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs) -> any:
        return float("NaN")

    @classmethod
    def execute(
        cls,
        keypoints: any,
        filename_prefix: str = "2d_keypoints",
        save_mode: str = "追加编号 (Append)",
    ) -> io.NodeOutput:
        serializable_data = make_serializable(keypoints)
        output_dir = os.path.join(folder_paths.get_output_directory(), "keypoints_data")
        is_overwrite = ("覆盖" in save_mode or "Overwrite" in save_mode)
        file_path, display_path = get_new_file_path(output_dir, filename_prefix, ext=".json", overwrite=is_overwrite)
        write_file_atomic(file_path, lambda f: json.dump(serializable_data, f), binary=False)

        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": "keypoints_data"})

        return io.NodeOutput(keypoints, ui={"update_path": [display_path]})


class LoadKeypoints:
    @classmethod
    def INPUT_TYPES(s): 
        return {
            "required": {
                "keypoints_file": (get_file_list("keypoints_data", ext=".json"), ),
                "absolute_path": ("STRING", {"default": "", "tooltip": "若填写带盘符的绝对路径，优先读取。若无效将打印警告并回退。"}),
                "frame_start_index": ("INT", {"default": 0, "min": -100000, "max": 100000, "step": 1}),
                "frame_count": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1}),
                "reverse_direction": ("BOOLEAN", {"default": False, "tooltip": "True为向左(前)提取"}),
            }
        }
    RETURN_TYPES = ("POSE_KEYPOINT",)
    FUNCTION = "load"
    CATEGORY = "Data_Tool/Data_Save_Load"

    def load(self, keypoints_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        abs_path = absolute_path.strip()
        file_path = None
        if abs_path:
            if os.path.isabs(abs_path) and os.path.exists(abs_path): file_path = abs_path
            else: print(f"\n⚠️ [NLF Warning] 绝对路径无效或不存在: '{abs_path}'，自动回退到下拉菜单！\n")
        
        if file_path is None:
            if keypoints_file == "none": raise ValueError("No Keypoints file selected.")
            pfx, rel_path = keypoints_file.split("/", 1)
            base_dir = folder_paths.get_input_directory() if pfx == "input" else folder_paths.get_output_directory()
            file_path = os.path.join(base_dir, "keypoints_data", rel_path)
        
        with open(file_path, 'r') as f: load_data = json.load(f)
        
        # 🔥 调用统一时序切割算法
        sliced_data = None
        if isinstance(load_data, list):
            s, e = calculate_slice_indices(len(load_data), frame_start_index, frame_count, reverse_direction)
            sliced_data = load_data[s:e]
        elif isinstance(load_data, dict) and "poses" in load_data:
            s, e = calculate_slice_indices(len(load_data["poses"]), frame_start_index, frame_count, reverse_direction)
            load_data["poses"] = load_data["poses"][s:e]
            sliced_data = load_data
        else:
            sliced_data = load_data

        def restore_numpy(obj):
            if isinstance(obj, dict):
                for k in['candidate', 'subset', 'hands', 'faces', 'body_score', 'hand_score', 'face_score']:
                    if k in obj and isinstance(obj[k], list):
                        obj[k] = np.array(obj[k], dtype=np.float32)
                return {k: restore_numpy(v) for k, v in obj.items()}
            elif isinstance(obj, list): return[restore_numpy(item) for item in obj]
            return obj

        return (restore_numpy(sliced_data),)


# ================= 💾 Mask 遮罩批次 IO =================
class SaveMaskBinTensor(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="SaveMaskBinTensor",
            display_name="💾 Save Mask (Bin Tensor)",
            category="Data_Tool/Data_Save_Load",
            is_output_node=True,
            inputs=[
                io.Mask.Input("mask", tooltip="mask"),
                io.String.Input("filename_prefix", default="mask_bin_tensor_data"),
                io.Combo.Input(
                    "save_mode",
                    options=["追加编号 (Append)", "覆盖保存 (Overwrite)"],
                    default="追加编号 (Append)",
                    tooltip="追加编号：自动递增序号保存新文件；覆盖保存：按前缀名直接覆盖已有文件",
                ),
                io.Combo.Input("precision", options=["float32", "float16", "uint8", "boolean"], default="uint8"),
                io.Boolean.Input("use_blosc", default=True, tooltip="开启Blosc内存洗牌提纯"),
                io.Boolean.Input("use_zstd", default=True, tooltip="开启Zstd极速高压"),
                io.Int.Input("zstd_level", default=3, min=1, max=22, step=1, tooltip="压缩等级。1最快，22体积最小(结合Blosc时最高受限于9)"),
                io.Int.Input("max_chunk_mb", default=1900, min=500, max=2000, step=100, tooltip="单批次数据体积上限(MB)"),
            ],
            outputs=[
                io.Mask.Output(display_name="mask"),
            ],
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs) -> any:
        return float("NaN")

    @classmethod
    def execute(
        cls,
        mask: torch.Tensor,
        filename_prefix: str = "mask_bin_tensor_data",
        save_mode: str = "追加编号 (Append)",
        precision: str = "uint8",
        use_blosc: bool = True,
        use_zstd: bool = True,
        zstd_level: int = 3,
        max_chunk_mb: int = 1900,
    ) -> io.NodeOutput:
        output_dir = os.path.join(folder_paths.get_output_directory(), "mask_bin_tensor_data")
        is_overwrite = ("覆盖" in save_mode or "Overwrite" in save_mode)
        file_path, display_path = get_new_file_path(output_dir, filename_prefix, ext=".pkl", overwrite=is_overwrite)
        
        save_tensor = mask.cpu()
        if "float16" in precision: save_tensor = save_tensor.half()
        elif "uint8" in precision: save_tensor = torch.round(save_tensor.clamp(0.0, 1.0) * 255.0).to(torch.uint8)
        elif "boolean" in precision: save_tensor = save_tensor > 0.5

        tensor_np = save_tensor.numpy()
        shape_info = list(tensor_np.shape)
        dtype_info = str(tensor_np.dtype)
        
        bytes_per_element = save_tensor.element_size()
        elements_per_frame = np.prod(shape_info[1:])
        bytes_per_frame = elements_per_frame * bytes_per_element
        max_chunk_bytes = max_chunk_mb * 1024 * 1024
        
        if bytes_per_frame > max_chunk_bytes:
            raise ValueError(f"单帧数据大小 ({bytes_per_frame / (1024*1024):.2f} MB) 已超限！")
            
        frames_per_chunk = max(1, int(max_chunk_bytes // bytes_per_frame))
        chunks_data = []
        comp_algo = "none"

        for i in range(0, shape_info[0], frames_per_chunk):
            chunk = save_tensor[i:i+frames_per_chunk]
            chunk_np = chunk.numpy()
            raw_bytes = chunk_np.tobytes()

            try:
                if use_blosc and use_zstd:
                    import blosc
                    blosc_level = min(int(zstd_level), 9)
                    compressed = blosc.compress(raw_bytes, typesize=chunk_np.itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname='zstd')
                    comp_algo = "blosc_zstd"
                elif use_blosc:
                    import blosc
                    blosc_level = min(int(zstd_level), 9)
                    compressed = blosc.compress(raw_bytes, typesize=chunk_np.itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname='blosclz')
                    comp_algo = "blosc"
                elif use_zstd:
                    import zstandard as zstd
                    cctx = zstd.ZstdCompressor(level=int(zstd_level))
                    compressed = cctx.compress(raw_bytes)
                    comp_algo = "zstd"
                else:
                    compressed = raw_bytes
            except ImportError as e:
                if i == 0: print(f"\n⚠️ [Data Tool] 缺少压缩库 {e}，自动降级为无压缩！\n")
                compressed = raw_bytes
                comp_algo = "none"
                
            chunks_data.append(compressed)

        payload = {
            "is_chunked": True,
            "shape": shape_info,
            "dtype": dtype_info,
            "compression": comp_algo,
            "chunks": chunks_data
        }
        write_file_atomic(file_path, lambda f: pickle.dump(payload, f), binary=True)

        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": "mask_bin_tensor_data"})
            
        return io.NodeOutput(mask, ui={"update_path": [display_path]})


class LoadMaskBinTensor:
    @classmethod
    def INPUT_TYPES(s): 
        return {
            "required": {
                "mask_file": (get_file_list("mask_bin_tensor_data", ext=".pkl"), ),
                "absolute_path": ("STRING", {
                    "default": "",
                    "tooltip": "支持带盘符绝对路径，或以 output/ 、input/ 开头的相对路径（可省略 .pkl 后缀）。非空时优先于下方下拉菜单读取。",
                }),
                "frame_start_index": ("INT", {"default": 0, "min": -100000, "max": 100000, "step": 1}),
                "frame_count": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1}),
                "reverse_direction": ("BOOLEAN", {"default": False, "tooltip": "True为向左(前)提取"}),
            }
        }
    RETURN_TYPES = ("MASK",)
    RETURN_NAMES = ("mask",)
    FUNCTION = "load"
    CATEGORY = "Data_Tool/Data_Save_Load"

    @classmethod
    def IS_CHANGED(cls, mask_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        try:
            file_path = _resolve_bin_tensor_input_file(mask_file, absolute_path, "mask_bin_tensor_data", "Mask")
            st = os.stat(file_path)
            return (file_path, st.st_mtime_ns, st.st_size, frame_start_index, frame_count, reverse_direction)
        except Exception:
            return float("NaN")

    def load(self, mask_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        file_path = _resolve_bin_tensor_input_file(mask_file, absolute_path, "mask_bin_tensor_data", "Mask")
        
        # 🔥 原生 Pickle 读取
        with open(file_path, "rb") as f:
            payload = pickle.load(f)
        
        comp_algo = payload["compression"]
        shape = payload["shape"]
        dtype_str = payload["dtype"].replace("torch.", "")
        if dtype_str in ["bool", "bool_", "bool8"]:
            dtype_str = "bool"

        def decompress_chunk(c_data, algo):
            if algo in ["blosc_zstd", "blosc"]:
                import blosc
                return blosc.decompress(c_data)
            elif algo == "zstd":
                import zstandard as zstd
                dctx = zstd.ZstdDecompressor()
                return dctx.decompress(c_data)
            return c_data

        tensor_list =[]
        for chunk_data in payload.get("chunks",[]):
            decompressed = decompress_chunk(chunk_data, comp_algo)
            chunk_np = np.frombuffer(decompressed, dtype=np.dtype(dtype_str)).copy()
            chunk_np = chunk_np.reshape(-1, *shape[1:])
            # 零拷贝还原 PyTorch Tensor
            tensor_list.append(torch.from_numpy(chunk_np))
            
        mask = torch.cat(tensor_list, dim=0)
        
        if mask.dtype == torch.uint8: mask = mask.float() / 255.0
        elif mask.dtype == torch.bool: mask = mask.float()
        elif mask.dtype == torch.float16: mask = mask.float()
            
        s, e = calculate_slice_indices(mask.shape[0], frame_start_index, frame_count, reverse_direction)
        sliced_mask = mask[s:e]
        return (sliced_mask,)


# ================= 💾 Image 图像批次 IO =================
class SaveImageBinTensor(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="SaveImageBinTensor",
            display_name="💾 Save Image (Bin Tensor)",
            category="Data_Tool/Data_Save_Load",
            is_output_node=True,
            inputs=[
                io.Image.Input("images", tooltip="Images"),
                io.String.Input("filename_prefix", default="image_bin_tensor_data"),
                io.Combo.Input(
                    "save_mode",
                    options=["追加编号 (Append)", "覆盖保存 (Overwrite)"],
                    default="追加编号 (Append)",
                    tooltip="追加编号：自动递增序号保存新文件；覆盖保存：按前缀名直接覆盖已有文件",
                ),
                io.Combo.Input("precision", options=["float32", "float16", "uint8"], default="uint8"),
                io.Boolean.Input("use_blosc", default=True, tooltip="开启Blosc内存洗牌提纯"),
                io.Boolean.Input("use_zstd", default=True, tooltip="开启Zstd极速高压"),
                io.Int.Input("zstd_level", default=3, min=1, max=22, step=1, tooltip="压缩等级"),
                io.Int.Input("max_chunk_mb", default=1900, min=500, max=2000, step=100, tooltip="单批次数据体积上限(MB)"),
            ],
            outputs=[
                io.Image.Output(display_name="image"),
            ],
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs) -> any:
        return float("NaN")

    @classmethod
    def execute(
        cls,
        images: torch.Tensor,
        filename_prefix: str = "image_bin_tensor_data",
        save_mode: str = "追加编号 (Append)",
        precision: str = "uint8",
        use_blosc: bool = True,
        use_zstd: bool = True,
        zstd_level: int = 3,
        max_chunk_mb: int = 1900,
    ) -> io.NodeOutput:
        output_dir = os.path.join(folder_paths.get_output_directory(), "image_bin_tensor_data")
        is_overwrite = ("覆盖" in save_mode or "Overwrite" in save_mode)
        file_path, display_path = get_new_file_path(output_dir, filename_prefix, ext=".pkl", overwrite=is_overwrite)
        
        save_tensor = images.cpu()
        if "float16" in precision: 
            save_tensor = save_tensor.half()
        elif "uint8" in precision: 
            save_tensor = torch.round(save_tensor.clamp(0.0, 1.0) * 255.0).to(torch.uint8)

        tensor_np = save_tensor.numpy()
        shape_info = list(tensor_np.shape)
        dtype_info = str(tensor_np.dtype)
        
        bytes_per_element = save_tensor.element_size()
        elements_per_frame = np.prod(shape_info[1:])
        bytes_per_frame = elements_per_frame * bytes_per_element
        max_chunk_bytes = max_chunk_mb * 1024 * 1024
        
        if bytes_per_frame > max_chunk_bytes:
            raise ValueError(f"单帧数据大小 ({bytes_per_frame / (1024*1024):.2f} MB) 已超限！")
            
        frames_per_chunk = max(1, int(max_chunk_bytes // bytes_per_frame))
        chunks_data = []
        comp_algo = "none"

        for i in range(0, shape_info[0], frames_per_chunk):
            chunk = save_tensor[i:i+frames_per_chunk]
            chunk_np = chunk.numpy()
            raw_bytes = chunk_np.tobytes()

            try:
                if use_blosc and use_zstd:
                    import blosc
                    blosc_level = min(int(zstd_level), 9)
                    compressed = blosc.compress(raw_bytes, typesize=chunk_np.itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname='zstd')
                    comp_algo = "blosc_zstd"
                elif use_blosc:
                    import blosc
                    blosc_level = min(int(zstd_level), 9)
                    compressed = blosc.compress(raw_bytes, typesize=chunk_np.itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname='blosclz')
                    comp_algo = "blosc"
                elif use_zstd:
                    import zstandard as zstd
                    cctx = zstd.ZstdCompressor(level=int(zstd_level))
                    compressed = cctx.compress(raw_bytes)
                    comp_algo = "zstd"
                else:
                    compressed = raw_bytes
            except ImportError as e:
                if i == 0: print(f"\n⚠️ [Data Tool] 缺少压缩库 {e}，自动降级为无压缩！\n")
                compressed = raw_bytes
                comp_algo = "none"
                
            chunks_data.append(compressed)

        payload = {
            "is_chunked": True,
            "shape": shape_info,
            "dtype": dtype_info,
            "compression": comp_algo,
            "chunks": chunks_data
        }
        write_file_atomic(file_path, lambda f: pickle.dump(payload, f), binary=True)

        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": "image_bin_tensor_data"})
            
        return io.NodeOutput(images, ui={"update_path": [display_path]})


class LoadImageBinTensor:
    @classmethod
    def INPUT_TYPES(s): 
        return {
            "required": {
                "image_file": (get_file_list("image_bin_tensor_data", ext=".pkl"), ),
                "absolute_path": ("STRING", {
                    "default": "",
                    "tooltip": "支持带盘符绝对路径，或以 output/ 、input/ 开头的相对路径（可省略 .pkl 后缀）。非空时优先于下方下拉菜单读取。",
                }),
                "frame_start_index": ("INT", {"default": 0, "min": -100000, "max": 100000, "step": 1}),
                "frame_count": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1}),
                "reverse_direction": ("BOOLEAN", {"default": False, "tooltip": "True为向左(前)提取"}),
            }
        }
    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("image",)
    FUNCTION = "load"
    CATEGORY = "Data_Tool/Data_Save_Load"

    @classmethod
    def IS_CHANGED(cls, image_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        try:
            file_path = _resolve_bin_tensor_input_file(image_file, absolute_path, "image_bin_tensor_data", "Image")
            st = os.stat(file_path)
            return (file_path, st.st_mtime_ns, st.st_size, frame_start_index, frame_count, reverse_direction)
        except Exception:
            return float("NaN")

    def load(self, image_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        file_path = _resolve_bin_tensor_input_file(image_file, absolute_path, "image_bin_tensor_data", "Image")
        
        with open(file_path, "rb") as f:
            payload = pickle.load(f)
            
        comp_algo = payload["compression"]
        shape = payload["shape"]
        dtype_str = payload["dtype"].replace("torch.", "")

        def decompress_chunk(c_data, algo):
            if algo in["blosc_zstd", "blosc"]:
                import blosc
                return blosc.decompress(c_data)
            elif algo == "zstd":
                import zstandard as zstd
                dctx = zstd.ZstdDecompressor()
                return dctx.decompress(c_data)
            return c_data

        tensor_list =[]
        for chunk_data in payload.get("chunks",[]):
            decompressed = decompress_chunk(chunk_data, comp_algo)
            chunk_np = np.frombuffer(decompressed, dtype=np.dtype(dtype_str)).copy()
            chunk_np = chunk_np.reshape(-1, *shape[1:])
            tensor_list.append(torch.from_numpy(chunk_np))
            
        images = torch.cat(tensor_list, dim=0)
        
        if images.dtype == torch.uint8: images = images.float() / 255.0
        elif images.dtype == torch.float16: images = images.float()
            
        s, e = calculate_slice_indices(images.shape[0], frame_start_index, frame_count, reverse_direction)
        sliced_images = images[s:e]
        return (sliced_images,)


# ================= 💾 Latent 潜空间批次 IO (支持标准张量 & 官方 AV NestedTensor) =================
def _get_nested_tensor_cls():
    from comfy.nested_tensor import NestedTensor
    return NestedTensor


def _is_nested_tensor(value) -> bool:
    return bool(getattr(value, "is_nested", False) and hasattr(value, "unbind"))


def _tensor_to_np_ready(tensor: torch.Tensor) -> tuple[torch.Tensor, str]:
    t = tensor.detach().cpu().contiguous()
    orig_dtype = str(t.dtype).replace("torch.", "").strip()
    if t.dtype == torch.bfloat16:
        return t.view(torch.uint16), orig_dtype
    return t, orig_dtype


def _compress_latent_bytes(
    raw_bytes: bytes,
    itemsize: int,
    use_blosc: bool,
    use_zstd: bool,
    zstd_level: int,
    warn_on_fallback: bool = False,
) -> tuple[bytes, str]:
    comp_algo = "none"
    try:
        if use_blosc and use_zstd:
            import blosc
            blosc_level = min(int(zstd_level), 9)
            compressed = blosc.compress(raw_bytes, typesize=itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname="zstd")
            comp_algo = "blosc_zstd"
        elif use_blosc:
            import blosc
            blosc_level = min(int(zstd_level), 9)
            compressed = blosc.compress(raw_bytes, typesize=itemsize, clevel=blosc_level, shuffle=blosc.SHUFFLE, cname="blosclz")
            comp_algo = "blosc"
        elif use_zstd:
            import zstandard as zstd
            cctx = zstd.ZstdCompressor(level=int(zstd_level))
            compressed = cctx.compress(raw_bytes)
            comp_algo = "zstd"
        else:
            compressed = raw_bytes
    except ImportError as e:
        if warn_on_fallback:
            print(f"\n⚠️ [Data Tool] 缺少压缩库 {e}，自动降级为无压缩！\n")
        compressed = raw_bytes
        comp_algo = "none"
    return compressed, comp_algo


def _decompress_latent_bytes(chunk_data: bytes, algo: str) -> bytes:
    if algo in ("blosc_zstd", "blosc"):
        import blosc
        return blosc.decompress(chunk_data)
    elif algo == "zstd":
        import zstandard as zstd
        dctx = zstd.ZstdDecompressor()
        return dctx.decompress(chunk_data)
    return chunk_data


def _encode_chunked_latent_tensor(
    tensor: torch.Tensor,
    use_blosc: bool,
    use_zstd: bool,
    zstd_level: int,
    max_chunk_mb: int,
) -> dict:
    store_tensor, dtype_info = _tensor_to_np_ready(tensor)
    tensor_np = store_tensor.numpy()
    shape_info = [int(x) for x in tensor_np.shape]
    max_chunk_bytes = max_chunk_mb * 1024 * 1024

    if len(shape_info) == 0:
        raw_bytes = tensor_np.tobytes()
        if len(raw_bytes) > max_chunk_bytes:
            raise ValueError(f"张量数据大小 ({len(raw_bytes) / (1024 * 1024):.2f} MB) 已超限！")
        compressed, comp_algo = _compress_latent_bytes(
            raw_bytes, tensor_np.itemsize, use_blosc, use_zstd, zstd_level, warn_on_fallback=True
        )
        return {
            "is_chunked": True,
            "shape": shape_info,
            "dtype": dtype_info,
            "compression": comp_algo,
            "chunks": [compressed],
        }

    if shape_info[0] == 0:
        return {
            "is_chunked": True,
            "shape": shape_info,
            "dtype": dtype_info,
            "compression": "none",
            "chunks": [],
        }

    bytes_per_element = store_tensor.element_size()
    elements_per_frame = int(np.prod(shape_info[1:])) if len(shape_info) > 1 else 1
    bytes_per_frame = max(1, elements_per_frame * bytes_per_element)

    if bytes_per_frame > max_chunk_bytes:
        raise ValueError(f"单帧数据大小 ({bytes_per_frame / (1024 * 1024):.2f} MB) 已超限！")

    frames_per_chunk = max(1, int(max_chunk_bytes // bytes_per_frame))
    chunks_data = []
    comp_algo = "none"

    for i in range(0, shape_info[0], frames_per_chunk):
        chunk = store_tensor[i:i + frames_per_chunk]
        chunk_np = chunk.numpy()
        raw_bytes = chunk_np.tobytes()
        compressed, comp_algo = _compress_latent_bytes(
            raw_bytes, chunk_np.itemsize, use_blosc, use_zstd, zstd_level, warn_on_fallback=(i == 0)
        )
        chunks_data.append(compressed)

    return {
        "is_chunked": True,
        "shape": shape_info,
        "dtype": dtype_info,
        "compression": comp_algo,
        "chunks": chunks_data,
    }


def _decode_chunked_latent_tensor(tensor_payload: dict) -> torch.Tensor:
    comp_algo = tensor_payload.get("compression", "none")
    shape = [int(x) for x in tensor_payload["shape"]]
    orig_dtype = str(tensor_payload.get("dtype", "float32")).replace("torch.", "").strip()
    if orig_dtype in ("bool", "bool_", "bool8"):
        np_dtype_str = "bool"
    elif orig_dtype == "bfloat16":
        np_dtype_str = "uint16"
    else:
        np_dtype_str = orig_dtype

    chunks = tensor_payload.get("chunks", [])
    if not chunks:
        if len(shape) > 0 and shape[0] == 0:
            torch_dtype = getattr(torch, orig_dtype, torch.float32)
            return torch.empty(shape, dtype=torch_dtype)
        raise ValueError("Latent .pkl 文件中缺少有效的张量分块数据！")

    if len(shape) == 0:
        decompressed = _decompress_latent_bytes(chunks[0], comp_algo)
        arr = np.frombuffer(decompressed, dtype=np.dtype(np_dtype_str)).copy().reshape(())
        t = torch.from_numpy(arr)
        return t.view(torch.bfloat16) if orig_dtype == "bfloat16" else t

    tensor_list = []
    for chunk_data in chunks:
        decompressed = _decompress_latent_bytes(chunk_data, comp_algo)
        chunk_np = np.frombuffer(decompressed, dtype=np.dtype(np_dtype_str)).copy()
        chunk_np = chunk_np.reshape(-1, *shape[1:])
        t = torch.from_numpy(chunk_np)
        if orig_dtype == "bfloat16":
            t = t.view(torch.bfloat16)
        tensor_list.append(t)

    return tensor_list[0] if len(tensor_list) == 1 else torch.cat(tensor_list, dim=0)


def _serialize_latent_extra(value):
    if _is_nested_tensor(value):
        return {
            "__is_nested_tensor": True,
            "items": [_serialize_latent_extra(part) for part in value.unbind()],
        }
    if isinstance(value, torch.Tensor):
        store_t, orig_dtype = _tensor_to_np_ready(value)
        v_np = store_t.numpy()
        return {
            "__is_tensor": True,
            "shape": [int(x) for x in v_np.shape],
            "dtype": orig_dtype,
            "data": v_np.tobytes(),
        }
    if isinstance(value, dict):
        return {k: _serialize_latent_extra(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_serialize_latent_extra(item) for item in value]
    if isinstance(value, tuple):
        return {
            "__is_tuple": True,
            "items": [_serialize_latent_extra(item) for item in value],
        }
    return value


def _deserialize_latent_extra(value):
    if isinstance(value, dict):
        if value.get("__is_nested_tensor"):
            NestedTensor = _get_nested_tensor_cls()
            return NestedTensor([_deserialize_latent_extra(item) for item in value.get("items", [])])
        if value.get("__is_tensor"):
            sub_dtype = str(value["dtype"]).replace("torch.", "").strip()
            if sub_dtype in ("bool", "bool_", "bool8"):
                np_sub_dtype = "bool"
            elif sub_dtype == "bfloat16":
                np_sub_dtype = "uint16"
            else:
                np_sub_dtype = sub_dtype
            arr = np.frombuffer(value["data"], dtype=np.dtype(np_sub_dtype)).copy()
            arr = arr.reshape(value["shape"])
            t = torch.from_numpy(arr)
            if sub_dtype == "bfloat16":
                t = t.view(torch.bfloat16)
            return t
        if value.get("__is_tuple"):
            return tuple(_deserialize_latent_extra(item) for item in value.get("items", []))
        return {k: _deserialize_latent_extra(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_deserialize_latent_extra(item) for item in value]
    return value


class SaveLatentBinTensor(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="SaveLatentBinTensor",
            display_name="💾 Save Latent (Bin Tensor)",
            category="Data_Tool/Data_Save_Load",
            is_output_node=True,
            inputs=[
                io.Latent.Input("latent", tooltip="Latent (支持标准潜空间与 AV 音视频 NestedTensor)"),
                io.String.Input("filename_prefix", default="latent_bin_tensor_data"),
                io.Combo.Input(
                    "save_mode",
                    options=["追加编号 (Append)", "覆盖保存 (Overwrite)"],
                    default="追加编号 (Append)",
                    tooltip="追加编号：自动递增序号保存新文件；覆盖保存：按前缀名直接覆盖已有文件",
                ),
                io.Boolean.Input("use_blosc", default=True, tooltip="开启Blosc内存洗牌提纯"),
                io.Boolean.Input("use_zstd", default=True, tooltip="开启Zstd极速高压"),
                io.Int.Input("zstd_level", default=3, min=1, max=22, step=1, tooltip="压缩等级"),
                io.Int.Input("max_chunk_mb", default=1900, min=500, max=2000, step=100, tooltip="单批次数据体积上限(MB)"),
            ],
            outputs=[
                io.Latent.Output(display_name="latent"),
            ],
        )

    @classmethod
    def fingerprint_inputs(cls, **kwargs) -> any:
        return float("NaN")

    @classmethod
    def execute(
        cls,
        latent: dict,
        filename_prefix: str = "latent_bin_tensor_data",
        save_mode: str = "追加编号 (Append)",
        use_blosc: bool = True,
        use_zstd: bool = True,
        zstd_level: int = 3,
        max_chunk_mb: int = 1900,
    ) -> io.NodeOutput:
        if not isinstance(latent, dict) or "samples" not in latent:
            raise ValueError("输入的 Latent 数据格式不合法，缺少 'samples' 键。")

        output_dir = os.path.join(folder_paths.get_output_directory(), "latent_bin_tensor_data")
        is_overwrite = ("覆盖" in save_mode or "Overwrite" in save_mode)
        file_path, display_path = get_new_file_path(output_dir, filename_prefix, ext=".pkl", overwrite=is_overwrite)

        other_keys = {
            k: _serialize_latent_extra(v)
            for k, v in latent.items()
            if k != "samples"
        }

        samples = latent["samples"]
        if _is_nested_tensor(samples):
            stream_tensors = tuple(samples.unbind())
            if not stream_tensors:
                raise ValueError("NestedTensor 潜空间不包含任何子流张量。")
            streams_payload = [
                _encode_chunked_latent_tensor(t, use_blosc, use_zstd, zstd_level, max_chunk_mb)
                for t in stream_tensors
            ]
            payload = {
                "is_chunked": True,
                "is_nested": True,
                "streams": streams_payload,
                "other_keys": other_keys,
            }
        else:
            base_payload = _encode_chunked_latent_tensor(
                samples, use_blosc, use_zstd, zstd_level, max_chunk_mb
            )
            payload = {
                **base_payload,
                "other_keys": other_keys,
            }

        write_file_atomic(file_path, lambda f: pickle.dump(payload, f), binary=True)

        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": "latent_bin_tensor_data"})

        return io.NodeOutput(latent, ui={"update_path": [display_path]})


class LoadLatentBinTensor:
    @classmethod
    def INPUT_TYPES(s):
        return {
            "required": {
                "latent_file": (get_file_list("latent_bin_tensor_data", ext=".pkl"), ),
                "absolute_path": ("STRING", {
                    "default": "",
                    "tooltip": "支持带盘符绝对路径，或以 output/ 、input/ 开头的相对路径（可省略 .pkl 后缀）。非空时优先于下方下拉菜单读取。",
                }),
                "frame_start_index": ("INT", {"default": 0, "min": -100000, "max": 100000, "step": 1}),
                "frame_count": ("INT", {"default": 0, "min": 0, "max": 100000, "step": 1}),
                "reverse_direction": ("BOOLEAN", {"default": False, "tooltip": "True为向左(前)提取"}),
            }
        }
    RETURN_TYPES = ("LATENT",)
    RETURN_NAMES = ("latent",)
    FUNCTION = "load"
    CATEGORY = "Data_Tool/Data_Save_Load"

    @classmethod
    def IS_CHANGED(cls, latent_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        try:
            file_path = _resolve_bin_tensor_input_file(latent_file, absolute_path, "latent_bin_tensor_data", "Latent")
            st = os.stat(file_path)
            return (file_path, st.st_mtime_ns, st.st_size, frame_start_index, frame_count, reverse_direction)
        except Exception:
            return float("NaN")

    def load(self, latent_file, absolute_path, frame_start_index, frame_count, reverse_direction):
        file_path = _resolve_bin_tensor_input_file(latent_file, absolute_path, "latent_bin_tensor_data", "Latent")

        with open(file_path, "rb") as f:
            payload = pickle.load(f)

        if payload.get("is_nested"):
            NestedTensor = _get_nested_tensor_cls()
            stream_payloads = payload.get("streams", [])
            if not stream_payloads:
                raise ValueError(f"嵌套 Latent .pkl 文件缺少子流数据: '{file_path}'")
            stream_tensors = [_decode_chunked_latent_tensor(sp) for sp in stream_payloads]
            samples = NestedTensor(stream_tensors)
        else:
            samples = _decode_chunked_latent_tensor(payload)

        # 🔥 原样复原字典里的附属张量与嵌套 AV noise_mask
        latent_out = {"samples": samples}
        for k, v in payload.get("other_keys", {}).items():
            latent_out[k] = _deserialize_latent_extra(v)

        # 同步切割核心 samples 与可能存在的 noise_mask 第 0 维批次
        base_batch = int(latent_out["samples"].shape[0])
        s, e = calculate_slice_indices(base_batch, frame_start_index, frame_count, reverse_direction)

        if _is_nested_tensor(latent_out["samples"]):
            NestedTensor = _get_nested_tensor_cls()
            sliced_streams = [
                p[s:e] if (p.ndim > 0 and p.shape[0] == base_batch) else p
                for p in latent_out["samples"].unbind()
            ]
            latent_out["samples"] = NestedTensor(sliced_streams)
        else:
            latent_out["samples"] = latent_out["samples"][s:e]

        if "noise_mask" in latent_out:
            nm = latent_out["noise_mask"]
            if _is_nested_tensor(nm):
                NestedTensor = _get_nested_tensor_cls()
                sliced_nm_streams = [
                    mp[s:e] if (mp.ndim > 0 and mp.shape[0] == base_batch) else mp
                    for mp in nm.unbind()
                ]
                latent_out["noise_mask"] = NestedTensor(sliced_nm_streams)
            elif isinstance(nm, torch.Tensor) and nm.ndim > 0 and nm.shape[0] == base_batch:
                latent_out["noise_mask"] = nm[s:e]

        return (latent_out,)


NODE_CLASS_MAPPINGS = {
    "SaveNLFPose": SaveNLFPose,
    "LoadNLFPose": LoadNLFPose,
    "SaveKeypoints": SaveKeypoints,
    "LoadKeypoints": LoadKeypoints,
    "SaveMaskBinTensor": SaveMaskBinTensor,
    "LoadMaskBinTensor": LoadMaskBinTensor,
    "SaveImageBinTensor": SaveImageBinTensor,
    "LoadImageBinTensor": LoadImageBinTensor,
    "SaveLatentBinTensor": SaveLatentBinTensor,
    "LoadLatentBinTensor": LoadLatentBinTensor,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "SaveNLFPose": "💾 Save NLF Pose",
    "LoadNLFPose": "📂 Load NLF Pose",
    "SaveKeypoints": "💾 Save Keypoints",
    "LoadKeypoints": "📂 Load Keypoints",
    "SaveMaskBinTensor": "💾 Save Mask (Bin Tensor)",
    "LoadMaskBinTensor": "📂 Load Mask (Bin Tensor)",
    "SaveImageBinTensor": "💾 Save Image (Bin Tensor)",
    "LoadImageBinTensor": "📂 Load Image (Bin Tensor)",
    "SaveLatentBinTensor": "💾 Save Latent (Bin Tensor)",
    "LoadLatentBinTensor": "📂 Load Latent (Bin Tensor)",
}