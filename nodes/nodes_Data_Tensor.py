import torch
from comfy_api.latest import io
from ..utils import any_type, validate_compatibility, parse_color, calculate_slice_indices
import re
import math


# ================= ✂️ 通用张量提取切片节点 (Tensor Extractor - V3) =================
class TensorExtractor(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorExtractor",
            display_name="✂️ 张量截取 Tensor Extractor",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.AnyType.Input("data", tooltip="连入任意类型的数据 (图片/Mask/Latent)"),
                io.Int.Input("slice_dim", default=0, min=0, max=10, step=1, tooltip="切片维度"),
                io.Int.Input("start_index", default=0, min=-100000, max=100000, step=1, tooltip="起始索引 (支持负数，-1表示最后一个)"),
                io.Int.Input("length", default=1, min=0, max=100000, step=1, tooltip="提取长度 (0代表从起始索引提取至末尾/开头)"),
                io.Boolean.Input("reverse_direction", default=False, tooltip="True为向左提取"),
                io.Boolean.Input("split_to_list", default=False, tooltip="True为输出张量列表，False为输出单一整块张量"),
            ],
            outputs=[
                io.AnyType.Output(display_name="data"),
            ]
        )

    @classmethod
    def execute(
        cls,
        data: any,
        slice_dim: int = 0,
        start_index: int = 0,
        length: int = 1,
        reverse_direction: bool = False,
        split_to_list: bool = False,
    ) -> io.NodeOutput:
        # 1. 自动剥壳 (Latent)
        is_dict = isinstance(data, dict) and "samples" in data
        tensor = data["samples"] if is_dict else data
        
        if not isinstance(tensor, torch.Tensor):
            print("TensorExtractor: 输入数据非Tensor，原样返回。")
            return io.NodeOutput(data)

        # 2. 直接使用指定的维度
        dim = slice_dim
            
        total_len = tensor.shape[dim]
        
        # 3. 负数索引与方向处理
        start, end = calculate_slice_indices(total_len, start_index, length, reverse_direction)
        
        # 4. 动态全维切片
        indices = [slice(None)] * tensor.ndim
        indices[dim] = slice(start, end)
        sliced_tensor = tensor[tuple(indices)]
        
        # 5. 输出组装
        if split_to_list:
            tensors_list = list(torch.split(sliced_tensor, 1, dim=dim))
            if is_dict:
                result = [{"samples": t} for t in tensors_list]
            else:
                result = tensors_list
        else:
            if is_dict:
                result = data.copy()
                result["samples"] = sliced_tensor
                # 显式抛弃遮罩，防止切片后尺寸脱节
                result.pop("noise_mask", None)
            else:
                result = sliced_tensor

        return io.NodeOutput(result)


# ================= 💉 通用张量精准替换节点 (Tensor Replacer - V3) =================
class TensorReplacer(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorReplacer",
            display_name="💉 张量替换 Tensor Replacer",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.AnyType.Input("target_data", tooltip="被替换的原始数据"),
                io.AnyType.Input("replacement_data", tooltip="用来替换的数据(支持单块或列表)"),
                io.Int.Input("slice_dim", default=0, min=-10, max=10, step=1, tooltip="替换发生在哪一维"),
                io.Int.Input("start_index", default=0, min=-100000, max=100000, step=1, tooltip="从原始数据的哪个索引开始替换 (支持负数)"),
                io.Boolean.Input("reverse_replace", default=False, tooltip="True为游标向左替换"),
            ],
            outputs=[
                io.AnyType.Output(display_name="data"),
            ]
        )

    @classmethod
    def execute(
        cls,
        target_data: any,
        replacement_data: any,
        slice_dim: int = 0,
        start_index: int = 0,
        reverse_replace: bool = False,
    ) -> io.NodeOutput:
        # 1. 目标数据剥壳与拷贝
        is_target_dict = isinstance(target_data, dict) and "samples" in target_data
        target_tensor = target_data["samples"].clone() if is_target_dict else target_data.clone()
        
        if not isinstance(target_tensor, torch.Tensor):
            return io.NodeOutput(target_data)

        # 2. 强力防呆校验一：切片维度是否越界
        ndim_tgt = target_tensor.ndim
        if slice_dim >= ndim_tgt or slice_dim < -ndim_tgt:
            raise ValueError(f"张量替换错误: 设定的替换维度 {slice_dim} 超出了目标张量的总维度数 {ndim_tgt}！")
        dim = slice_dim if slice_dim >= 0 else ndim_tgt + slice_dim

        # 3. 替换数据预处理 (处理List或Dict组合为整块Tensor)
        if isinstance(replacement_data, list):
            repl_tensors = [r["samples"] if (isinstance(r, dict) and "samples" in r) else r for r in replacement_data]
            # 提前校验列表内张量的维度，防止 cat 报错
            if repl_tensors[0].ndim != ndim_tgt:
                raise ValueError(f"张量替换错误: 维度数量不匹配！目标张量为 {ndim_tgt} 维，替换列表内张量为 {repl_tensors[0].ndim} 维。")
            repl_tensor = torch.cat(repl_tensors, dim=dim)
        else:
            repl_tensor = replacement_data["samples"] if (isinstance(replacement_data, dict) and "samples" in replacement_data) else replacement_data

        if not isinstance(repl_tensor, torch.Tensor):
            return io.NodeOutput(target_data)

        # 4. 强力防呆校验二：总维度数校验
        if ndim_tgt != repl_tensor.ndim:
            raise ValueError(f"张量替换错误: 维度数量不匹配！目标张量为 {ndim_tgt} 维，替换张量为 {repl_tensor.ndim} 维。")

        # 5. 强力防呆校验三：除替换维度外的其它空间形状是否完全一致
        tgt_shape = list(target_tensor.shape)
        repl_shape = list(repl_tensor.shape)
        tgt_shape.pop(dim)
        repl_shape.pop(dim)
        
        if tgt_shape != repl_shape:
            raise ValueError(f"张量替换错误: 除替换维度外，其他空间形状不一致！基础张量其余形状为 {tgt_shape}，替换张量其余形状为 {repl_shape}。")

        # 6. 索引与边界计算
        total_len = target_tensor.shape[dim]
        repl_len = repl_tensor.shape[dim]
        
        start = start_index if start_index >= 0 else total_len + start_index
        if reverse_replace:
            start = start - repl_len + 1
            
        start = max(0, start)
        end = min(total_len, start + repl_len)
        actual_repl_len = end - start
        
        if actual_repl_len <= 0:
            return io.NodeOutput(target_data)

        # 7. 动态切片赋值
        indices_tgt = [slice(None)] * target_tensor.ndim
        indices_tgt[dim] = slice(start, end)
        
        indices_repl = [slice(None)] * repl_tensor.ndim
        indices_repl[dim] = slice(0, actual_repl_len)
        
        target_tensor[tuple(indices_tgt)] = repl_tensor[tuple(indices_repl)]

        # 8. 装壳返回
        if is_target_dict:
            result = target_data.copy()
            result["samples"] = target_tensor
            # 显式抛弃遮罩，防止维度替换后遮罩脱节失效
            result.pop("noise_mask", None)
        else:
            result = target_tensor

        return io.NodeOutput(result)


# ================= 🗂️ 张量升维折叠节点 (Tensor Folder - V3) =================
class TensorFolder(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorFolder",
            display_name="🗂️ 张量折叠 Tensor Folder",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.AnyType.Input("data", tooltip="输入张量 (Tensor/Mask/Latent均可)"),
                io.Int.Input("target_dim", default=0, min=-10, max=10, step=1, tooltip="要提取/折叠的目标维度 (例如 0 代表第一维)"),
                io.Int.Input("new_length", default=1, min=1, max=100000, step=1, tooltip="升维后，新维度的固定长度"),
                io.Boolean.Input("interleaved", default=True, tooltip="True(交织排列 0,1,2,3)；False(顺序硬切 0~19)"),
                io.Boolean.Input("output_as_list", default=False, tooltip="True: 输出降一级的张量列表；False: 输出升维后的完整大张量"),
            ],
            outputs=[
                io.AnyType.Output(display_name="data"),
            ]
        )

    @classmethod
    def execute(
        cls,
        data: any,
        target_dim: int = 0,
        new_length: int = 1,
        interleaved: bool = True,
        output_as_list: bool = False,
    ) -> io.NodeOutput:
        # 1. 自动剥壳 (Latent)
        is_dict = isinstance(data, dict) and "samples" in data
        tensor = data["samples"] if is_dict else data

        if not isinstance(tensor, torch.Tensor):
            print("TensorFolder: 输入数据非Tensor，原样返回。")
            return io.NodeOutput(data)

        # 处理负数维度索引
        if target_dim < 0:
            target_dim += tensor.ndim

        # 2. 核心算法：计算组数与长度
        N = tensor.shape[target_dim]
        L = new_length
        K = N // L
        
        # 安全防御：如果不能整除，丢弃尾部多余数据
        if K * L != N:
            print(f"⚠️[TensorFolder警告] 维度长度 {N} 无法被新长度 {L} 整除。将截断末尾 {N - K*L} 个数据！")
            indices = [slice(None)] * tensor.ndim
            indices[target_dim] = slice(0, K * L)
            tensor = tensor[tuple(indices)]

        # 3. 动态重塑 (Reshape & Transpose)
        shape_before = list(tensor.shape[:target_dim])
        shape_after = list(tensor.shape[target_dim+1:])
        
        if not interleaved:
            # 顺序硬切: 直接在内存中切断 [..., K, L, ...]
            new_shape = shape_before + [K, L] + shape_after
            reshaped = tensor.reshape(new_shape)
        else:
            # 交织排列: 先生成 [..., L, K, ...] 再做物理维度交换转置为 [..., K, L, ...]
            temp_shape = shape_before + [L, K] + shape_after
            reshaped = tensor.reshape(temp_shape)
            # 转置后必须调用 contiguous() 重组内存连续性
            reshaped = reshaped.transpose(target_dim, target_dim + 1).contiguous()

        # 4. 根据开关决定输出格式
        if output_as_list:
            # 拆分为 K 个长度为 L 的张量列表
            tensors_list = list(torch.unbind(reshaped, dim=target_dim))
            if is_dict:
                result = [{"samples": t} for t in tensors_list]
            else:
                result = tensors_list
        else:
            # 输出一个完整的高维张量
            if is_dict:
                result = data.copy()
                result["samples"] = reshaped
                # 升维改变了张量结构，显式抛弃遮罩
                result.pop("noise_mask", None)
            else:
                result = reshaped

        return io.NodeOutput(result)


# ================= 附加遮罩绘制节点 (Extra Mask Draw - V3) =================
class ExtraMaskDraw(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="ExtraMaskDraw",
            display_name="附加遮罩绘制 Extra Mask Draw",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.Mask.Input("mask", tooltip="输入的附加遮罩"),
                io.String.Input("mask_color", default="255,255,255", tooltip="附加遮罩的颜色。支持 十六进制, RGB 或 十进制"),
                io.Custom("EXTRA_MASK").Input("extra_mask", optional=True, tooltip="串联下层附加遮罩 (后来居上)"),
            ],
            outputs=[
                io.Custom("EXTRA_MASK").Output(display_name="extra_mask"),
            ]
        )

    @classmethod
    def execute(
        cls,
        mask: torch.Tensor,
        mask_color: str = "255,255,255",
        extra_mask: any = None,
    ) -> io.NodeOutput:
        rgb = parse_color(mask_color)
        new_layer = {
            "mask": mask.clone(),
            "color": rgb
        }
        
        # 链式收集：继承前序节点的图层，将当前节点追加在最顶层
        layers = list(extra_mask) if extra_mask is not None else []
        layers.append(new_layer)
        
        return io.NodeOutput(layers)


# ================= 🎨 遮罩绘制节点 (Mask Draw Color - V3) =================
class MaskDrawColor(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="MaskDrawColor",
            display_name="🎨 遮罩绘制 Mask Draw Color",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.Mask.Input("mask", tooltip="基础遮罩 (处于最底层)"),
                io.String.Input("bg_color", default="0,0,0", tooltip="背景颜色。支持 十六进制, RGB 或 十进制"),
                io.String.Input("mask_color", default="255,255,255", tooltip="基础遮罩颜色。支持 十六进制, RGB 或 十进制"),
                io.Custom("EXTRA_MASK").Input("extra_mask", optional=True, tooltip="连入附加遮罩绘制节点"),
                io.Image.Input("background_image", optional=True, tooltip="可选：连入背景图像。若连入，将无视背景颜色参数。"),
            ],
            outputs=[
                io.Image.Output(display_name="IMAGE"),
            ]
        )

    @classmethod
    def execute(
        cls,
        mask: torch.Tensor,
        bg_color: str = "0,0,0",
        mask_color: str = "255,255,255",
        extra_mask: any = None,
        background_image: torch.Tensor = None,
    ) -> io.NodeOutput:
        # 1. 基础维度获取与降维处理 (不使用 clone，节约大量内存)
        B = mask.shape[0] if mask.ndim > 2 else 1
        H, W = mask.shape[-2], mask.shape[-1]
        
        m_base = mask if mask.ndim == 3 else mask.unsqueeze(0)
        m_base = m_base.unsqueeze(-1) # [B, H, W, 1]

        # 2. 校验背景图像
        if background_image is not None:
            if background_image.shape[0] != B:
                raise ValueError(f"遮罩绘制错误: 背景图像批次长度 ({background_image.shape[0]}) 与 基础遮罩批次长度 ({B}) 不一致！")
            if background_image.shape[1] != H or background_image.shape[2] != W:
                raise ValueError(f"遮罩绘制错误: 背景图像分辨率 ({background_image.shape[2]}x{background_image.shape[1]}) 与 遮罩分辨率 ({W}x{H}) 不一致！")
        
        # 3. 解析颜色 (归一化到 0~1)
        bg_rgb = parse_color(bg_color)
        bg_color_tensor = torch.tensor(bg_rgb, dtype=torch.float32, device=mask.device) / 255.0
        
        base_rgb = parse_color(mask_color)
        base_color_tensor = torch.tensor(base_rgb, dtype=torch.float32, device=mask.device) / 255.0

        # 4. 预处理附加遮罩图层
        processed_extras = []
        if extra_mask is not None:
            for layer in extra_mask:
                lm = layer["mask"].to(mask.device)
                if lm.ndim == 2: lm = lm.unsqueeze(0)
                lm = lm.unsqueeze(-1)
                
                if lm.shape[0] != B:
                    raise ValueError(f"遮罩绘制错误: 附加遮罩批次长度 ({lm.shape[0]}) 与 基础遮罩批次长度 ({B}) 不一致！")
                if lm.shape[1] != H or lm.shape[2] != W:
                    raise ValueError(f"遮罩绘制错误: 附加遮罩分辨率 ({lm.shape[2]}x{lm.shape[1]}) 与 基础遮罩分辨率 ({W}x{H}) 不一致！")
                    
                lc = torch.tensor(layer["color"], dtype=torch.float32, device=mask.device) / 255.0
                processed_extras.append((lm, lc))

        # 🚀 5. 核心优化：CPU 缓存友好型单帧渲染引擎
        output_images = []
        
        # 生成一个零内存占用的单帧背景视图 (H, W, 3)
        bg_frame_expanded = bg_color_tensor.view(1, 1, 3).expand(H, W, 3)

        for i in range(B):
            # A. 取背景单帧
            if background_image is not None:
                curr_canvas = background_image[i] # [H, W, 3]
            else:
                curr_canvas = bg_frame_expanded # [H, W, 3]

            # B. 绘制基础 Mask
            curr_m = m_base[i] # [H, W, 1]
            out_frame = curr_canvas * (1.0 - curr_m) + base_color_tensor * curr_m

            # C. 绘制附加遮罩图层 (后来居上)
            for (extra_m, extra_c) in processed_extras:
                curr_extra_m = extra_m[i]
                out_frame = out_frame * (1.0 - curr_extra_m) + extra_c * curr_extra_m
                
            output_images.append(out_frame)

        # 最后将列表合成一个大批次张量输出
        image = torch.stack(output_images, dim=0)

        return io.NodeOutput(image)


# ================= 🧮 张量维度长度节点 (Tensor Dimension Length - V3) =================
class TensorDimensionLength(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorDimensionLength",
            display_name="🧮 张量维度长度 Tensor Dimension Length",
            category="Data_Tool/Data_Tensor",
            is_output_node=True,
            inputs=[
                io.AnyType.Input("data", tooltip="输入要计算维度长度的数据"),
                io.Int.Input("dim", default=0, min=-10, max=10, step=1, tooltip="欲获取长度的维度索引"),
            ],
            outputs=[
                io.Int.Output(display_name="len"),
            ]
        )

    @classmethod
    def execute(
        cls,
        data: any,
        dim: int = 0,
    ) -> io.NodeOutput:
        import torch
        import numpy as np
        
        if not (isinstance(data, (torch.Tensor, np.ndarray)) or hasattr(data, "shape")):
            raise TypeError(f"输入数据必须是张量 (Tensor)，但收到的是: {type(data).__name__}")
        
        try:
            shape = tuple(data.shape)
        except Exception as e:
            raise TypeError(f"无法获取输入数据的 shape 属性: {str(e)}")

        shape_str = str(list(shape))

        if dim < -len(shape) or dim >= len(shape):
            raise IndexError(f"维度索引 {dim} 超出张量形状 {list(shape)} 的有效维度范围 (维度数: {len(shape)})")

        dim_len = int(shape[dim])

        return io.NodeOutput(dim_len, ui={"shape_preview": [shape_str], "text": [shape_str]})


# ================= 🔗 通用张量维度组合节点 (Tensor Combiner - V3) =================
class TensorCombiner(io.ComfyNode):
    """
    在指定的维度上把多个张量或 Latent 组合/拼接起来，严格校验非拼接维度的形状一致性。
    """
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorCombiner",
            display_name="🔗 张量组合 Tensor Combiner",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.Int.Input("slice_dim", default=0, min=-10, max=10, step=1, tooltip="组合发生在哪一维 (支持负数)"),
                io.AnyType.Input("data_1", tooltip="连入第 1 个张量或 Latent 数据"),
            ],
            outputs=[
                io.AnyType.Output(display_name="data"),
            ]
        )

    @classmethod
    def execute(cls, slice_dim: int = 0, **kwargs) -> io.NodeOutput:
        # 兼容参数名：优先使用 slice_dim，若传入了 dimension 或 dim 则做平滑兼容
        dim_param = kwargs.get("dimension", kwargs.get("dim", slice_dim))

        # 提取并排序所有传入的输入端口 (兼容 data_N 与 tensor_N)
        raw_items = []
        valid_keys = [
            k for k in kwargs.keys() 
            if (k.startswith("data_") or k.startswith("tensor_")) and kwargs[k] is not None
        ]
        
        def extract_order(k):
            parts = k.split("_")
            return int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else 999
            
        valid_keys.sort(key=extract_order)

        for k in valid_keys:
            val = kwargs[k]
            if val is not None:
                raw_items.append((k, val))

        if not raw_items:
            raise ValueError("张量组合节点：未连接任何有效张量或 Latent 输入！")

        # 辅助解包函数：支持纯 Tensor 以及 Latent 字典 (如 {"samples": tensor})
        def unwrap_item(key, val):
            is_latent = isinstance(val, dict) and "samples" in val
            tensor = val["samples"] if is_latent else val
            return tensor, is_latent, val if is_latent else None

        tensors = []
        is_any_latent = False
        first_latent_dict = None

        for k, v in raw_items:
            tensor, is_lat, orig_dict = unwrap_item(k, v)
            if is_lat:
                is_any_latent = True
                if first_latent_dict is None:
                    first_latent_dict = orig_dict
            tensors.append((k, tensor))

        first_key, first_tensor = tensors[0]
        if not isinstance(first_tensor, torch.Tensor):
            raise ValueError(f"输入 [{first_key}] 必须为 torch.Tensor 或 Latent 字典，实际解析类型为 {type(first_tensor)}")

        ndim = first_tensor.ndim
        target_dim = dim_param if dim_param >= 0 else ndim + dim_param
        if not (0 <= target_dim < ndim):
            raise ValueError(f"指定的维度 {dim_param} (实际索引 {target_dim}) 超出了第 1 个张量的维度范围 (0 ~ {ndim - 1})")

        first_shape = list(first_tensor.shape)
        tensor_list = [first_tensor]

        # 严格校验所有输入的类型、维度数以及非拼接维度的尺寸
        for key, t in tensors[1:]:
            if not isinstance(t, torch.Tensor):
                raise ValueError(f"输入 [{key}] 必须为 torch.Tensor 或 Latent 字典，实际解析类型为 {type(t)}")

            if t.ndim != ndim:
                raise ValueError(
                    f"张量维度数量不匹配！\n"
                    f"基准输入 [{first_key}] 的维度数为 {ndim} (Shape: {first_shape})，\n"
                    f"而输入 [{key}] 的维度数为 {t.ndim} (Shape: {list(t.shape)})。"
                )

            # 校验非拼接维度上的 shape 必须严格相同
            for d in range(ndim):
                if d != target_dim and t.shape[d] != first_shape[d]:
                    raise ValueError(
                        f"张量形状不匹配！在非拼接维度 {d} 上：\n"
                        f"基准输入 [{first_key}] 形状: {first_shape}\n"
                        f"输入 [{key}] 形状: {list(t.shape)}\n"
                        f"除了拼接维度 {dim_param} (实际索引 {target_dim}) 外，其余所有维度的尺寸必须严格相同！"
                    )
            tensor_list.append(t)

        out_tensor = torch.cat(tensor_list, dim=target_dim)

        # 若输入包含 Latent 紫线，输出同样打包为 Latent 字典，并主动抛弃 noise_mask
        if is_any_latent:
            out_latent = {}
            if first_latent_dict is not None:
                for k, v in first_latent_dict.items():
                    # 复制除 samples 与 noise_mask 外的元数据，丢弃 noise_mask 键
                    if k not in {"samples", "noise_mask"}:
                        out_latent[k] = v
            out_latent["samples"] = out_tensor
            return io.NodeOutput(out_latent)

        return io.NodeOutput(out_tensor)


# ================= 🔁 张量复制节点 (Tensor Repeater) =================
class TensorRepeater(io.ComfyNode):
    """
    在指定的维度上把输入的张量进行复制并拼接。
    支持图像、遮罩、Latent等数据。若输入为 Latent 紫线，自动解包 samples 处理并主动抛弃 noise_mask 键。
    如果 repeats 为 0，则返回空张量（目标维度长度为 0），连线不会报错中断，后续节点拼接或批处理时无缝忽略。
    """
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="TensorRepeater",
            display_name="🔁 张量复制 Tensor Repeater",
            category="Data_Tool/Data_Tensor",
            inputs=[
                io.AnyType.Input("data", tooltip="输入张量 (Tensor/Mask/Latent均可)"),
                io.Int.Input("repeat_dim", default=0, min=-10, max=10, step=1, tooltip="要复制拼接的目标维度轴 (支持负数索引，如 -1 为最后一维)"),
                io.Int.Input("repeats", default=2, min=0, max=10000, step=1, tooltip="复制数量。为 0 时输出空张量 (目标维度长度为0)"),
            ],
            outputs=[
                io.AnyType.Output(display_name="data"),
            ]
        )

    @classmethod
    def execute(
        cls,
        data: any,
        repeat_dim: int = 0,
        repeats: int = 2,
    ) -> io.NodeOutput:
        if repeats < 0:
            raise ValueError(f"复制数量 repeats 不能为负数，当前值为 {repeats}")

        is_latent = isinstance(data, dict) and "samples" in data
        target_tensor = data["samples"] if is_latent else data

        if not isinstance(target_tensor, torch.Tensor):
            raise ValueError(f"输入数据必须为 torch.Tensor 或 Latent 字典，但接收到了 {type(target_tensor)}")

        ndim = target_tensor.ndim
        target_dim = repeat_dim if repeat_dim >= 0 else ndim + repeat_dim
        if not (0 <= target_dim < ndim):
            raise ValueError(f"指定的维度 {repeat_dim} 超出了张量维度范围 (0 ~ {ndim - 1})")

        if repeats == 0:
            # 构造目标维度长度为 0 的空张量（保留原始设备、数据类型及其他维度尺寸）
            # 例如 [1, 1024, 768] 在 dim=0 变为 [0, 1024, 768]，torch.cat 拼接时会自动忽略该空张量
            empty_shape = list(target_tensor.shape)
            empty_shape[target_dim] = 0
            out_tensor = torch.empty(empty_shape, dtype=target_tensor.dtype, device=target_tensor.device)
        else:
            # 在指定的维度上复制该张量 repeats 次并拼接
            out_tensor = torch.cat([target_tensor] * repeats, dim=target_dim)

        if is_latent:
            out_latent = {}
            for k, v in data.items():
                if k not in {"samples", "noise_mask"}:
                    out_latent[k] = v
            out_latent["samples"] = out_tensor
            return io.NodeOutput(out_latent)

        return io.NodeOutput(out_tensor)


NODE_CLASS_MAPPINGS = {
    "TensorExtractor": TensorExtractor,
    "TensorReplacer": TensorReplacer,
    "TensorFolder": TensorFolder,
    "TensorCombiner": TensorCombiner,
    "TensorRepeater": TensorRepeater,
    "MaskDrawColor": MaskDrawColor,
    "ExtraMaskDraw": ExtraMaskDraw,
    "TensorDimensionLength": TensorDimensionLength,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "TensorExtractor": "✂️ 张量截取 Tensor Extractor",
    "TensorReplacer": "💉 张量替换 Tensor Replacer",
    "TensorFolder": "🗂️ 张量折叠 Tensor Folder",
    "TensorCombiner": "🔗 张量组合 Tensor Combiner",
    "TensorRepeater": "🔁 张量复制 Tensor Repeater",
    "MaskDrawColor": "🎨 遮罩绘制 Mask Draw Color",
    "ExtraMaskDraw": "附加遮罩绘制 Extra Mask Draw",
    "TensorDimensionLength": "🧮 张量维度长度 Tensor Dimension Length",
}