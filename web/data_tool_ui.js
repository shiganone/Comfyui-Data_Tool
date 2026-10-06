import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js"; // 🔥 新增 API 引入用于 WebSocket

// 🌟 1. 防御性初始化全局翻译数据总线 🌟
window.DataTool_I18N = window.DataTool_I18N || { ZH: {}, EN: {} };

// 🌟 2. 智能探测语言环境 (🔥 修复：现行版 ComfyUI 的语言设置不再存于 localStorage，
//    而是持久化在服务器端，需通过 app.extensionManager.setting 读取 Comfy.Locale) 🌟
function detectIsZH() {
    try {
        const locale = app.extensionManager?.setting?.get("Comfy.Locale");
        if (locale) return locale.toLowerCase().startsWith("zh");
    } catch (e) { /* 设置系统尚未就绪时静默降级 */ }

    // 兜底链：仅当原生设置读取失败 (如极旧版 ComfyUI) 时才会用到
    const legacy = localStorage.getItem("comfy_language");
    if (legacy !== null) return legacy === "zh-CN";
    return navigator.language.toLowerCase().startsWith("zh");
}

const T = (text) => window.DataTool_I18N_UI && window.DataTool_I18N_UI.T ? window.DataTool_I18N_UI.T(text) : text;

// 🌟 辅助函数：安全挂接/链式回调（参考 VHS/ComfyUI 扩展标准实现） 🌟
function chainCallback(object, property, callback) {
    if (object == undefined) return;
    if (property in object && object[property]) {
        const callback_orig = object[property];
        object[property] = function () {
            const r = callback_orig.apply(this, arguments);
            return callback.apply(this, arguments) ?? r;
        };
    } else {
        object[property] = callback;
    }
}

// 🌟 辅助函数：简单模式控件显隐控制 🌟
function updateWidgetsVisibility(node, visibleMap) {
    if (!node || !node.widgets) return;

    for (const w of node.widgets) {
        if (w.name in visibleMap) {
            const shouldShow = visibleMap[w.name];
            w.hidden = !shouldShow;
            if (w.inputEl) {
                w.inputEl.style.display = shouldShow ? "" : "none";
            }
        }
    }

    node.setSize(node.computeSize());
    node.graph?.setDirtyCanvas(true, true);
}

// 🌟 容器节点键名预览文本框显隐更新函数 🌟
function updateContainerKeysVisibility(node) {
    if (!node || !node.widgets) return;

    const keysWidget = node.widgets.find(w => w.name === "keys_list");
    if (!keysWidget) return;

    const typeWidget = node.widgets.find(w => w.name === "container_type");
    let containerType = typeWidget ? typeWidget.value : "Sequence (序列类)";
    if (containerType && typeof containerType === "object" && containerType.container_type) {
        containerType = containerType.container_type;
    }
    const isMap = typeof containerType === "string" ? containerType.includes("Map") : false;

    keysWidget.hidden = !isMap;
    if (keysWidget.inputEl) {
        keysWidget.inputEl.style.display = isMap ? "" : "none";
    }

    if (node.computeSize) {
        node.setSize(node.computeSize());
    }
    node.graph?.setDirtyCanvas(true, true);
}

const NODE_DATA_CACHE = {};

const LOAD_NODE_MAP = {
    "nlfpose_data": { name: "LoadNLFPose", widgetName: "pose_file", ext: ".json" },
    "keypoints_data": { name: "LoadKeypoints", widgetName: "keypoints_file", ext: ".json" },
    "mask_bin_tensor_data": { name: "LoadMaskBinTensor", widgetName: "mask_file", ext: ".pkl" },
    "image_bin_tensor_data": { name: "LoadImageBinTensor", widgetName: "image_file", ext: ".pkl" },
    "latent_bin_tensor_data": { name: "LoadLatentBinTensor", widgetName: "latent_file", ext: ".pkl" }
};

async function syncLoadNodeFiles(folderType, targetSelectValue, callerNode) {
    const config = LOAD_NODE_MAP[folderType];
    if (!config) return;
    try {
        const resp = await fetch(`/data_tool/list_files?type=${folderType}&ext=${config.ext}`);
        if (!resp.ok) return;
        const newFiles = await resp.json();

        // 1. 更新当前画布上所有匹配该 folderType 的加载节点实例选项
        if (app.graph?._nodes) {
            for (const node of app.graph._nodes) {
                if (node.isDataToolLoadNode && node.folderType === folderType) {
                    const widget = node.widgets?.find(w => w.name === config.widgetName);
                    if (widget) {
                        const oldVal = widget.value;
                        if (Array.isArray(widget.options?.values)) {
                            widget.options.values.length = 0;
                            widget.options.values.push(...newFiles);
                        } else {
                            widget.options = widget.options || {};
                            widget.options.values = [...newFiles];
                        }

                        if (targetSelectValue && newFiles.includes(targetSelectValue) && (node === callerNode || !callerNode)) {
                            widget.value = targetSelectValue;
                        } else if (!newFiles.includes(oldVal) && newFiles.length > 0) {
                            widget.value = newFiles[0];
                        }
                    }
                }
            }
            app.graph.setDirtyCanvas(true);
        }

        // 2. 精准更新全局节点定义模板 (app.nodeDefs / NODE_DATA_CACHE / LiteGraph 注册表 / 实例构造器模板)
        const nodeTypeName = config.name;
        const registeredType = window.LiteGraph?.registered_node_types?.[nodeTypeName];
        const defsToUpdate = [
            NODE_DATA_CACHE[nodeTypeName],
            app.nodeDefs?.[nodeTypeName],
            registeredType?.nodeData,
            registeredType?.prototype?.constructor?.nodeData,
            callerNode?.constructor?.nodeData
        ];

        for (const def of defsToUpdate) {
            if (!def?.input?.required?.[config.widgetName]) continue;
            const reqConfig = def.input.required[config.widgetName];
            if (Array.isArray(reqConfig)) {
                if (Array.isArray(reqConfig[0])) {
                    reqConfig[0].length = 0;
                    reqConfig[0].push(...newFiles);
                }
                if (reqConfig[1] && typeof reqConfig[1] === "object" && Array.isArray(reqConfig[1].values)) {
                    reqConfig[1].values.length = 0;
                    reqConfig[1].values.push(...newFiles);
                }
            }
        }
    } catch (e) {
        console.warn("[Data_Tool] 刷新加载节点模板及实例失败:", e);
    }
}

app.registerExtension({
    name: "DataTool.UI_Core",

    // 注册全局 WebSocket 监听器 (全自动刷新方案)
    setup() {
        api.addEventListener("datatool.file_saved", (event) => {
            const updatedFolder = event.detail?.folder;
            if (updatedFolder) {
                syncLoadNodeFiles(updatedFolder);
            }
        });
    },

    async beforeRegisterNodeDef(nodeType, nodeData, app) {
        if (nodeData && nodeData.name) {
            NODE_DATA_CACHE[nodeData.name] = nodeData;
        }

        // ================= 【一】 设置宽度 =================
        if (nodeData.category && nodeData.category.includes("Data_Tool")) {
            const origComputeSize = nodeType.prototype.computeSize;
            nodeType.prototype.computeSize = function (out) {
                let size = origComputeSize ? origComputeSize.apply(this, arguments) : [210, 50];
                size[0] = Math.min(size[0], 260);
                return size;
            };
        }

        // ================= 【二】 加载节点：上传按钮、局部刷新与映射修复 =================
        const loadNodes = ["LoadNLFPose", "LoadKeypoints", "LoadMaskBinTensor", "LoadImageBinTensor", "LoadLatentBinTensor"];
        if (loadNodes.includes(nodeData.name)) {
            const onNodeCreated = nodeType.prototype.onNodeCreated;
            nodeType.prototype.onNodeCreated = function () {
                if (onNodeCreated) onNodeCreated.apply(this, arguments);

                const fileInput = document.createElement("input");
                fileInput.type = "file";
                fileInput.style.display = "none";
                this.element_to_cleanup = fileInput;

                // 配置元数据
                this.folderType = nodeData.name === "LoadNLFPose" ? "nlfpose_data" :
                    nodeData.name === "LoadKeypoints" ? "keypoints_data" :
                        nodeData.name === "LoadMaskBinTensor" ? "mask_bin_tensor_data" :
                            nodeData.name === "LoadImageBinTensor" ? "image_bin_tensor_data" : "latent_bin_tensor_data";

                let ext = (nodeData.name === "LoadMaskBinTensor" || nodeData.name === "LoadImageBinTensor" || nodeData.name === "LoadLatentBinTensor") ? ".pkl" : ".json";

                let widgetName = nodeData.name === "LoadNLFPose" ? "pose_file" :
                    nodeData.name === "LoadKeypoints" ? "keypoints_file" :
                        nodeData.name === "LoadMaskBinTensor" ? "mask_file" :
                            nodeData.name === "LoadImageBinTensor" ? "image_file" : "latent_file";

                this.isDataToolLoadNode = true; // 烙上标记，方便 WebSocket 寻找

                // 新创建节点或切换工作流时，若缓存模板已刷新，同步最新选项列表
                const widget = this.widgets?.find(w => w.name === widgetName);
                const cachedDef = NODE_DATA_CACHE[nodeData.name];
                if (widget && cachedDef?.input?.required?.[widgetName]?.[0]) {
                    const latestFiles = cachedDef.input.required[widgetName][0];
                    if (Array.isArray(latestFiles)) {
                        widget.options = widget.options || {};
                        widget.options.values = [...latestFiles];
                    }
                }

                // 🔥 核心：封装局部与全局刷新方法
                this.refreshLoadNode = async (targetSelectValue) => {
                    await syncLoadNodeFiles(this.folderType, targetSelectValue, this);
                };

                fileInput.onchange = async () => {
                    if (fileInput.files.length > 0) {
                        const body = new FormData();
                        body.append("file", fileInput.files[0]);
                        body.append("type", this.folderType);
                        try {
                            const resp = await fetch("/data_tool/upload", { method: "POST", body: body });
                            if (resp.ok) {
                                const data = await resp.json();
                                const newOption = `input/${data.name}`;
                                await this.refreshLoadNode(newOption);
                            }
                        } catch (e) { alert(T("❌ 网络或环境出错: ") + e); }
                    }
                };
                document.body.append(fileInput);

                this.addWidget("button", T("📂 上传文件"), "upload", () => { fileInput.click(); });
                // 注入手动刷新按钮
                this.addWidget("button", T("🔄 刷新列表"), "refresh", () => { this.refreshLoadNode(); });

                setTimeout(() => {
                    const sz = this.computeSize();
                    if (this.size[0] < sz[0] || this.size[1] < sz[1]) {
                        this.setSize([Math.max(this.size[0], sz[0]), Math.max(this.size[1], sz[1])]);
                    }
                }, 100);
            };

            const onRemoved = nodeType.prototype.onRemoved;
            nodeType.prototype.onRemoved = function () {
                if (this.element_to_cleanup) this.element_to_cleanup.remove();
                if (onRemoved) onRemoved.apply(this, arguments);
            }
        }

        // ================= 【三】 保存节点：截断路径拦截修复 =================
        const saveNodes = ["SaveNLFPose", "SaveKeypoints", "SaveMaskBinTensor", "SaveImageBinTensor", "SaveLatentBinTensor"];
        if (saveNodes.includes(nodeData.name)) {
            const onExecuted = nodeType.prototype.onExecuted;
            nodeType.prototype.onExecuted = function (message) {
                if (onExecuted) onExecuted.apply(this, arguments);
                if (message && message.update_path) {
                    const widget = this.widgets?.find(w => w.name === "filename_prefix");
                    if (widget) {
                        widget.value = message.update_path[0];
                    }
                }
            };
        }

        // ================= 【三点五】 组合节点：动态端口无限增加 =================
        if (nodeData.name === "BatchDataCombiner" || nodeData.name === "TensorCombiner") {
            function manageDynamicDataInputs(node) {
                if (!node || !node.inputs) return;

                // 1. 严格只筛选以 data_ 开头的动态输入插槽，防止干扰 slice_dim 等非动态参数插槽
                let dataInputs = node.inputs.filter(input => input.name && input.name.startsWith("data_"));

                // 2. 若没有任何 data_ 插槽，默认添加 data_1
                if (dataInputs.length === 0) {
                    node.addInput("data_1", "*");
                    dataInputs = node.inputs.filter(input => input.name && input.name.startsWith("data_"));
                }

                // 3. 移除末尾多余未连接的插槽（保留最多一个未连接插槽）
                while (dataInputs.length > 1) {
                    const lastInput = dataInputs[dataInputs.length - 1];
                    const prevInput = dataInputs[dataInputs.length - 2];

                    if (lastInput.link === null && prevInput.link === null) {
                        const indexInNode = node.inputs.indexOf(lastInput);
                        if (indexInNode !== -1) {
                            node.removeInput(indexInNode);
                        }
                        dataInputs.pop();
                    } else {
                        break;
                    }
                }

                // 4. 若最后一个 data_ 插槽已被连线，自动追加一个新的 data_N 插槽
                const lastInput = dataInputs[dataInputs.length - 1];
                if (lastInput && lastInput.link !== null && lastInput.link !== undefined) {
                    const nextIndex = dataInputs.length + 1;
                    node.addInput(`data_${nextIndex}`, "*");
                }

                // 5. 规范统一重新命名为 data_1, data_2, ...（仅处理以 data_ 开头的端口）
                let currentIdx = 1;
                for (let i = 0; i < node.inputs.length; i++) {
                    if (node.inputs[i].name && node.inputs[i].name.startsWith("data_")) {
                        node.inputs[i].name = `data_${currentIdx}`;
                        currentIdx++;
                    }
                }

                const minSize = node.computeSize();
                node.setSize([Math.max(node.size[0], minSize[0]), Math.max(node.size[1], minSize[1])]);
                node.graph?.setDirtyCanvas(true, true);
            }

            chainCallback(nodeType.prototype, "onNodeCreated", function () {
                const node = this;
                chainCallback(node, "onConnectionsChange", function () {
                    manageDynamicDataInputs(node);
                });
                setTimeout(() => {
                    manageDynamicDataInputs(node);
                }, 20);
            });

            chainCallback(nodeType.prototype, "onConfigure", function () {
                const node = this;
                setTimeout(() => {
                    manageDynamicDataInputs(node);
                }, 20);
            });
        }

        // ================= 【三点六】 张量维度长度节点：强化通配符端口与纯前端形状预览文本框 =================
        if (nodeData.name === "TensorDimensionLength") {
            if (nodeData.input && nodeData.input.required && nodeData.input.required.data) {
                nodeData.input.required.data[0] = "*";
            }

            chainCallback(nodeType.prototype, "onNodeCreated", function () {
                const node = this;

                // 纯前端动态创建只读多行文本框 shape_preview（不经由后端声明，无输入连线插槽）
                let shapeWidget = node.widgets?.find(w => w.name === "shape_preview");
                if (!shapeWidget) {
                    if (app.widgets?.STRING) {
                        app.widgets.STRING(node, "shape_preview", ["STRING", { multiline: true }], app);
                        shapeWidget = node.widgets[node.widgets.length - 1];
                    } else if (node.addWidget) {
                        shapeWidget = node.addWidget("text", "shape_preview", "", () => { }, { multiline: true });
                    }
                }
                if (shapeWidget) {
                    shapeWidget.name = "shape_preview";
                    shapeWidget.options = shapeWidget.options || {};
                    shapeWidget.options.minHeight = 34;
                    shapeWidget.computeSize = (width) => [width || 200, Math.max(34, shapeWidget.options.minHeight || 34)];
                    if (shapeWidget.inputEl) {
                        shapeWidget.inputEl.readOnly = true;
                        shapeWidget.inputEl.placeholder = T("张量形状预览");
                    }
                }
            });

            chainCallback(nodeType.prototype, "onSerialize", function (info) {
                if (!this.widgets || !info) return;
                const shapeWidget = this.widgets.find(w => w.name === "shape_preview");
                if (shapeWidget && info.widgets_values && typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                    info.widgets_values["shape_preview"] = shapeWidget.value;
                }
            });

            chainCallback(nodeType.prototype, "onConfigure", function (info) {
                const node = this;
                if (info && info.widgets_values) {
                    const shapeWidget = node.widgets?.find(w => w.name === "shape_preview");
                    if (shapeWidget) {
                        let val = undefined;
                        if (typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                            val = info.widgets_values["shape_preview"];
                        } else if (Array.isArray(info.widgets_values)) {
                            const idx = node.widgets.indexOf(shapeWidget);
                            if (idx !== -1 && idx < info.widgets_values.length) {
                                val = info.widgets_values[idx];
                            }
                        }
                        if (val !== undefined) {
                            shapeWidget.value = val;
                            if (shapeWidget.inputEl) {
                                shapeWidget.inputEl.value = val;
                            }
                        }
                    }
                }
            });

            const onExecuted = nodeType.prototype.onExecuted;
            nodeType.prototype.onExecuted = function (message) {
                if (onExecuted) onExecuted.apply(this, arguments);
                if (message) {
                    const textVal = message.shape_preview?.[0] || message.text?.[0] || "";
                    const shapeWidget = this.widgets?.find(w => w.name === "shape_preview");
                    if (shapeWidget) {
                        shapeWidget.value = textVal;
                        if (shapeWidget.inputEl) {
                            shapeWidget.inputEl.value = textVal;
                        }
                        this.graph?.setDirtyCanvas(true);
                    }
                }
            };
        }

        // ================= 【三点七】 容器提取与写入节点：动态组件切换与万能端口 =================
        if (nodeData.name === "ContainerElementExtractor") {
            if (nodeData.input && nodeData.input.required && nodeData.input.required.container) {
                nodeData.input.required.container[0] = "*";
            }
            if (nodeData.output) {
                nodeData.output[0] = "*";
            }

            chainCallback(nodeType.prototype, "onNodeCreated", function () {
                const node = this;

                // 纯前端动态创建只读多行文本框 keys_list（不经由后端声明，无输入连线插槽）
                let keysWidget = node.widgets?.find(w => w.name === "keys_list");
                if (!keysWidget) {
                    if (app.widgets?.STRING) {
                        app.widgets.STRING(node, "keys_list", ["STRING", { multiline: true }], app);
                        keysWidget = node.widgets[node.widgets.length - 1];
                    } else if (node.addWidget) {
                        keysWidget = node.addWidget("text", "keys_list", "", () => { }, { multiline: true });
                    }
                }
                if (keysWidget) {
                    keysWidget.name = "keys_list";
                    if (keysWidget.inputEl) {
                        keysWidget.inputEl.readOnly = true;
                        keysWidget.inputEl.placeholder = T("键名预览");
                    }
                }

                const typeWidget = node.widgets?.find(w => w.name === "container_type");
                if (typeWidget) {
                    chainCallback(typeWidget, "callback", function (val) {
                        if (val !== undefined) typeWidget.value = val;
                        updateContainerKeysVisibility(node);
                    });
                }

                setTimeout(() => {
                    updateContainerKeysVisibility(node);
                }, 20);
            });

            chainCallback(nodeType.prototype, "onSerialize", function (info) {
                if (!this.widgets || !info) return;
                const keysWidget = this.widgets.find(w => w.name === "keys_list");
                if (keysWidget && info.widgets_values && typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                    info.widgets_values["keys_list"] = keysWidget.value;
                }
            });

            chainCallback(nodeType.prototype, "onConfigure", function (info) {
                const node = this;
                if (info && info.widgets_values) {
                    const keysWidget = node.widgets?.find(w => w.name === "keys_list");
                    if (keysWidget) {
                        let val = undefined;
                        if (typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                            val = info.widgets_values["keys_list"];
                        } else if (Array.isArray(info.widgets_values)) {
                            const idx = node.widgets.indexOf(keysWidget);
                            if (idx !== -1 && idx < info.widgets_values.length) {
                                val = info.widgets_values[idx];
                            }
                        }
                        if (val !== undefined) {
                            keysWidget.value = val;
                            if (keysWidget.inputEl) {
                                keysWidget.inputEl.value = val;
                            }
                        }
                    }
                }
                setTimeout(() => {
                    updateContainerKeysVisibility(node);
                }, 20);
            });

            const onExecuted = nodeType.prototype.onExecuted;
            nodeType.prototype.onExecuted = function (message) {
                if (onExecuted) onExecuted.apply(this, arguments);
                if (message && message.keys_list) {
                    const keysWidget = this.widgets?.find(w => w.name === "keys_list");
                    if (keysWidget) {
                        keysWidget.value = message.keys_list[0];
                        if (keysWidget.inputEl) {
                            keysWidget.inputEl.value = message.keys_list[0];
                        }
                        this.graph?.setDirtyCanvas(true);
                    }
                }
            };
        }

        if (nodeData.name === "ContainerElementWriter") {
            if (nodeData.input && nodeData.input.required) {
                if (nodeData.input.required.container) nodeData.input.required.container[0] = "*";
                if (nodeData.input.required.value) nodeData.input.required.value[0] = "*";
            }
            if (nodeData.output) {
                nodeData.output[0] = "*";
            }

            chainCallback(nodeType.prototype, "onNodeCreated", function () {
                const node = this;

                // 纯前端动态创建只读多行文本框 keys_list（不经由后端声明，无输入连线插槽）
                let keysWidget = node.widgets?.find(w => w.name === "keys_list");
                if (!keysWidget) {
                    if (app.widgets?.STRING) {
                        app.widgets.STRING(node, "keys_list", ["STRING", { multiline: true }], app);
                        keysWidget = node.widgets[node.widgets.length - 1];
                    } else if (node.addWidget) {
                        keysWidget = node.addWidget("text", "keys_list", "", () => { }, { multiline: true });
                    }
                }
                if (keysWidget) {
                    keysWidget.name = "keys_list";
                    if (keysWidget.inputEl) {
                        keysWidget.inputEl.readOnly = true;
                        keysWidget.inputEl.placeholder = T("键名预览");
                    }
                }

                const typeWidget = node.widgets?.find(w => w.name === "container_type");
                if (typeWidget) {
                    chainCallback(typeWidget, "callback", function (val) {
                        if (val !== undefined) typeWidget.value = val;
                        updateContainerKeysVisibility(node);
                    });
                }

                setTimeout(() => {
                    updateContainerKeysVisibility(node);
                }, 20);
            });

            chainCallback(nodeType.prototype, "onSerialize", function (info) {
                if (!this.widgets || !info) return;
                const keysWidget = this.widgets.find(w => w.name === "keys_list");
                if (keysWidget && info.widgets_values && typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                    info.widgets_values["keys_list"] = keysWidget.value;
                }
            });

            chainCallback(nodeType.prototype, "onConfigure", function (info) {
                const node = this;
                if (info && info.widgets_values) {
                    const keysWidget = node.widgets?.find(w => w.name === "keys_list");
                    if (keysWidget) {
                        let val = undefined;
                        if (typeof info.widgets_values === "object" && !Array.isArray(info.widgets_values)) {
                            val = info.widgets_values["keys_list"];
                        } else if (Array.isArray(info.widgets_values)) {
                            const idx = node.widgets.indexOf(keysWidget);
                            if (idx !== -1 && idx < info.widgets_values.length) {
                                val = info.widgets_values[idx];
                            }
                        }
                        if (val !== undefined) {
                            keysWidget.value = val;
                            if (keysWidget.inputEl) {
                                keysWidget.inputEl.value = val;
                            }
                        }
                    }
                }
                setTimeout(() => {
                    updateContainerKeysVisibility(node);
                }, 20);
            });

            const onExecuted = nodeType.prototype.onExecuted;
            nodeType.prototype.onExecuted = function (message) {
                if (onExecuted) onExecuted.apply(this, arguments);
                if (message && message.keys_list) {
                    const keysWidget = this.widgets?.find(w => w.name === "keys_list");
                    if (keysWidget) {
                        keysWidget.value = message.keys_list[0];
                        if (keysWidget.inputEl) {
                            keysWidget.inputEl.value = message.keys_list[0];
                        }
                        this.graph?.setDirtyCanvas(true);
                    }
                }
            };
        }

        // ================= 【三点八】 Pose 编辑器：注入编辑按钮 =================
        if (nodeData.name === "UniversalPoseEditor") {

            // 🌟 核心：拦截后端返回的图片路径与更新关键点JSON
            const onExecutedEditor = nodeType.prototype.onExecuted;
            nodeType.prototype.onExecuted = function (message) {
                if (onExecutedEditor) onExecutedEditor.apply(this, arguments);
                if (message) {
                    if (message.background_image) {
                        this.properties = this.properties || {};
                        const filenames = message.background_image.map(img => img.filename);
                        this.properties.bg_image_paths = filenames;
                        this.properties.bg_image_path = filenames[0] || null;
                    }
                    if (message.keypoint_json) {
                        const jsonWidget = this.widgets.find(w => w.name === "pose_json");
                        if (jsonWidget) {
                            // 仅在主动触发更新，或文本框本身无有效内容时，才做覆盖
                            if (this.properties?.force_update_keypoints || !jsonWidget.value || jsonWidget.value.trim() === "") {
                                let jsonVal = message.keypoint_json;
                                if (Array.isArray(jsonVal)) {
                                    // 兼容处理：如果是单字符数组则join，如果是单元素字符串数组则取第0个
                                    if (jsonVal.length > 1 && jsonVal.every(item => typeof item === 'string' && item.length === 1)) {
                                        jsonVal = jsonVal.join('');
                                    } else {
                                        jsonVal = jsonVal[0];
                                    }
                                }
                                jsonWidget.value = jsonVal;
                                if (jsonWidget.callback) {
                                    jsonWidget.callback(jsonWidget.value);
                                }
                            }
                        }
                        // 消费标志位
                        if (this.properties) {
                            this.properties.force_update_keypoints = false;
                        }
                    }
                }
            };

            const onNodeCreatedEditor = nodeType.prototype.onNodeCreated;
            nodeType.prototype.onNodeCreated = function () {
                if (onNodeCreatedEditor) onNodeCreatedEditor.apply(this, arguments);

                // 🌟 核心：初始化全量状态持久化记忆树
                // 这里的数据会随着 ComfyUI 工作流保存到 .json 中，永不丢失
                this.properties = this.properties || {};
                this.properties.force_update_keypoints = false; // 初始化主动触发标志为 false
                this.properties.editor_state = this.properties.editor_state || {
                    zoom: { w: 512, h: 512, mode: "自适应", align: "居中", x: 0, y: 0, collapsed: false },
                    bg: { opacity: 0.5, w: 512, h: 512, x: 0, y: 0, auto_mode: "自适应", auto_align: "居中", collapsed: false, drag_mode: false },
                    ui: { point_size: 4, threshold: 0.3, connect_feet: true, pose_opacity: 1.0, left_panel_width: (window.DataTool && window.DataTool.PANEL_CONFIG ? window.DataTool.PANEL_CONFIG.DEFAULT_WIDTH : 520), tree_expanded: {} },
                    add_pose: { hand: false, face: false, face_pts: "70", foot: false, foot_pts: "3" }
                };

                // 注入更新关键点按钮
                const updateBtn = this.addWidget("button", T("🔄 更新关键点"), "update_pose_btn", async () => {
                    const btn = updateBtn;
                    const oldText = btn.label || T("🔄 更新关键点");
                    btn.label = T("获取中...");
                    app.canvas.draw(true, true);

                    try {
                        // 标记此次执行为用户主动触发拉取更新
                        this.properties = this.properties || {};
                        this.properties.force_update_keypoints = true;

                        const p = await app.graphToPrompt();
                        const prompt = p.output;

                        // 顺藤摸瓜：仅保留当前节点及其祖先节点
                        const keep_ids = new Set();
                        const trace = (id) => {
                            if (keep_ids.has(id)) return;
                            keep_ids.add(id);
                            const n = prompt[id];
                            if (n && n.inputs) {
                                for (let k in n.inputs) {
                                    let v = n.inputs[k];
                                    if (Array.isArray(v) && v.length >= 1) trace(String(v[0]));
                                }
                            }
                        };
                        trace(String(this.id));
                        for (let k in prompt) { if (!keep_ids.has(k)) delete prompt[k]; }

                        const executeHandler = (e) => {
                            if (e.type === "executed" && String(e.detail.node) === String(this.id)) {
                                api.removeEventListener("executed", executeHandler);
                                api.removeEventListener("execution_cached", executeHandler);
                                btn.label = oldText;
                                app.canvas.draw(true, true);
                            } else if (e.type === "execution_cached" && e.detail.nodes.includes(String(this.id))) {
                                api.removeEventListener("executed", executeHandler);
                                api.removeEventListener("execution_cached", executeHandler);
                                btn.label = oldText;
                                app.canvas.draw(true, true);
                            }
                        };

                        api.addEventListener("executed", executeHandler);
                        api.addEventListener("execution_cached", executeHandler);

                        const res = await fetch(window.location.pathname.replace(/\/$/, '') + '/prompt', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ client_id: api.clientId, prompt: prompt, extra_data: p.workflow })
                        });

                        if (!res.ok) {
                            api.removeEventListener("executed", executeHandler);
                            api.removeEventListener("execution_cached", executeHandler);
                            throw new Error(T("请求被拒绝"));
                        }
                    } catch (e) {
                        alert(T("请求执行失败: ") + e);
                        btn.label = oldText;
                        app.canvas.draw(true, true);
                    }
                });

                // 注入触发按钮
                this.addWidget("button", T("✏️ 编辑关键点"), "edit_pose_btn", () => {
                    const jsonWidget = this.widgets.find(w => w.name === "pose_json");
                    if (!jsonWidget) return;

                    let poseData;

                    // 如果文本框是空的，自动生成一个标准的 512x512 空白画布结构
                    if (!jsonWidget.value || jsonWidget.value.trim() === "") {
                        poseData = { canvas_width: 512, canvas_height: 512, people: [] };
                    } else {
                        try {
                            poseData = JSON.parse(jsonWidget.value);
                        } catch (e) {
                            alert(T("❌ 无法打开编辑器：文本框中的 JSON 格式无效，请检查！") + "\n" + e.message);
                            return;
                        }
                    }

                    // 兼容带数组外壳的单帧数据
                    if (Array.isArray(poseData)) {
                        if (poseData.length === 1) {
                            poseData = poseData[0];
                        } else {
                            alert(T("❌ 无法打开编辑器：检测到多帧序列(批次)数据！目前仅支持编辑单帧 JSON。"));
                            return;
                        }
                    }

                    if (!poseData || typeof poseData !== 'object' || !poseData.people) {
                        alert(T("❌ 无法打开编辑器：数据格式不正确，缺少 'people' 键。"));
                        return;
                    }

                    // 启动弹窗编辑器
                    window.DataTool.openUniversalPoseEditor(this, poseData);
                });

                setTimeout(() => {
                    const sz = this.computeSize();
                    if (this.size[0] < sz[0] || this.size[1] < sz[1]) {
                        this.setSize([Math.max(this.size[0], sz[0]), Math.max(this.size[1], sz[1])]);
                    }
                }, 100);
            };
        }

        // ================= 【四】 动态界面翻译与悬浮面板引擎 =================
        // 🔥 每个节点类型注册时都重新读取一次，确保拿到用户当前选择的语言
        const isZH = detectIsZH();

        // 动态去全局字典里拿当前节点的翻译数据
        const tData = isZH ? window.DataTool_I18N.ZH[nodeData.name] : window.DataTool_I18N.EN[nodeData.name];
        if (!tData) return;

        if (tData.title) { // 🔥 去掉 isZH && 限制：英文模式下也要同步更新节点搜索面板里的显示名
            nodeData.display_name = tData.title;
        }

        const applyTranslations = (node) => {
            if (node.widgets) {
                for (let w of node.widgets) {
                    if (tData.widgets && tData.widgets[w.name]) {
                        w.label = tData.widgets[w.name];
                    }
                }
            }
            if (tData.slot_labels) {
                if (node.inputs) {
                    for (let slot of node.inputs) {
                        if (tData.slot_labels[slot.name]) {
                            // 静态精确匹配
                            slot.label = tData.slot_labels[slot.name];
                        } else if (slot.name.match(/^data_\d+$/) && tData.slot_labels["data_*"]) {
                            // 动态端口通配符匹配 (拦截 data_2, data_3...)
                            const num = slot.name.split("_")[1];
                            slot.label = tData.slot_labels["data_*"].replace("{N}", num);
                        }
                    }
                }
                if (node.outputs) {
                    for (let slot of node.outputs) {
                        if (tData.slot_labels[slot.name]) slot.label = tData.slot_labels[slot.name];
                    }
                }
            }
        };

        const onNodeCreatedI18N = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            if (onNodeCreatedI18N) onNodeCreatedI18N.apply(this, arguments);
            if (tData.title) this.title = tData.title;

            applyTranslations(this);

            if (tData.help) {
                this.helpPanel = document.createElement("div");
                Object.assign(this.helpPanel.style, {
                    position: "absolute",
                    display: "none",
                    width: "340px",
                    maxHeight: "500px",
                    overflowY: "auto",
                    backgroundColor: "rgba(30, 30, 30, 0.95)",
                    border: "1px solid #555",
                    borderRadius: "8px",
                    padding: "15px",
                    color: "#eee",
                    fontSize: "13px",
                    lineHeight: "1.4",
                    boxShadow: "0px 4px 12px rgba(0,0,0,0.5)",
                    zIndex: "1000",
                    pointerEvents: "auto",
                });
                this.helpPanel.innerHTML = tData.help;
                document.body.appendChild(this.helpPanel);
            }
        };

        const onConfigure = nodeType.prototype.onConfigure;
        nodeType.prototype.onConfigure = function (info) {
            if (onConfigure) onConfigure.apply(this, arguments);
            applyTranslations(this);
        };

        const onDrawForeground = nodeType.prototype.onDrawForeground;
        nodeType.prototype.onDrawForeground = function (ctx) {
            const r = onDrawForeground ? onDrawForeground.apply(this, arguments) : undefined;
            if (!tData.help) return r;

            if (this.flags?.collapsed) {
                if (this.helpPanel) this.helpPanel.style.display = "none";
                return r;
            }

            ctx.save();
            ctx.font = "bold 18px Arial";
            ctx.fillStyle = "#888";
            ctx.fillText("?", this.size[0] - 22, -6);
            ctx.restore();

            if (this.helpPanel && this.helpPanel.style.display !== "none") {
                const canvas = app.canvas;
                const nodeBounding = this.getBounding();
                const screenPos = canvas.canvas.getBoundingClientRect();

                const rightEdgeX = nodeBounding[0] + nodeBounding[2] + 15;
                const topEdgeY = nodeBounding[1];

                const posX = screenPos.left + (rightEdgeX + canvas.ds.offset[0]) * canvas.ds.scale;
                const posY = screenPos.top + (topEdgeY + canvas.ds.offset[1]) * canvas.ds.scale;

                this.helpPanel.style.left = posX + "px";
                this.helpPanel.style.top = posY + "px";
                const scaleFactor = Math.max(0.6, Math.min(1.2, canvas.ds.scale));
                this.helpPanel.style.transform = `scale(${scaleFactor})`;
                this.helpPanel.style.transformOrigin = "top left";
            }
            return r;
        };

        const onMouseDown = nodeType.prototype.onMouseDown;
        nodeType.prototype.onMouseDown = function (e, pos, canvas) {
            if (!tData.help) return onMouseDown ? onMouseDown.apply(this, arguments) : false;
            if (this.flags?.collapsed) return onMouseDown ? onMouseDown.apply(this, arguments) : false;

            if (pos[1] < 0 && pos[0] > this.size[0] - 30) {
                if (this.helpPanel) {
                    this.helpPanel.style.display = this.helpPanel.style.display === "none" ? "block" : "none";
                }
                return true;
            }
            return onMouseDown ? onMouseDown.apply(this, arguments) : false;
        };

        const onRemovedI18N = nodeType.prototype.onRemoved;
        nodeType.prototype.onRemoved = function () {
            if (this.helpPanel) this.helpPanel.remove();
            if (onRemovedI18N) onRemovedI18N.apply(this, arguments);
        };
    }
});