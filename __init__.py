import os
import sys
import importlib
import subprocess
import json
import re
import folder_paths
import server
from aiohttp import web

# --- 🌟 智能环境依赖自动安装引擎 🌟 ---
def ensure_package(package_name, import_name=None):
    if import_name is None: import_name = package_name
    try:
        importlib.import_module(import_name)
    except ImportError:
        print(f"\n[Data_Tool] 未检测到 {package_name}，正在启动智能安装策略...")
        py_version = f"cp{sys.version_info.major}{sys.version_info.minor}"
        current_dir = os.path.dirname(os.path.abspath(__file__))
        wheel_dir = os.path.join(current_dir, "wheel", package_name)
        
        wheel_path = None
        if os.path.exists(wheel_dir):
            for f in os.listdir(wheel_dir):
                if f.endswith(".whl") and py_version in f:
                    wheel_path = os.path.join(wheel_dir, f)
                    break
        
        try:
            if wheel_path:
                print(f"[Data_Tool] 命中本地环境 Python {sys.version_info.major}.{sys.version_info.minor}，离线安装: {os.path.basename(wheel_path)}")
                subprocess.check_call([sys.executable, "-m", "pip", "install", wheel_path])
            else:
                print(f"[Data_Tool] 未找到离线包，降级使用网络源安装 {package_name}...")
                subprocess.check_call([sys.executable, "-m", "pip", "install", package_name])
            print(f"[Data_Tool] {package_name} 安装成功！\n")
        except Exception as e:
            print(f"\n⚠️ [Data_Tool] {package_name} 自动安装失败，请尝试手动安装。错误信息: {e}\n")

# 启动环境护城河
ensure_package("blosc")
ensure_package("zstandard")

# 1. 初始化 IO 专用路径
for folder in ["nlfpose_data", "keypoints_data", "mask_bin_tensor_data", "image_bin_tensor_data", "latent_bin_tensor_data"]:
    os.makedirs(os.path.join(folder_paths.get_input_directory(), folder), exist_ok=True)
    os.makedirs(os.path.join(folder_paths.get_output_directory(), folder), exist_ok=True)

# 模板储存目录初始化 (UniversalPoseEditor 预设目录，保持文件夹为空)
PRESETS_BASE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "presets", "UniversalPoseEditor")
HAND_SHAPES_PRESETS_DIR = os.path.join(PRESETS_BASE_DIR, "hand_shapes")
HAND_POSES_PRESETS_DIR = os.path.join(PRESETS_BASE_DIR, "hand_poses")

os.makedirs(HAND_SHAPES_PRESETS_DIR, exist_ok=True)
os.makedirs(HAND_POSES_PRESETS_DIR, exist_ok=True)

def sanitize_preset_filename(name_str):
    # 清理文件名中的非法字符
    return re.sub(r'[\\/*?:"<>|]', "", name_str).strip()

# 2. 建立通用的 JSON/数据上传通道
@server.PromptServer.instance.routes.post("/data_tool/upload")
async def upload_io_file(request):
    post = await request.post()
    file = post.get("file")
    file_type = post.get("type", "keypoints_data")
    if file and file.filename:
        file_name = file.filename
        content = file.file.read()
        target_dir = os.path.join(folder_paths.get_input_directory(), file_type)
        with open(os.path.join(target_dir, file_name), "wb") as f:
            f.write(content)

        # 顺便通知前端全局刷新对应的加载节点
        server.PromptServer.instance.send_sync("datatool.file_saved", {"folder": file_type})

        return web.json_response({"name": file_name, "type": file_type})
    return web.Response(status=400)

# 专用局部文件刷新接口 (接收类型与后缀名)
@server.PromptServer.instance.routes.get("/data_tool/list_files")
async def list_files_api(request):
    folder_type = request.query.get("type", "keypoints_data")
    ext = request.query.get("ext", ".json")
    
    # 动态调取工具类扫描最新目录
    from .utils import get_file_list
    files = get_file_list(folder_type, ext=ext)
    return web.json_response(files)

# 模板列表读取接口
@server.PromptServer.instance.routes.get("/data_tool/preset/list")
async def list_presets_api(request):
    preset_category = request.query.get("category", "hand_shapes")
    if preset_category not in ["hand_shapes", "hand_poses"]:
        return web.json_response({"error": "Invalid category"}, status=400)

    target_directory = HAND_SHAPES_PRESETS_DIR if preset_category == "hand_shapes" else HAND_POSES_PRESETS_DIR
    preset_list = []
    if os.path.exists(target_directory):
        for file_name in sorted(os.listdir(target_directory)):
            if file_name.endswith(".json"):
                file_path = os.path.join(target_directory, file_name)
                try:
                    with open(file_path, "r", encoding="utf-8") as f:
                        preset_content = json.load(f)
                        item_name = file_name[:-5]
                        preset_list.append({
                            "name": item_name,
                            "filename": file_name,
                            "data": preset_content
                        })
                except Exception as err:
                    print(f"[Data_Tool] Preset read error ({file_name}): {err}")
    return web.json_response(preset_list)

# 模板写入/保存接口
@server.PromptServer.instance.routes.post("/data_tool/preset/save")
async def save_preset_api(request):
    try:
        req_body = await request.json()
    except Exception:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    preset_category = req_body.get("category")
    preset_name = req_body.get("name")
    preset_data = req_body.get("data")

    if preset_category not in ["hand_shapes", "hand_poses"] or not preset_name or preset_data is None:
        return web.json_response({"error": "Missing or invalid fields"}, status=400)

    safe_name = sanitize_preset_filename(preset_name)
    if not safe_name:
        return web.json_response({"error": "Invalid preset name"}, status=400)

    target_directory = HAND_SHAPES_PRESETS_DIR if preset_category == "hand_shapes" else HAND_POSES_PRESETS_DIR
    file_name = f"{safe_name}.json"
    file_path = os.path.join(target_directory, file_name)

    try:
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(preset_data, f, indent=2, ensure_ascii=False)
        server.PromptServer.instance.send_sync("datatool.preset_saved", {"category": preset_category, "name": safe_name})
        return web.json_response({"success": True, "name": safe_name, "filename": file_name})
    except Exception as err:
        return web.json_response({"error": str(err)}, status=500)

# 模板删除接口
@server.PromptServer.instance.routes.post("/data_tool/preset/delete")
async def delete_preset_api(request):
    try:
        req_body = await request.json()
    except Exception:
        return web.json_response({"error": "Invalid JSON body"}, status=400)

    preset_category = req_body.get("category")
    preset_name = req_body.get("name")

    if preset_category not in ["hand_shapes", "hand_poses"] or not preset_name:
        return web.json_response({"error": "Missing or invalid fields"}, status=400)

    safe_name = sanitize_preset_filename(preset_name)
    target_directory = HAND_SHAPES_PRESETS_DIR if preset_category == "hand_shapes" else HAND_POSES_PRESETS_DIR
    file_name = f"{safe_name}.json"
    file_path = os.path.join(target_directory, file_name)

    if os.path.exists(file_path):
        try:
            os.remove(file_path)
            server.PromptServer.instance.send_sync("datatool.preset_deleted", {"category": preset_category, "name": safe_name})
        except Exception as err:
            return web.json_response({"error": str(err)}, status=500)

    return web.json_response({"success": True})

from typing_extensions import override
from comfy_api.latest import ComfyExtension, io

# 3. 🌟 动态反射模块化加载引擎 (兼容传统 API & V3 API) 🌟

NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

# V3 节点列表
V3_NODES = []

# 将你拆分出的节点模块注册到这里
MODULES = [
    ".nodes.nodes_Data_Any",
    ".nodes.nodes_Data_Pose",
    ".nodes.nodes_Data_Save_Load",
    ".nodes.nodes_Data_Tensor",
    ".nodes.nodes_Data_Comfy"
]

for module_path in MODULES:
    try:
        # 动态导入子文件模块
        module = importlib.import_module(
            module_path,
            package=__package__
        )

        # ----------------------------------------------------
        # 1. 传统 API
        # ----------------------------------------------------

        NODE_CLASS_MAPPINGS.update(
            getattr(module, "NODE_CLASS_MAPPINGS", {})
        )

        NODE_DISPLAY_NAME_MAPPINGS.update(
            getattr(module, "NODE_DISPLAY_NAME_MAPPINGS", {})
        )

        # ----------------------------------------------------
        # 2. 显式 V3 节点列表
        # ----------------------------------------------------

        v3_list = getattr(
            module,
            "V3_NODE_LIST",
            getattr(module, "COMFY_NODES", [])
        )

        for cls in v3_list:
            if cls not in V3_NODES:
                V3_NODES.append(cls)

        # ----------------------------------------------------
        # 3. 自动扫描 V3 节点
        # ----------------------------------------------------

        for attr_name in dir(module):
            attr = getattr(module, attr_name)

            if (
                isinstance(attr, type)
                and issubclass(attr, io.ComfyNode)
                and attr is not io.ComfyNode
                and attr not in V3_NODES
            ):
                V3_NODES.append(attr)

    except Exception as e:
        print(
            f"⚠️ [Data_Tool] 模块加载失败: "
            f"{module_path}. 错误: {e}"
        )


# ============================================================
# V3 Extension
# ============================================================

class DataToolExtension(ComfyExtension):

    @override
    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return V3_NODES


async def comfy_entrypoint() -> DataToolExtension:
    return DataToolExtension()


WEB_DIRECTORY = "./web"

__all__ = [
    "NODE_CLASS_MAPPINGS",
    "NODE_DISPLAY_NAME_MAPPINGS",
    "WEB_DIRECTORY",
    "comfy_entrypoint",
]