// =========================================================================
// ✏️ 通用型 Pose 编辑器 - 节点逻辑、通信调度与弹窗引擎
// =========================================================================

import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

// 🔥 懒加载安全翻译机：免疫任何由于 ComfyUI 文件加载顺序导致找不到变量的错误
const T = (text) => window.DataTool_I18N_UI && window.DataTool_I18N_UI.T ? window.DataTool_I18N_UI.T(text) : text;

window.DataTool = window.DataTool || {};

// ⚙️ 左侧面板与分割线位置配置参数（调整这里的数值即可集中控制全部限位与默认宽度）
window.DataTool.PANEL_CONFIG = {
    DEFAULT_WIDTH: 550, // 👈 分割线初始化宽度 (px)
    MIN_WIDTH: 480,     // 👈 分割线左限位（最小宽度 px）
    MAX_WIDTH: 850      // 👈 分割线右限位（最大宽度 px）
};
const PANEL_CONFIG = window.DataTool.PANEL_CONFIG;

const DEFAULT_FINGER_BASE_POS = [
    [-16, -8, 14], // 拇指 [X, Y, Z]
    [-14, -2, 61], // 食指
    [0, 0, 65],    // 中指
    [14, -1, 61],  // 无名指
    [26, -3, 53]   // 小指
];

const DEFAULT_FINGER_PROPORTIONS = [
    [0.36, 0.34, 0.30], // 拇指 [1节, 2节, 3节]
    [0.47, 0.32, 0.21], // 食指
    [0.47, 0.32, 0.21], // 中指
    [0.47, 0.32, 0.21], // 无名指
    [0.47, 0.32, 0.21]  // 小指
];

const DEFAULT_FINGER_BASE_LENGTHS = [62.0, 64.0, 70.0, 64.0, 53.0]; // 拇指, 食指, 中指, 无名指, 小指 默认绝对数学长度

const DEFAULT_FINGER_BASE_ORIENT = [
    [-30, 10, 55], // 拇指 [Y偏航, X俯仰, Z扭曲]
    [-4, 0, 2],    // 食指
    [0, 0, 0],     // 中指
    [4, 0, -2],    // 无名指
    [8, 0, -5]     // 小指
];

window.DataTool.openUniversalPoseEditor = function (node, poseData) {
    node.properties = node.properties || {};
    node.properties.editor_state = node.properties.editor_state || {
        zoom: { w: 512, h: 512, mode: "自适应", align: "居中", x: 0, y: 0, collapsed: false },
        bg: { opacity: 1.0, global_opacity: 0.5, w: 512, h: 512, x: 0, y: 0, auto_mode: "自适应", auto_align: "居中", collapsed: false, drag_mode: false },
        bg_layers: [],
        active_bg_layer_idx: 0,
        ui: { point_size: 4, threshold: 0.3, connect_feet: true, pose_opacity: 1.0, left_panel_width: PANEL_CONFIG.DEFAULT_WIDTH, tree_expanded: {} },
        add_pose: { hand: false, face: false, face_pts: "70", foot: false, foot_pts: "3" }
    };
    const state = node.properties.editor_state;
    state.bg = state.bg || {};
    if (state.bg.global_opacity === undefined) state.bg.global_opacity = 0.5;
    if (state.bg.opacity === undefined) state.bg.opacity = 1.0;
    state.bg_layers = state.bg_layers || [];
    if (state.active_bg_layer_idx === undefined || state.active_bg_layer_idx < 0) state.active_bg_layer_idx = 0;
    state.ui = state.ui || {};
    if (!state.ui.left_panel_width || state.ui.left_panel_width < PANEL_CONFIG.MIN_WIDTH) state.ui.left_panel_width = PANEL_CONFIG.MIN_WIDTH;
    if (state.ui.left_panel_width > PANEL_CONFIG.MAX_WIDTH) state.ui.left_panel_width = PANEL_CONFIG.MAX_WIDTH;
    if (!state.ui.tree_expanded) state.ui.tree_expanded = {};

    // 创建全屏遮罩与模态框
    const modal = document.createElement("div");
    Object.assign(modal.style, {
        position: "fixed", top: "0", left: "0", width: "100vw", height: "100vh",
        background: "rgba(0, 0, 0, 0.7)", zIndex: "9999", display: "flex",
        justifyContent: "center", alignItems: "center", fontFamily: "sans-serif",
        color: "#ddd", fontSize: "14px", outline: "none"
    });
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.tabIndex = -1;
    const previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // 选项字典生成器 (值保留中文逻辑供底层计算，但显示使用 T() 翻译)
    const modeOptions = ["自适应", "拉伸", "裁切", "保持", "对齐高度", "对齐宽度"];
    const alignOptions = ["居中", "上对齐", "下对齐", "左对齐", "右对齐", "左上", "右上", "左下", "右下"];
    const makeSelect = (options, selected) => options.map(o => `<option value="${o}" ${o === selected ? 'selected' : ''}>${T(o)}</option>`).join('');

    const RESET_ICON_SVG = `<svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`;

    modal.innerHTML = `
        <style>
            #dt-pose-editor-modal input[type="number"]::-webkit-inner-spin-button,
            #dt-pose-editor-modal input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
            #dt-pose-editor-modal input[type="number"] { -moz-appearance: textfield; }
            #dt-pose-editor-modal summary::-webkit-details-marker { display: none; }
            #dt-pose-editor-modal summary { list-style: none; }
            #dt-pose-editor-modal input:focus {
                background-color: #0c0c0c !important;
                border-color: #777 !important;
                outline: none !important;
            }
            #dt-pose-editor-modal .dt-3d-flex-cell:focus,
            #dt-pose-editor-modal .dt-3d-cell:focus {
                background-color: #0b1a0d !important;
                border-color: #66bb6a !important;
                color: #a5d6a7 !important;
                outline: none !important;
            }
            #dt-pose-editor-modal .dt-input-with-reset {
                position: relative;
                display: flex;
                align-items: center;
                width: 100%;
                height: 100%;
                min-width: 0;
            }
            #dt-pose-editor-modal .dt-input-reset-btn {
                position: absolute;
                right: 2px;
                top: 50%;
                transform: translateY(-50%);
                background: transparent;
                border: none;
                color: #666;
                cursor: pointer;
                padding: 0;
                width: 12px;
                height: 12px;
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 5;
                transition: color 0.15s, opacity 0.15s;
                opacity: 0.65;
            }
            #dt-pose-editor-modal .dt-input-reset-btn:hover {
                color: #4CAF50 !important;
                opacity: 1 !important;
            }
            #dt-pose-editor-modal .dt-preset-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 5px 8px;
                font-size: 12px;
                color: #ddd;
                cursor: pointer;
                border-bottom: 1px solid #333;
                background: transparent;
                transition: background 0.15s, color 0.15s;
            }
            #dt-pose-editor-modal .dt-preset-item:hover {
                background: rgba(255, 255, 255, 0.1) !important;
                color: #fff;
            }
            #dt-pose-editor-modal .dt-preset-item.dt-preset-active {
                color: #4CAF50 !important;
                background: rgba(76, 175, 80, 0.15) !important;
                font-weight: 500;
            }
            #dt-pose-editor-modal .dt-preset-item.dt-preset-active:hover {
                background: rgba(76, 175, 80, 0.25) !important;
            }
        </style>
        <div id="dt-pose-editor-modal" style="width: 92%; height: 92%; background: #222; border-radius: 8px; display: flex; flex-direction: row; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.6);">
            
            <div id="dt-left-panel" style="width: ${state.ui.left_panel_width || PANEL_CONFIG.DEFAULT_WIDTH}px; min-width: ${PANEL_CONFIG.MIN_WIDTH}px; max-width: ${PANEL_CONFIG.MAX_WIDTH}px; height: 100%; background: #2a2a2a; display: block; overflow-y: auto; overflow-x: hidden;">
                
                <div style="border-bottom: 3px solid #000; flex-shrink: 0;">
                    <div id="dt-z-header" style="padding: 10px; background: #333; cursor: pointer; font-weight: bold; font-size: 16px; user-select: none; display: flex; justify-content: space-between;">
                        <span>${T("画布缩放控制")}</span><span id="dt-z-icon">${state.zoom.collapsed ? '<' : 'v'}</span>
                    </div>
                    <div id="dt-z-content" style="padding: 10px; display: ${state.zoom.collapsed ? 'none' : 'block'};">
                        <div style="display: flex; gap: 10px; margin-bottom: 8px;">
                            <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("宽:")} <input type="number" id="dt-z-w" value="${state.zoom.w}" style="width:80px; background:#111; color:#fff; border:1px solid #555; padding:3px;"></label>
                            <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("高:")} <input type="number" id="dt-z-h" value="${state.zoom.h}" style="width:80px; background:#111; color:#fff; border:1px solid #555; padding:3px;"></label>
                        </div>
                        <div style="margin-bottom: 8px;">
                            <label style="display:flex; align-items:center;">${T("策略:")} <select id="dt-z-mode" style="flex:1; margin-left:5px; background:#111; color:#fff; border:1px solid #555; padding:3px;">${makeSelect(modeOptions, state.zoom.mode)}</select></label>
                        </div>
                        <div style="margin-bottom: 8px;">
                            <label style="display:flex; align-items:center;">${T("对齐:")} <select id="dt-z-align" style="flex:1; margin-left:5px; background:#111; color:#fff; border:1px solid #555; padding:3px;">${makeSelect(alignOptions, state.zoom.align)}</select></label>
                        </div>
                        <div style="display: flex; gap: 10px; margin-bottom: 10px;">
                            <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("X偏移:")} <input type="number" id="dt-z-x" value="${state.zoom.x}" style="width:80px; background:#111; color:#fff; border:1px solid #555; padding:3px;"></label>
                            <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("Y偏移:")} <input type="number" id="dt-z-y" value="${state.zoom.y}" style="width:80px; background:#111; color:#fff; border:1px solid #555; padding:3px;"></label>
                        </div>
                        <div style="display: flex; gap: 10px;">
                            <button id="dt-z-apply" style="flex:1; padding:6px; background:#4CAF50; color:#fff; border:none; border-radius:3px; cursor:pointer;">${T("应用")}</button>
                            <button id="dt-z-reset" style="flex:1; padding:6px; background:#f44336; color:#fff; border:none; border-radius:3px; cursor:pointer;">${T("复位")}</button>
                        </div>
                    </div>
                </div>

                <div style="border-bottom: 3px solid #000; flex-shrink: 0;">
                    <div id="dt-b-header" style="padding: 10px; background: #333; cursor: pointer; font-weight: bold; font-size: 16px; user-select: none; display: flex; justify-content: space-between;">
                        <span>${T("背景底图控制")}</span><span id="dt-b-icon">${state.bg.collapsed ? '<' : 'v'}</span>
                    </div>
                    <div id="dt-b-content" style="padding: 10px; display: ${state.bg.collapsed ? 'none' : 'block'};">
                        <div style="display: flex; gap: 10px; align-items: stretch;">
                            <!-- 左侧：选中图层属性调节区 (宽度自适应压缩，保持原版字号与按钮高度) -->
                            <div style="flex: 1; min-width: 0; display: flex; flex-direction: column;">
                                <div style="display: flex; gap: 10px; margin-bottom: 10px;">
                                    <button id="dt-b-load" style="flex:1; padding:6px; background:#2196F3; color:#fff; border:none; border-radius:3px; cursor:pointer;">${T("加载背景底图")}</button>
                                    <button id="dt-b-drag" style="flex:1; padding:6px; background:${state.bg.drag_mode ? '#ff9800' : '#555'}; color:#fff; border:none; border-radius:3px; cursor:pointer;">${T("拖动底图: ")} ${state.bg.drag_mode ? T("开") : T("关")}</button>
                                </div>
                                <div style="margin-bottom: 10px;">
                                    <label style="display:flex; align-items:center;">${T("不透明度:")}
                                        <input type="range" id="dt-b-op-slider" min="0" max="1" step="0.05" value="${state.bg.opacity}" style="flex:1; margin-left:10px;">
                                        <input type="number" id="dt-b-op-num" min="0" max="1" step="0.05" value="${state.bg.opacity}" style="width: 55px; margin-left:8px; background:#111; color:#fff; border:1px solid #555; padding:3px; text-align:center;">
                                    </label>
                                </div>
                                <div style="display: flex; gap: 10px; margin-bottom: 8px;">
                                    <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("宽:")} <input type="number" id="dt-b-w" value="${state.bg.w}" style="width:70px; background:#111; color:#fff; border:1px solid #555; padding:3px; text-align:center;"></label>
                                    <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("高:")} <input type="number" id="dt-b-h" value="${state.bg.h}" style="width:70px; background:#111; color:#fff; border:1px solid #555; padding:3px; text-align:center;"></label>
                                </div>
                                <div style="display: flex; gap: 10px; margin-bottom: 12px;">
                                    <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("X偏移:")} <input type="number" id="dt-b-x" value="${state.bg.x}" style="width:70px; background:#111; color:#fff; border:1px solid #555; padding:3px; text-align:center;"></label>
                                    <label style="flex:1; display:flex; justify-content:space-between; align-items:center;">${T("Y偏移:")} <input type="number" id="dt-b-y" value="${state.bg.y}" style="width:70px; background:#111; color:#fff; border:1px solid #555; padding:3px; text-align:center;"></label>
                                </div>
                                
                                <div style="padding: 10px; background: #222; border-radius: 4px; border: 1px dashed #444;">
                                    <div style="text-align: center; margin-bottom: 8px; color: #aaa; font-size:12px;">${T("-- 自动对齐画布 --")}</div>
                                    <div style="margin-bottom: 8px;">
                                        <label style="display:flex; align-items:center;">${T("策略:")} <select id="dt-b-auto-mode" style="flex:1; margin-left:5px; background:#111; color:#fff; border:1px solid #555; padding:3px;">${makeSelect(modeOptions, state.bg.auto_mode)}</select></label>
                                    </div>
                                    <div style="margin-bottom: 10px;">
                                        <label style="display:flex; align-items:center;">${T("对齐:")} <select id="dt-b-auto-align" style="flex:1; margin-left:5px; background:#111; color:#fff; border:1px solid #555; padding:3px;">${makeSelect(alignOptions, state.bg.auto_align)}</select></label>
                                    </div>
                                    <button id="dt-b-auto-apply" style="width:100%; padding:6px; background:#607D8B; color:#fff; border:none; border-radius:3px; cursor:pointer;">${T("应用")}</button>
                                </div>
                            </div>

                            <!-- 右侧：总不透明度 + 背景图列表框 -->
                            <div style="width: 145px; flex-shrink: 0; display: flex; flex-direction: column; gap: 8px;">
                                <!-- 总不透明度控制区 (在列表框上方) -->
                                <div style="display: flex; flex-direction: column; gap: 4px;">
                                    <div style="display: flex; justify-content: space-between; align-items: center;">
                                        <span style="font-size: 12px; color: #ccc; white-space: nowrap;">${T("总不透明度:")}</span>
                                        <input type="number" id="dt-bg-global-op-num" min="0" max="1" step="0.05" value="${state.bg.global_opacity !== undefined ? state.bg.global_opacity : 0.5}" style="width: 48px; height: 20px; background: #111; color: #fff; border: 1px solid #555; padding: 1px 3px; font-size: 11px; text-align: center; border-radius: 2px;">
                                    </div>
                                    <div>
                                        <input type="range" id="dt-bg-global-op-slider" min="0" max="1" step="0.05" value="${state.bg.global_opacity !== undefined ? state.bg.global_opacity : 0.5}" style="width: 100%; height: 16px; margin: 0; display: block; cursor: pointer;">
                                    </div>
                                </div>

                                <!-- 背景图列表框 (Layer Panel) -->
                                <div id="dt-bg-layer-panel-box" style="flex: 1; min-height: 0; display: flex; flex-direction: column; background: #202020; border: 1px solid #444; border-radius: 4px; overflow: hidden; transition: all 0.2s;">
                                    <!-- 图层栏顶部标题 -->
                                    <div style="padding: 6px 8px; background: #2c2c2c; border-bottom: 1px solid #3c3c3c; display: flex; justify-content: space-between; align-items: center; font-weight: bold; color: #ccc;">
                                        <div style="display: flex; align-items: center; gap: 5px;">
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #2196F3;"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
                                            <span style="font-size: 13px;">${T("背景图列表")}</span>
                                        </div>
                                        <span id="dt-layer-count-badge" style="font-size: 11px; background: #444; color: #ddd; padding: 1px 6px; border-radius: 8px;">0</span>
                                    </div>

                                    <!-- 可滚动的图层条目列表容器 -->
                                    <div id="dt-layer-list" style="flex: 1; min-height: 160px; max-height: 230px; overflow-y: auto; overflow-x: hidden; padding: 6px; display: flex; flex-direction: column; gap: 4px; background: #181818;">
                                        <!-- 图层项目由 renderLayerList() 动态驱动填充 -->
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <div style="display: block; padding-bottom: 20px;">
                    <div style="padding: 10px; background: #333; font-weight: bold; font-size: 16px; user-select: none;">
                        ${T("关键点层级树")}
                    </div>
                    <div style="padding: 10px; border-bottom: 1px solid #444;">
                        <div style="background: #222; border-radius: 4px; border: 1px dashed #444; padding: 10px; display: flex; align-items: center; justify-content: space-between;">
                            <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap; font-size: 13px;">
                                <span style="color:#aaa; font-weight:bold; margin-right:5px; white-space:nowrap;">${T("新增pose:")}</span>
                                <label style="cursor:pointer; white-space:nowrap;"><input type="checkbox" id="dt-ap-hand" ${state.add_pose.hand ? 'checked' : ''}> ${T("手部")}</label>
                                <div style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
                                    <label style="cursor:pointer;"><input type="checkbox" id="dt-ap-face" ${state.add_pose.face ? 'checked' : ''}> ${T("面部")}</label>
                                    <select id="dt-ap-face-pts" style="background:#111; color:#fff; border:1px solid #555; padding:2px; cursor:pointer;">
                                        <option value="68" ${state.add_pose.face_pts === "68" ? 'selected' : ''}>${T("68(无瞳孔)")}</option>
                                        <option value="70" ${state.add_pose.face_pts === "70" ? 'selected' : ''}>${T("70(有瞳孔)")}</option>
                                    </select>
                                </div>
                                <div style="display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;">
                                    <label style="cursor:pointer;"><input type="checkbox" id="dt-ap-foot" ${state.add_pose.foot ? 'checked' : ''}> ${T("脚部")}</label>
                                    <select id="dt-ap-foot-pts" style="background:#111; color:#fff; border:1px solid #555; padding:2px; cursor:pointer;">
                                        <option value="1" ${state.add_pose.foot_pts === "1" ? 'selected' : ''}>${T("1点")}</option>
                                        <option value="3" ${state.add_pose.foot_pts === "3" ? 'selected' : ''}>${T("3点")}</option>
                                    </select>
                                </div>
                            </div>
                            <button id="dt-t-add" style="padding:6px 15px; background:#4CAF50; color:#fff; border:none; border-radius:3px; cursor:pointer; font-weight:bold;">${T("添加")}</button>
                        </div>
                    </div>
                    <div id="dt-tree-container" style="padding: 0 10px 20px 10px; background: #252525; box-sizing: border-box; width: 100%; max-width: 100%; position: relative; z-index: 5;">
                        <div style="text-align:center; color:#777; margin-top:20px; font-style:italic;">${T("(层级树引擎等待下一批次加载...)")}</div>
                    </div>
                </div>
            </div>

            <div id="dt-splitter" style="width: 6px; background: #444; cursor: col-resize; flex-shrink: 0; z-index: 10;"></div>

            <div style="flex: 1; min-width: 250px; display: flex; flex-direction: column; background: #1a1a1a; overflow: hidden;">
                
                <div style="min-height: 45px; border-bottom: 1px solid #444; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; padding: 6px 15px; background: #333; gap: 8px; box-sizing: border-box;">
                    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; flex: 1; min-width: 0;">
                        <label style="display:inline-flex; align-items:center; white-space:nowrap; flex-shrink:0; word-break:keep-all;">${T("点大小:")}
                            <input type="range" id="dt-ui-pts-slider" min="1" max="15" step="1" value="${state.ui.point_size}" style="width: 70px; margin-left:4px;">
                            <input type="number" id="dt-ui-pts-num" min="1" max="15" step="1" value="${state.ui.point_size}" style="width: 42px; margin-left:4px; background:#111; color:#fff; border:1px solid #555; padding:2px;">
                        </label>
                        <label style="display:inline-flex; align-items:center; white-space:nowrap; flex-shrink:0; word-break:keep-all;">${T("Pose不透明度:")}
                            <input type="range" id="dt-ui-pose-op-slider" min="0" max="1" step="0.05" value="${state.ui.pose_opacity}" style="width: 70px; margin-left:4px;">
                            <input type="number" id="dt-ui-pose-op-num" min="0" max="1" step="0.05" value="${state.ui.pose_opacity}" style="width: 50px; margin-left:4px; background:#111; color:#fff; border:1px solid #555; padding:2px;">
                        </label>
                        <label style="display:inline-flex; align-items:center; white-space:nowrap; flex-shrink:0; word-break:keep-all;">${T("阈值:")}
                            <input type="range" id="dt-ui-thresh-slider" min="0" max="1" step="0.01" value="${state.ui.threshold}" style="width: 70px; margin-left:4px;">
                            <input type="number" id="dt-ui-thresh-num" min="0" max="1" step="0.01" value="${state.ui.threshold}" style="width: 50px; margin-left:4px; background:#111; color:#fff; border:1px solid #555; padding:2px;">
                        </label>
                        <label style="display:inline-flex; align-items:center; white-space:nowrap; flex-shrink:0; word-break:keep-all; cursor:pointer;">
                            <input type="checkbox" id="dt-ui-conn-feet" ${state.ui.connect_feet ? 'checked' : ''} style="margin-right:4px; cursor:pointer;"> ${T("脚部连线")}
                        </label>
                    </div>
                    <div style="display: flex; gap: 10px; flex-shrink: 0; margin-left: auto;">
                        <button id="dt-btn-cancel" style="width: 90px; padding: 6px; background: #757575; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight:bold; white-space:nowrap;">${T("取消")}</button>
                        <button id="dt-btn-save" style="width: 90px; padding: 6px; background: #4CAF50; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight:bold; white-space:nowrap;">${T("确认保存")}</button>
                    </div>
                </div>
                
                <!-- Canvas 舞台容器与悬浮控制面板 -->
                <div id="dt-canvas-wrapper" style="flex: 1; position: relative; overflow: hidden; display: flex; justify-content: center; align-items: center;">
                    <canvas id="dt-canvas" style="background: #111; box-shadow: 0 0 15px rgba(0,0,0,0.8); z-index: 1;"></canvas>

                    <!-- 多选变换浮动面板 -->
                    <div id="dt-float-panel" style="position: absolute; top: 15px; right: 15px; background: rgba(34, 34, 34, 0.9); border: 1px solid #555; border-radius: 6px; padding: 10px; display: none; flex-direction: column; gap: 8px; z-index: 10; box-shadow: 0 4px 12px rgba(0,0,0,0.5); backdrop-filter: blur(4px);">
                        <div style="font-weight: bold; font-size: 13px; color: #ccc; text-align: center; margin-bottom: 4px; border-bottom: 1px solid #555; padding-bottom: 5px;">${T("多选变换控制")}</div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("锚点 X")}</span><input id="dt-fp-px" type="number" step="any" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("锚点 Y")}</span><input id="dt-fp-py" type="number" step="any" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("中心偏移 X")}</span><input id="dt-fp-ox" type="number" step="any" value="0.000" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("中心偏移 Y")}</span><input id="dt-fp-oy" type="number" step="any" value="0.000" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("旋转(°)")}</span><input id="dt-fp-rot" type="number" step="any" value="0.000" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("缩放 X")}</span><input id="dt-fp-sx" type="number" step="any" value="1.000" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("缩放 Y")}</span><input id="dt-fp-sy" type="number" step="any" value="1.000" style="width:70px; background:#111; color:#fff; border:1px solid #666; padding:2px;"></div>
                        <div style="display: flex; gap: 8px; align-items: center;"><span style="width:75px; font-size:12px; color:#aaa;">${T("同步缩放")}</span><input id="dt-fp-sync-scale" type="checkbox" style="cursor:pointer; margin-left:2px;"></div>
                        <div style="display: flex; gap: 8px; width: 100%; margin-top: 6px; border-top: 1px solid #444; padding-top: 8px;">
                            <button id="dt-fp-btn-reset" style="flex: 1; background: #3a3a3a; border: 1px solid #555; border-radius: 4px; color: #fff; font-size: 12px; padding: 5px 0; cursor: pointer; text-align: center; transition: background 0.2s;" onmouseover="this.style.background='#4a4a4a'" onmouseout="this.style.background='#3a3a3a'">${T("重设")}</button>
                            <button id="dt-fp-btn-revert" style="flex: 1; background: #3a3a3a; border: 1px solid #555; border-radius: 4px; color: #fff; font-size: 12px; padding: 5px 0; cursor: pointer; text-align: center; transition: background 0.2s;" onmouseover="this.style.background='#4a4a4a'" onmouseout="this.style.background='#3a3a3a'">${T("归位")}</button>
                        </div>
                    </div>

                    <!-- 3D 手部自定义控制面板 -->
                    <div id="dt-3d-hand-panel" style="position: absolute; top: 15px; right: 15px; background: rgba(30, 30, 30, 0.95); border: 1px solid #4CAF50; border-radius: 8px; padding: 12px 14px; display: none; flex-direction: column; gap: 10px; z-index: 25; box-shadow: 0 6px 20px rgba(0,0,0,0.6); backdrop-filter: blur(6px); width: 340px; max-height: calc(100% - 30px); overflow-y: auto; box-sizing: border-box; user-select: none;">

                        <!-- 总控区 -->
                        <div style="display: flex; flex-direction: column; gap: 6px; font-size: 12px;">
                            <!-- 面板标题与拖拽抓手 -->
                            <div id="dt-3d-panel-header" style="display: flex; align-items: center; justify-content: space-between; cursor: move; user-select: none; padding-bottom: 2px;">
                                <div style="font-weight: bold; color: #81C784; font-size: 13px;">${T("总控区")}</div>
                                <span style="color: #666; font-size: 11px; cursor: move;" title="${T("按住标题栏拖拽面板")}">⠿</span>
                            </div>

                            <!-- 第一行: 拍摄中心X, 拍摄中心Y -->
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("拍摄中心X (按住左右拖拽)")}">${T("拍摄中心X")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-camx-num" readonly value="256" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("拍摄中心X (按住左右拖拽)")}">
                                        <button id="dt-3d-camx-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("拍摄中心Y (按住左右拖拽)")}">${T("拍摄中心Y")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-camy-num" readonly value="256" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("拍摄中心Y (按住左右拖拽)")}">
                                        <button id="dt-3d-camy-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                            </div>

                            <!-- 第二行: 拍摄距离, 手部缩放 -->
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("拍摄距离 (像素, 按住左右拖拽)")}">${T("拍摄距离")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-dist-num" readonly value="2000" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("拍摄距离 (像素, 按住左右拖拽)")}">
                                        <button id="dt-3d-dist-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("整体 3D 尺寸 (按住左右拖拽)")}">${T("手部缩放")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-scaleg-num" readonly value="1.00" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("整体 3D 尺寸 (按住左右拖拽)")}">
                                        <button id="dt-3d-scaleg-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                            </div>

                            <!-- 第三行: 手部位置X, 手部位置Y -->
                            <div style="display: flex; gap: 8px; align-items: center;">
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("手根骨骼绝对X坐标 (按住左右拖拽)")}">${T("手部位置X")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-posx-num" readonly value="256" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("手根骨骼绝对X坐标 (按住左右拖拽)")}">
                                        <button id="dt-3d-posx-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="display: flex; align-items: center; flex: 1; min-width: 0; gap: 4px;">
                                    <span style="color: #bbb; flex: 1; text-align: left; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${T("手根骨骼绝对Y坐标 (按住左右拖拽)")}">${T("手部位置Y")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-posy-num" readonly value="256" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("手根骨骼绝对Y坐标 (按住左右拖拽)")}">
                                        <button id="dt-3d-posy-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                            </div>

                            <!-- 第四行: 手部类型 (无分割线，去除绿色高亮，左右手平分剩余区域) -->
                            <div style="display: flex; align-items: center; font-size: 12px; padding-top: 2px;">
                                <span style="color: #bbb; flex-shrink: 0; margin-right: 8px;">${T("手部类型:")}</span>
                                <div style="display: flex; flex: 1; align-items: center;">
                                    <label style="cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 4px; flex: 1; user-select: none; color: #eee;">
                                        <input type="radio" name="dt-3d-side" id="dt-3d-side-left" value="left"> ${T("左手")}
                                    </label>
                                    <label style="cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 4px; flex: 1; user-select: none; color: #eee;">
                                        <input type="radio" name="dt-3d-side" id="dt-3d-side-right" value="right"> ${T("右手")}
                                    </label>
                                </div>
                            </div>
                        </div>

                        <!-- 动作模板模块 -->
                        <div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                                <span style="font-weight: bold; color: #81C784; flex-shrink: 0;">${T("应用动作模板:")}</span>
                                <div id="dt-3d-pose-preset-dropdown" style="position: relative; flex: 1; min-width: 0;">
                                    <div id="dt-3d-pose-preset-trigger" style="display: flex; align-items: center; justify-content: space-between; background: #222; border: 1px solid #555; color: #fff; border-radius: 4px; font-size: 12px; padding: 2px 6px; cursor: pointer; user-select: none; height: 22px; box-sizing: border-box;">
                                        <span id="dt-3d-pose-preset-label" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${T("默认动作")}</span>
                                        <span style="font-size: 9px; color: #aaa; margin-left: 4px; flex-shrink: 0;">▼</span>
                                    </div>
                                    <div id="dt-3d-pose-preset-list" style="display: none; position: absolute; top: calc(100% + 2px); left: 0; right: 0; background: #222; border: 1px solid #555; border-radius: 4px; z-index: 1000; max-height: 180px; overflow-y: auto; box-shadow: 0 4px 12px rgba(0,0,0,0.6);">
                                    </div>
                                </div>
                            </div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                <span style="font-weight: bold; color: #81C784; flex-shrink: 0;">${T("保存动作模板:")}</span>
                                <input type="text" id="dt-3d-pose-preset-name" placeholder="${T("模板名称")}" style="flex: 1; min-width: 0; background: #222; border: 1px solid #555; color: #fff; border-radius: 4px; font-size: 11px; padding: 3px 5px; outline: none; height: 22px; box-sizing: border-box;">
                                <button id="dt-3d-pose-preset-save" style="background: #2e7d32; border: 1px solid #4caf50; color: #fff; border-radius: 4px; padding: 3px 8px; font-size: 11px; cursor: pointer; flex-shrink: 0; transition: background 0.2s;" onmouseover="this.style.background='#388e3c'" onmouseout="this.style.background='#2e7d32'">${T("保存/覆盖")}</button>
                            </div>
                        </div>

                        <!-- 手掌姿态 (偏航 / 俯仰 / 扭转) -->
                        <div style="display: flex; flex-direction: column; gap: 4px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                <span style="font-weight: bold; color: #81C784;">${T("手掌姿态")}</span>
                                <button id="dt-3d-palm-orient-reset-all" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置手掌姿态为默认值")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    <span>${T("重置")}</span>
                                </button>
                            </div>
                            <div style="display: flex; gap: 4px; align-items: center; background: rgba(0,0,0,0.2); padding: 5px 6px; border-radius: 4px; border: 1px solid #333;">
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("偏航")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-yaw-num" readonly value="0°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节")}">
                                        <button id="dt-3d-yaw-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("俯仰")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-pitch-num" readonly value="-90°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节")}">
                                        <button id="dt-3d-pitch-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("扭转")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-roll-num" readonly value="0°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节")}">
                                        <button id="dt-3d-roll-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- 拇指掌骨控制 (Thumb Metacarpal) 板块 -->
                        <div style="display: flex; flex-direction: column; gap: 4px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                <span style="font-weight: bold; color: #81C784;">${T("拇指掌骨控制")}</span>
                                <button id="dt-3d-thumb-meta-reset-all" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置拇指掌骨控制为 0°")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    <span>${T("重置")}</span>
                                </button>
                            </div>
                            <div style="display: flex; gap: 4px; align-items: center; background: rgba(0,0,0,0.2); padding: 5px 6px; border-radius: 4px; border: 1px solid #333;">
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("开合")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-thumb-spread" readonly value="0°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节开合角度")}">
                                        <button id="dt-3d-thumb-spread-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("对握")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-thumb-opp" readonly value="0°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节对握角度")}">
                                        <button id="dt-3d-thumb-opp-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("自旋")}:</span>
                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                        <input type="text" id="dt-3d-thumb-twist" readonly value="0°" style="width: 100%; height: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节自旋角度")}">
                                        <button id="dt-3d-thumb-twist-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- 掌弓控制 (Palm Arch) -->
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <span style="font-weight: bold; color: #81C784; flex-shrink: 0;">${T("掌弓控制")}</span>
                            <div class="dt-input-with-reset" style="width: 33.333%; height: 22px;">
                                <input type="text" id="dt-3d-palm-arch" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节掌弓控制角度 (小指绕手腕X轴旋转)")}">
                                <button id="dt-3d-palm-arch-reset" class="dt-input-reset-btn" title="${T("重置掌弓控制为 0°")}">${RESET_ICON_SVG}</button>
                            </div>
                        </div>

                        <!-- 指根摆动控制 (Abduction) 板块 -->
                        <div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                <span style="font-weight: bold; color: #81C784;">${T("四指侧摆")}</span>
                                <button id="dt-3d-abd-reset" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有摆动角为 0°")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    <span>${T("重置")}</span>
                                </button>
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; background: rgba(0,0,0,0.2); padding: 5px; border-radius: 4px; border: 1px solid #333;">
                                ${["食指", "中指", "无名指", "小指"].map((name, i) => {
        const fIdx = i + 1;
        return `
                                    <div style="display: flex; flex-direction: column; gap: 2px; align-items: center; min-width: 0;">
                                        <span style="font-size: 11px; color: #aaa;">${T(name)}</span>
                                        <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                            <input type="text" id="dt-3d-fabd-${fIdx}" class="dt-3d-abd-cell" data-f="${fIdx}" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节摆动角度")}">
                                            <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="abd" data-f="${fIdx}" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                        </div>
                                    </div>
                                    `;
    }).join('')}
                            </div>
                        </div>

                        <!-- 手指屈曲控制 (Flexion) 板块 -->
                        <div style="display: flex; flex-direction: column; gap: 6px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                <span style="font-weight: bold; color: #81C784;">${T("手指屈伸")}</span>
                                <button id="dt-3d-flex-reset-global" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有手指屈曲角度为 0°")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    <span>${T("重置")}</span>
                                </button>
                            </div>

                            <!-- 拇指单独屈曲控制排 (在四指表格外面) -->
                            <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; background: rgba(0,0,0,0.2); padding: 5px; border-radius: 4px; border: 1px solid #333;">
                                <div class="dt-3d-flex-row-hdr" data-row="0" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #aaa; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; user-select: none;" title="${T("全选拇指屈曲关节")}">
                                    <span>${T("拇指")}</span>
                                    <button class="dt-3d-flex-reset-row" data-row="0" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    </button>
                                </div>
                                <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                    <input type="text" id="dt-3d-fflex-0-0" class="dt-3d-flex-cell" data-f="0" data-j="0" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节屈曲角度")}">
                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="flex" data-f="0" data-j="0" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                </div>
                                <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                    <input type="text" id="dt-3d-fflex-0-1" class="dt-3d-flex-cell" data-f="0" data-j="1" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节屈曲角度")}">
                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="flex" data-f="0" data-j="1" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                </div>
                                <div style="width: 100%; height: 24px;"></div>
                            </div>

                            <!-- 四指屈曲控制表格 -->
                            <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; background: rgba(0,0,0,0.2); padding: 5px; border-radius: 4px; border: 1px solid #333;">
                                <!-- 表头 -->
                                <div id="dt-3d-flex-hdr-all" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; color: #aaa; font-size: 11px; user-select: none;" title="${T("点击全选/取消全选四指屈曲关节")}">
                                    <span>${T("全部")}</span>
                                    <button id="dt-3d-flex-reset-all" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'" title="${T("重置四指屈曲角度为 0°")}">
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    </button>
                                </div>
                                <div id="dt-3d-flex-hdr-col-0" class="dt-3d-flex-col-hdr" data-col="0" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; color: #aaa; font-size: 11px; user-select: none;" title="${T("全选指根关节 (MCP)")}">
                                    <span>${T("1节")}</span>
                                    <button class="dt-3d-flex-reset-col" data-col="0" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    </button>
                                </div>
                                <div id="dt-3d-flex-hdr-col-1" class="dt-3d-flex-col-hdr" data-col="1" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; color: #aaa; font-size: 11px; user-select: none;" title="${T("全选第一关节 (PIP)")}">
                                    <span>${T("2节")}</span>
                                    <button class="dt-3d-flex-reset-col" data-col="1" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    </button>
                                </div>
                                <div id="dt-3d-flex-hdr-col-2" class="dt-3d-flex-col-hdr" data-col="2" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; color: #aaa; font-size: 11px; user-select: none;" title="${T("全选第二关节 (DIP)")}">
                                    <span>${T("3节")}</span>
                                    <button class="dt-3d-flex-reset-col" data-col="2" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                    </button>
                                </div>

                                <!-- 食指、中指、无名指、小指 4 行 -->
                                ${["食指", "中指", "无名指", "小指"].map((name, i) => {
        const fIdx = i + 1;
        return `
                                    <div class="dt-3d-flex-row-hdr" data-row="${fIdx}" style="height: 24px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #aaa; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 3px; background: #222; user-select: none;" title="${T("全选" + name + "屈曲关节")}">
                                        <span>${T(name)}</span>
                                        <button class="dt-3d-flex-reset-row" data-row="${fIdx}" style="background: transparent; border: none; color: #888; padding: 0; width: 12px; height: 12px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                        </button>
                                    </div>
                                    <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                        <input type="text" id="dt-3d-fflex-${fIdx}-0" class="dt-3d-flex-cell" data-f="${fIdx}" data-j="0" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节屈曲角度")}">
                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="flex" data-f="${fIdx}" data-j="0" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                    <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                        <input type="text" id="dt-3d-fflex-${fIdx}-1" class="dt-3d-flex-cell" data-f="${fIdx}" data-j="1" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节屈曲角度")}">
                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="flex" data-f="${fIdx}" data-j="1" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                    <div class="dt-input-with-reset" style="width: 100%; height: 24px;">
                                        <input type="text" id="dt-3d-fflex-${fIdx}-2" class="dt-3d-flex-cell" data-f="${fIdx}" data-j="2" readonly value="0°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 12px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节屈曲角度")}">
                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="flex" data-f="${fIdx}" data-j="2" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                    </div>
                                    `;
    }).join('')}
                            </div>
                        </div>

                        <!-- 应用形状模板 -->
                        <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <span style="font-weight: bold; color: #81C784; flex-shrink: 0;">${T("应用形状模板:")}</span>
                            <div id="dt-3d-shape-preset-dropdown" style="position: relative; flex: 1; min-width: 0;">
                                <div id="dt-3d-shape-preset-trigger" style="display: flex; align-items: center; justify-content: space-between; background: #222; border: 1px solid #555; color: #fff; border-radius: 4px; font-size: 12px; padding: 2px 6px; cursor: pointer; user-select: none; height: 22px; box-sizing: border-box;">
                                    <span id="dt-3d-shape-preset-label" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${T("默认形状")}</span>
                                    <span style="font-size: 9px; color: #aaa; margin-left: 4px; flex-shrink: 0;">▼</span>
                                </div>
                                <div id="dt-3d-shape-preset-list" style="display: none; position: absolute; top: calc(100% + 2px); left: 0; right: 0; background: #222; border: 1px solid #555; border-radius: 4px; z-index: 1000; max-height: 180px; overflow-y: auto; box-shadow: 0 4px 12px rgba(0,0,0,0.6);">
                                </div>
                            </div>
                        </div>

                        <!-- 高级设置 (总下拉菜单) -->
                        <details style="border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                            <summary style="font-weight: bold; color: #81C784; cursor: pointer; user-select: none; outline: none; display: flex; align-items: center; justify-content: space-between; padding: 2px 0;">
                                <span>${T("手部形状设置")}</span>
                                <span style="font-size: 10px; color: #888;">▼</span>
                            </summary>
                            <div style="display: flex; flex-direction: column; gap: 10px; border-top: 1px solid #444; padding-top: 8px; margin-top: 6px;">

                                <!-- 保存形状模板 -->
                                <div style="display: flex; align-items: center; gap: 6px; font-size: 12px;">
                                    <span style="font-weight: bold; color: #81C784; flex-shrink: 0;">${T("保存形状模板:")}</span>
                                    <input type="text" id="dt-3d-shape-preset-name" placeholder="${T("模板名称")}" style="flex: 1; min-width: 0; background: #222; border: 1px solid #555; color: #fff; border-radius: 4px; font-size: 11px; padding: 3px 5px; outline: none; height: 22px; box-sizing: border-box;">
                                    <button id="dt-3d-shape-preset-save" style="background: #2e7d32; border: 1px solid #4caf50; color: #fff; border-radius: 4px; padding: 3px 8px; font-size: 11px; cursor: pointer; flex-shrink: 0; transition: background 0.2s;" onmouseover="this.style.background='#388e3c'" onmouseout="this.style.background='#2e7d32'">${T("保存/覆盖")}</button>
                                </div>

                                <!-- 子选项卡 1: 手指控制 -->
                                <details style="border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                                    <summary style="font-weight: bold; color: #81C784; cursor: pointer; user-select: none; outline: none; display: flex; align-items: center; justify-content: space-between; padding: 2px 0;">
                                        <span>${T("手指控制")}</span>
                                        <span style="font-size: 10px; color: #888;">▼</span>
                                    </summary>
                                    <div style="display: flex; flex-direction: column; gap: 8px; border-top: 1px solid #444; padding-top: 8px; margin-top: 6px;">

                                        <!-- 小标题: 手指总缩放与总长度 矩阵表格 -->
                                        <div style="display: flex; flex-direction: column; gap: 4px;">
                                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                                <span style="font-weight: bold; color: #aaa; font-size: 11px;">${T("手指总缩放与总长度")}</span>
                                                <button id="dt-3d-fsl-reset-all" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有手指总缩放与总长度为默认值")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    <span>${T("重置")}</span>
                                                </button>
                                            </div>
                                            <div style="display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) 1px minmax(0, 1.2fr); gap: 4px 8px; align-items: center; background: rgba(0,0,0,0.2); padding: 5px 6px; border-radius: 4px; border: 1px solid #333; position: relative;">
                                                <!-- 跨越全表贯穿的纵向单一直线分割线 -->
                                                <div style="grid-column: 3; grid-row: 1 / span 6; width: 1px; height: 100%; min-height: 165px; background: #444; justify-self: center;"></div>

                                                <!-- 第 1 行：表头 (空角块, 手指总缩放列头, 手指总长度列头) -->
                                                <div></div>
                                                <div id="dt-3d-fsl-hdr-col-scale" class="dt-3d-fsl-col-hdr" data-col="scale" style="height: 26px; width: 100%; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 4px; margin: 0; background: #222; color: #aaa; font-size: 11px; user-select: none; min-width: 0;" title="${T("点击全选所有手指总缩放")}">
                                                    <span>${T("总缩放")}</span>
                                                    <button id="dt-3d-fscaletot-reset" class="dt-3d-fsl-reset-col" data-col="scale" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置所有手指总缩放为 1.00")}">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    </button>
                                                </div>
                                                <div id="dt-3d-fsl-hdr-col-len" class="dt-3d-fsl-col-hdr" data-col="len" style="height: 26px; width: 100%; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 4px; margin: 0; background: #222; color: #aaa; font-size: 11px; user-select: none; min-width: 0;" title="${T("点击全选所有手指总长度")}">
                                                    <span>${T("总长度")}</span>
                                                    <button id="dt-3d-ftotallen-reset" class="dt-3d-fsl-reset-col" data-col="len" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置所有手指总长度为默认值")}">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    </button>
                                                </div>

                                                <!-- 第 2-6 行：5 行手指 (拇指, 食指, 中指, 无名指, 小指) 打平放入同一 Grid 容器以实现全局对齐 -->
                                                ${["拇指", "食指", "中指", "无名指", "小指"].map((fullName, fIdx) => `
                                                    <div style="height: 26px; box-sizing: border-box; display: flex; align-items: center; font-size: 11px; color: #aaa; padding: 0 4px; user-select: none; min-width: 0;">
                                                        <span>${T(fullName)}</span>
                                                    </div>
                                                    <div class="dt-input-with-reset" style="width: 100%; height: 26px;">
                                                        <input type="text" id="dt-3d-fscaletot-${fIdx}" class="dt-3d-fsl-cell" data-f="${fIdx}" data-type="scale" readonly value="1.00" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; margin: 0; outline: none; appearance: none; -webkit-appearance: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节" + fullName + "缩放倍率")}">
                                                        <button class="dt-input-reset-btn dt-3d-fsl-cell-reset-btn" data-f="${fIdx}" data-type="scale" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                    <div class="dt-input-with-reset" style="width: 100%; height: 26px;">
                                                        <input type="text" id="dt-3d-ftotallen-${fIdx}" class="dt-3d-fsl-cell" data-f="${fIdx}" data-type="len" readonly value="${DEFAULT_FINGER_BASE_LENGTHS[fIdx].toFixed(2)}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; margin: 0; outline: none; appearance: none; -webkit-appearance: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节" + fullName + "绝对物理总长度")}">
                                                        <button class="dt-input-reset-btn dt-3d-fsl-cell-reset-btn" data-f="${fIdx}" data-type="len" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                `).join('')}
                                            </div>
                                        </div>

                                        <!-- 小标题: 指节比例 -->
                                        <div style="display: flex; flex-direction: column; gap: 4px;">
                                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                                <span style="font-weight: bold; color: #aaa; font-size: 11px;">${T("指节比例")}</span>
                                                <button id="dt-3d-matrix-reset-all" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有指节比例为默认值")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    <span>${T("重置")}</span>
                                                </button>
                                            </div>
                                            <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; background: rgba(0,0,0,0.2); padding: 5px; border-radius: 4px; border: 1px solid #333;">
                                                <!-- 第 1 行：表头 (空角块, 1节, 2节, 3节) -->
                                                <div></div>
                                                <div id="dt-3d-matrix-hdr-col-0" class="dt-3d-col-hdr" data-col="0" style="height: 26px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 4px; background: #222; color: #aaa; font-size: 11px; user-select: none; min-width: 0;" title="${T("点击全选所有手指 1 节")}">
                                                    <span>${T("1节")}</span>
                                                    <button class="dt-3d-matrix-reset-col" data-col="0" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置所有手指 1 节比例")}">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    </button>
                                                </div>
                                                <div id="dt-3d-matrix-hdr-col-1" class="dt-3d-col-hdr" data-col="1" style="height: 26px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 4px; background: #222; color: #aaa; font-size: 11px; user-select: none; min-width: 0;" title="${T("点击全选所有手指 2 节")}">
                                                    <span>${T("2节")}</span>
                                                    <button class="dt-3d-matrix-reset-col" data-col="1" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置所有手指 2 节比例")}">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    </button>
                                                </div>
                                                <div id="dt-3d-matrix-hdr-col-2" class="dt-3d-col-hdr" data-col="2" style="height: 26px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; cursor: pointer; border: 1px solid #444; border-radius: 3px; padding: 0 4px; background: #222; color: #aaa; font-size: 11px; user-select: none; min-width: 0;" title="${T("点击全选所有手指 3 节")}">
                                                    <span>${T("3节")}</span>
                                                    <button class="dt-3d-matrix-reset-col" data-col="2" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置所有手指 3 节比例")}">
                                                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    </button>
                                                </div>

                                                <!-- 第 2-6 行：5 行手指 (拇指, 食指, 中指, 无名指, 小指) 打平放入同一 Grid 容器以实现全局对齐 -->
                                                ${["拇指", "食指", "中指", "无名指", "小指"].map((fullName, fIdx) => `
                                                    <div style="height: 26px; box-sizing: border-box; display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #aaa; padding: 0 4px; user-select: none; min-width: 0;">
                                                        <span>${T(fullName)}</span>
                                                        <button class="dt-3d-matrix-reset-row" data-row="${fIdx}" style="background: transparent; border: none; color: #888; padding: 0; width: 14px; height: 14px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: all 0.15s;" onmouseover="this.style.color='#4CAF50';this.style.background='rgba(255,255,255,0.15)'" onmouseout="this.style.color='#888';this.style.background='transparent'" title="${T("重置" + fullName + "指节比例")}">
                                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                        </button>
                                                    </div>
                                                    <div class="dt-input-with-reset" style="width: 100%; height: 26px;">
                                                        <input type="text" id="dt-3d-fscale-${fIdx}-0" class="dt-3d-cell" data-f="${fIdx}" data-j="0" readonly value="${DEFAULT_FINGER_PROPORTIONS[fIdx][0].toFixed(2)}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; margin: 0; outline: none; appearance: none; -webkit-appearance: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节比例 (三节之和为 1.00)")}">
                                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="prop" data-f="${fIdx}" data-j="0" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                    <div class="dt-input-with-reset" style="width: 100%; height: 26px;">
                                                        <input type="text" id="dt-3d-fscale-${fIdx}-1" class="dt-3d-cell" data-f="${fIdx}" data-j="1" readonly value="${DEFAULT_FINGER_PROPORTIONS[fIdx][1].toFixed(2)}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; margin: 0; outline: none; appearance: none; -webkit-appearance: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节比例 (三节之和为 1.00)")}">
                                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="prop" data-f="${fIdx}" data-j="1" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                    <div class="dt-input-with-reset" style="width: 100%; height: 26px;">
                                                        <input type="text" id="dt-3d-fscale-${fIdx}-2" class="dt-3d-cell" data-f="${fIdx}" data-j="2" readonly value="${DEFAULT_FINGER_PROPORTIONS[fIdx][2].toFixed(2)}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 2px; margin: 0; outline: none; appearance: none; -webkit-appearance: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节比例 (三节之和为 1.00)")}">
                                                        <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="prop" data-f="${fIdx}" data-j="2" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                `).join('')}
                                            </div>
                                        </div>

                                        <!-- 小标题: 指根初始坐标系姿态 -->
                                        <div style="display: flex; flex-direction: column; gap: 4px;">
                                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                                <span style="font-weight: bold; color: #aaa; font-size: 11px;">${T("指根初始坐标系姿态")}</span>
                                                <button id="dt-3d-baseorient-reset" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有指根初始姿态角为默认值")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    <span>${T("重置")}</span>
                                                </button>
                                            </div>
                                            <div style="display: flex; flex-direction: column; gap: 5px; background: rgba(0,0,0,0.2); padding: 6px; border-radius: 4px; border: 1px solid #333;">
                                                ${["拇指", "食指", "中指", "无名指", "小指"].map((name, i) => {
        const fIdx = i;
        const defOrient = DEFAULT_FINGER_BASE_ORIENT[fIdx];
        return `
                                                    <div style="display: flex; align-items: center; gap: 6px; font-size: 11px;">
                                                        <span style="width: 42px; text-align: right; color: #aaa; flex-shrink: 0; user-select: none;">${T(name)}:</span>
                                                        <div style="display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0;">
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("偏航 Y (Yaw)")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">Y</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbase-${fIdx}-0" class="dt-3d-baseorient-cell" data-f="${fIdx}" data-axis="0" readonly value="${defOrient[0]}°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节偏航(Y)角度")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="baseorient" data-f="${fIdx}" data-axis="0" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("俯仰 X (Pitch)")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">X</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbase-${fIdx}-1" class="dt-3d-baseorient-cell" data-f="${fIdx}" data-axis="1" readonly value="${defOrient[1]}°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节俯仰(X)角度")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="baseorient" data-f="${fIdx}" data-axis="1" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("扭曲 Z (Roll/Twist)")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">Z</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbase-${fIdx}-2" class="dt-3d-baseorient-cell" data-f="${fIdx}" data-axis="2" readonly value="${defOrient[2]}°" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节扭曲(Z)角度")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="baseorient" data-f="${fIdx}" data-axis="2" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    `;
    }).join('')}
                                            </div>
                                        </div>

                                    </div>
                                </details>

                                <!-- 子选项卡 2: 手掌控制 -->
                                <details style="border-top: 1px solid #444; padding-top: 8px; font-size: 12px;">
                                    <summary style="font-weight: bold; color: #81C784; cursor: pointer; user-select: none; outline: none; display: flex; align-items: center; justify-content: space-between; padding: 2px 0;">
                                        <span>${T("手掌控制")}</span>
                                        <span style="font-size: 10px; color: #888;">▼</span>
                                    </summary>
                                    <div style="display: flex; flex-direction: column; gap: 8px; border-top: 1px solid #444; padding-top: 8px; margin-top: 6px;">

                                        <!-- 小标题: 手掌缩放 -->
                                        <div style="display: flex; flex-direction: column; gap: 4px;">
                                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                                <span style="font-weight: bold; color: #aaa; font-size: 11px;">${T("手掌缩放")}</span>
                                                <button id="dt-3d-palm-scale-reset-all" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置手掌缩放(长/宽/厚)为 1.00")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    <span>${T("重置")}</span>
                                                </button>
                                            </div>
                                            <div style="display: flex; gap: 4px; align-items: center; background: rgba(0,0,0,0.2); padding: 5px 6px; border-radius: 4px; border: 1px solid #333;">
                                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("长")}:</span>
                                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                                        <input type="text" id="dt-3d-scalel-num" readonly value="1.00" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("长: 手腕到手指方向 (Z轴，按住左右拖拽，不拉伸手指)")}">
                                                        <button id="dt-3d-scalel-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                </div>
                                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("宽")}:</span>
                                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                                        <input type="text" id="dt-3d-scalew-num" readonly value="1.00" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("宽: 手指横向排列方向 (X轴，按住左右拖拽，不拉伸手指)")}">
                                                        <button id="dt-3d-scalew-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                </div>
                                                <div style="flex: 1; display: flex; align-items: center; gap: 3px; min-width: 0;">
                                                    <span style="color: #bbb; font-size: 11px; white-space: nowrap; font-weight: 500;">${T("厚")}:</span>
                                                    <div class="dt-input-with-reset" style="flex: 1; width: 0; height: 22px;">
                                                        <input type="text" id="dt-3d-scalet-num" readonly value="1.00" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #555; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("厚: 手掌前后厚度方向 (Y轴，按住左右拖拽，不拉伸手指)")}">
                                                        <button id="dt-3d-scalet-reset" class="dt-input-reset-btn" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <!-- 小标题: 指根初始位置 -->
                                        <div style="display: flex; flex-direction: column; gap: 4px;">
                                            <div style="display: flex; align-items: center; justify-content: space-between;">
                                                <span style="font-weight: bold; color: #aaa; font-size: 11px;">${T("指根初始位置")}</span>
                                                <button id="dt-3d-basepos-reset" style="background: transparent; border: none; color: #888; cursor: pointer; padding: 2px 4px; font-size: 11px; display: flex; align-items: center; gap: 2px;" title="${T("重置所有指根初始位置")}" onmouseover="this.style.color='#4CAF50'" onmouseout="this.style.color='#888'">
                                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
                                                    <span>${T("重置")}</span>
                                                </button>
                                            </div>
                                            <div style="display: flex; flex-direction: column; gap: 5px; background: rgba(0,0,0,0.2); padding: 6px; border-radius: 4px; border: 1px solid #333;">
                                                ${["拇指", "食指", "中指", "无名指", "小指"].map((name, i) => {
        const fIdx = i;
        const defPos = DEFAULT_FINGER_BASE_POS[fIdx];
        return `
                                                    <div style="display: flex; align-items: center; gap: 6px; font-size: 11px;">
                                                        <span style="width: 42px; text-align: right; color: #aaa; flex-shrink: 0; user-select: none;">${T(name)}:</span>
                                                        <div style="display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0;">
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("X 轴位置")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">X</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbasepos-${fIdx}-0" class="dt-3d-basepos-cell" data-f="${fIdx}" data-axis="0" readonly value="${defPos[0]}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节 X 位置")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="basepos" data-f="${fIdx}" data-axis="0" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("Y 轴位置")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">Y</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbasepos-${fIdx}-1" class="dt-3d-basepos-cell" data-f="${fIdx}" data-axis="1" readonly value="${defPos[1]}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节 Y 位置")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="basepos" data-f="${fIdx}" data-axis="1" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                            <div style="display: flex; align-items: center; gap: 2px; flex: 1; min-width: 0;" title="${T("Z 轴位置")}">
                                                                <span style="color: #888; font-size: 10px; flex-shrink: 0;">Z</span>
                                                                <div class="dt-input-with-reset" style="width: 100%; height: 22px;">
                                                                    <input type="text" id="dt-3d-fbasepos-${fIdx}-2" class="dt-3d-basepos-cell" data-f="${fIdx}" data-axis="2" readonly value="${defPos[2]}" style="height: 100%; width: 100%; box-sizing: border-box; background: #222; border: 1px solid #444; color: #fff; border-radius: 3px; text-align: center; font-size: 11px; padding: 0 14px 0 1px; outline: none; cursor: ew-resize; user-select: none;" title="${T("按住左右拖拽调节 Z 位置")}">
                                                                    <button class="dt-input-reset-btn dt-3d-cell-reset-btn" data-type="basepos" data-f="${fIdx}" data-axis="2" title="${T("重置")}">${RESET_ICON_SVG}</button>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    `;
    }).join('')}
                                            </div>
                                        </div>

                                    </div>
                                </details>

                            </div>
                        </details>

                        <div style="display: flex; gap: 10px; margin-top: 4px; border-top: 1px solid #444; padding-top: 10px;">
                            <button id="dt-3d-btn-cancel" style="flex: 1; padding: 6px 10px; background: #555; color: #fff; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 13px; transition: background 0.2s;" onmouseover="this.style.background='#666'" onmouseout="this.style.background='#555'">${T("取消")}</button>
                            <button id="dt-3d-btn-confirm" style="flex: 1; padding: 6px 10px; background: #4CAF50; color: #fff; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 13px; transition: background 0.2s;" onmouseover="this.style.background='#45a049'" onmouseout="this.style.background='#4CAF50'">${T("确认")}</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    modal.focus({ preventScroll: true });

    // ==========================================
    // 监听逻辑：数据绑定与状态持久化更新
    // ==========================================

    // 初次打开时，如果数据里自带尺寸，同步填充缩放区的输入框
    if (poseData.canvas_width && poseData.canvas_height) {
        document.getElementById("dt-z-w").value = poseData.canvas_width;
        document.getElementById("dt-z-h").value = poseData.canvas_height;
        state.zoom.w = poseData.canvas_width;
        state.zoom.h = poseData.canvas_height;
    }

    const updateState = () => {
        // 更新内存状态树
        const leftPanel = document.getElementById("dt-left-panel");
        if (leftPanel) {
            let lpW = parseInt(leftPanel.style.width);
            if (!isNaN(lpW)) {
                if (lpW < PANEL_CONFIG.MIN_WIDTH) lpW = PANEL_CONFIG.MIN_WIDTH;
                if (lpW > PANEL_CONFIG.MAX_WIDTH) lpW = PANEL_CONFIG.MAX_WIDTH;
                state.ui.left_panel_width = lpW;
            }
        }

        state.zoom.w = parseInt(document.getElementById("dt-z-w").value) || 512;
        state.zoom.h = parseInt(document.getElementById("dt-z-h").value) || 512;
        state.zoom.mode = document.getElementById("dt-z-mode").value;
        state.zoom.align = document.getElementById("dt-z-align").value;
        state.zoom.x = parseInt(document.getElementById("dt-z-x").value) || 0;
        state.zoom.y = parseInt(document.getElementById("dt-z-y").value) || 0;

        // 修复 0 变 0.5 的问题，改为 isNaN 严谨校验
        let opVal = parseFloat(document.getElementById("dt-b-op-num").value);
        state.bg.opacity = isNaN(opVal) ? 0.5 : opVal;

        const bwVal = parseInt(document.getElementById("dt-b-w").value);
        const bhVal = parseInt(document.getElementById("dt-b-h").value);
        state.bg.w = isNaN(bwVal) ? 512 : bwVal;
        state.bg.h = isNaN(bhVal) ? 512 : bhVal;
        state.bg.x = parseInt(document.getElementById("dt-b-x").value) || 0;
        state.bg.y = parseInt(document.getElementById("dt-b-y").value) || 0;
        state.bg.auto_mode = document.getElementById("dt-b-auto-mode").value;
        state.bg.auto_align = document.getElementById("dt-b-auto-align").value;

        if (state.bg_layers && state.bg_layers.length > 0) {
            const activeIdx = state.active_bg_layer_idx !== undefined ? state.active_bg_layer_idx : 0;
            const activeLayer = state.bg_layers[activeIdx];
            if (activeLayer) {
                activeLayer.opacity = state.bg.opacity;
                activeLayer.w = state.bg.w;
                activeLayer.h = state.bg.h;
                activeLayer.x = state.bg.x;
                activeLayer.y = state.bg.y;
                activeLayer.auto_mode = state.bg.auto_mode;
                activeLayer.auto_align = state.bg.auto_align;
            }
        }

        let ptsVal = parseInt(document.getElementById("dt-ui-pts-num").value);
        state.ui.point_size = isNaN(ptsVal) ? 4 : ptsVal;

        let poseOpVal = parseFloat(document.getElementById("dt-ui-pose-op-num").value);
        state.ui.pose_opacity = isNaN(poseOpVal) ? 1.0 : Math.max(0, Math.min(1, poseOpVal));

        let thVal = parseFloat(document.getElementById("dt-ui-thresh-num").value);
        state.ui.threshold = isNaN(thVal) ? 0.3 : thVal;

        state.ui.connect_feet = document.getElementById("dt-ui-conn-feet").checked;

        state.add_pose.hand = document.getElementById("dt-ap-hand").checked;
        state.add_pose.face = document.getElementById("dt-ap-face").checked;
        state.add_pose.face_pts = document.getElementById("dt-ap-face-pts").value;
        state.add_pose.foot = document.getElementById("dt-ap-foot").checked;
        state.add_pose.foot_pts = document.getElementById("dt-ap-foot-pts").value;
    };

    // 绑定所有输入控件的变化事件 (过滤掉联动同步的 slider)
    const allInputs = modal.querySelectorAll('input, select');
    allInputs.forEach(el => {
        if (!el.id.includes("-slider")) {
            el.addEventListener('input', updateState);
            el.addEventListener('change', updateState);
        }
    });

    // 绑定手风琴折叠逻辑
    const toggleAccordion = (headerId, contentId, iconId, stateObj) => {
        document.getElementById(headerId).onclick = () => {
            stateObj.collapsed = !stateObj.collapsed;
            document.getElementById(contentId).style.display = stateObj.collapsed ? 'none' : 'block';
            document.getElementById(iconId).innerText = stateObj.collapsed ? '<' : 'v';
        };
    };
    toggleAccordion("dt-z-header", "dt-z-content", "dt-z-icon", state.zoom);
    toggleAccordion("dt-b-header", "dt-b-content", "dt-b-icon", state.bg);

    // 背景拖动状态切换逻辑
    const btnDrag = document.getElementById("dt-b-drag");
    btnDrag.onclick = () => {
        state.bg.drag_mode = !state.bg.drag_mode;
        btnDrag.innerText = T("拖动底图: ") + (state.bg.drag_mode ? T("开") : T("关"));
        btnDrag.style.background = state.bg.drag_mode ? "#ff9800" : "#555";
    };

    // 底部/顶部通用取消按钮
    document.getElementById("dt-btn-cancel").onclick = () => {
        if (typeof modal._cleanup === "function") modal._cleanup();
        modal.remove();
        if (previousActiveElement && previousActiveElement.isConnected) {
            previousActiveElement.focus({ preventScroll: true });
        }
    };

    // 启动渲染与数据流转引擎
    initEditorEngine(node, poseData, state, updateState, modal);
}

// =========================================================================
// ✏️ 通用型 Pose 编辑器 - 核心画布渲染与数据流转引擎
// =========================================================================
function initEditorEngine(node, poseData, state, updateStateCallback, modalContainer) {
    // 1. 数据隔离克隆与相对坐标(0~1)自动转化为绝对像素坐标
    let workingPose = JSON.parse(JSON.stringify(poseData));

    const cw = workingPose.canvas_width || (state && state.zoom ? state.zoom.w : 512) || 512;
    const ch = workingPose.canvas_height || (state && state.zoom ? state.zoom.h : 512) || 512;
    let maxCoord = 0;
    let hasValidPoints = false;
    const kpKeys = ['pose_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d', 'foot_keypoints_2d'];

    if (Array.isArray(workingPose.people)) {
        workingPose.people.forEach(p => {
            kpKeys.forEach(k => {
                if (Array.isArray(p[k])) {
                    const arr = p[k];
                    for (let i = 0; i < arr.length; i += 3) {
                        const x = arr[i];
                        const y = arr[i + 1];
                        const c = arr[i + 2];
                        if (c > 0) {
                            hasValidPoints = true;
                            if (x > maxCoord) maxCoord = x;
                            if (y > maxCoord) maxCoord = y;
                        }
                    }
                }
            });
        });

        if (hasValidPoints && maxCoord <= 1.0 && maxCoord > 0) {
            workingPose.people.forEach(p => {
                kpKeys.forEach(k => {
                    if (Array.isArray(p[k])) {
                        const arr = p[k];
                        for (let i = 0; i < arr.length; i += 3) {
                            const c = arr[i + 2];
                            if (c > 0) {
                                arr[i] = parseFloat((arr[i] * cw).toFixed(3));
                                arr[i + 1] = parseFloat((arr[i + 1] * ch).toFixed(3));
                            }
                        }
                    }
                });
            });
        }
    }

    const backupPose = JSON.parse(JSON.stringify(workingPose));
    let bgImgObject = null;

    // ================= 🌟 多图层底图控制系统核心引擎 =================
    state.bg_layers = state.bg_layers || [];
    if (state.active_bg_layer_idx === undefined || state.active_bg_layer_idx < 0) {
        state.active_bg_layer_idx = 0;
    }

    const getActiveLayer = () => {
        if (!state.bg_layers || state.bg_layers.length === 0) return null;
        if (state.active_bg_layer_idx >= state.bg_layers.length) {
            state.active_bg_layer_idx = state.bg_layers.length - 1;
        }
        return state.bg_layers[state.active_bg_layer_idx];
    };

    const syncActiveLayerToUI = () => {
        const activeLayer = getActiveLayer();
        const opSlider = document.getElementById("dt-b-op-slider");
        const opNum = document.getElementById("dt-b-op-num");
        const wInput = document.getElementById("dt-b-w");
        const hInput = document.getElementById("dt-b-h");
        const xInput = document.getElementById("dt-b-x");
        const yInput = document.getElementById("dt-b-y");
        const modeSelect = document.getElementById("dt-b-auto-mode");
        const alignSelect = document.getElementById("dt-b-auto-align");

        if (activeLayer) {
            const op = activeLayer.opacity !== undefined ? activeLayer.opacity : 1.0;
            if (opSlider) opSlider.value = op;
            if (opNum) opNum.value = op;
            if (wInput) wInput.value = activeLayer.w !== undefined ? activeLayer.w : 512;
            if (hInput) hInput.value = activeLayer.h !== undefined ? activeLayer.h : 512;
            if (xInput) xInput.value = activeLayer.x !== undefined ? activeLayer.x : 0;
            if (yInput) yInput.value = activeLayer.y !== undefined ? activeLayer.y : 0;
            if (modeSelect) modeSelect.value = activeLayer.auto_mode || "自适应";
            if (alignSelect) alignSelect.value = activeLayer.auto_align || "居中";

            state.bg.opacity = op;
            state.bg.w = activeLayer.w;
            state.bg.h = activeLayer.h;
            state.bg.x = activeLayer.x;
            state.bg.y = activeLayer.y;
            state.bg.auto_mode = activeLayer.auto_mode || "自适应";
            state.bg.auto_align = activeLayer.auto_align || "居中";
        } else {
            if (opSlider) opSlider.value = 1.0;
            if (opNum) opNum.value = 1.0;
            if (wInput) wInput.value = 0;
            if (hInput) hInput.value = 0;
            if (xInput) xInput.value = 0;
            if (yInput) yInput.value = 0;
            state.bg.opacity = 1.0;
            state.bg.w = 0;
            state.bg.h = 0;
            state.bg.x = 0;
            state.bg.y = 0;
        }
    };

    const EYE_OPEN_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
    const EYE_CLOSED_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
    const LOCK_LOCKED_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`;
    const LOCK_UNLOCKED_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`;
    const DRAG_HANDLE_SVG = `<svg width="10" height="12" viewBox="0 0 24 24" fill="currentColor" style="opacity:0.4; pointer-events:none;"><circle cx="9" cy="6" r="2"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/><circle cx="15" cy="18" r="2"/></svg>`;
    const TRASH_ICON_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;
    const CROSS_ICON_SVG = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;

    let currentDragSourceIdx = -1;
    let currentDropTargetIdx = -1;
    let currentDropPosition = 'before'; // 'before' or 'after'

    // ================= 🌟 外部图片直接拖拽导入处理引擎 =================
    const handleExternalImageFiles = async (fileList, insertIdx) => {
        if (!fileList || fileList.length === 0) return;
        const imgFiles = Array.from(fileList).filter(f => f.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|tiff?|svg)$/i.test(f.name));
        if (imgFiles.length === 0) return;

        state.bg_layers = state.bg_layers || [];

        for (let i = 0; i < imgFiles.length; i++) {
            const file = imgFiles[i];
            const blobUrl = URL.createObjectURL(file);

            await new Promise((resolve) => {
                const imgObj = new Image();
                imgObj.onload = () => {
                    const mat = calcMatrix(state.zoom.w, state.zoom.h, imgObj.naturalWidth, imgObj.naturalHeight, "自适应", "居中");
                    const layerId = `layer_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
                    const newLayer = {
                        id: layerId,
                        filename: file.name,
                        filetype: "temp",
                        name: `${T("图")}${state.bg_layers.length + 1}`,
                        imgObject: imgObj,
                        visible: true,
                        opacity: 1.0,
                        w: Math.round(imgObj.naturalWidth * mat.sx),
                        h: Math.round(imgObj.naturalHeight * mat.sy),
                        x: Math.round(mat.ax),
                        y: Math.round(mat.ay),
                        auto_mode: "自适应",
                        auto_align: "居中"
                    };

                    let targetIndex = insertIdx;
                    if (targetIndex === undefined || targetIndex < 0 || targetIndex > state.bg_layers.length) {
                        state.bg_layers.push(newLayer);
                        state.active_bg_layer_idx = state.bg_layers.length - 1;
                    } else {
                        state.bg_layers.splice(targetIndex, 0, newLayer);
                        state.active_bg_layer_idx = targetIndex;
                    }

                    bgImgObject = newLayer.imgObject;
                    renderLayerList();
                    syncActiveLayerToUI();
                    if (typeof drawCanvas === 'function') drawCanvas();
                    if (updateStateCallback) updateStateCallback();

                    // 异步上传至 ComfyUI temp 临时目录
                    try {
                        const formData = new FormData();
                        formData.append("image", file);
                        formData.append("type", "temp");
                        formData.append("overwrite", "true");
                        const getUrl = (p) => window.location.pathname.replace(/\/$/, '') + p;
                        fetch(getUrl('/upload/image'), {
                            method: 'POST',
                            body: formData
                        }).then(res => res.json()).then(data => {
                            if (data && data.name) {
                                newLayer.filename = data.name;
                                newLayer.filetype = data.type || 'temp';
                                newLayer.subfolder = data.subfolder || '';
                                node.properties = node.properties || {};
                                node.properties.bg_image_paths = state.bg_layers.map(l => l.filename).filter(Boolean);
                                node.properties.bg_image_path = node.properties.bg_image_paths[0] || null;
                                if (updateStateCallback) updateStateCallback();
                            }
                        }).catch(e => console.warn("Upload to ComfyUI temp failed:", e));
                    } catch (e) {
                        console.warn("Upload FormData error:", e);
                    }

                    resolve();
                };
                imgObj.onerror = () => {
                    URL.revokeObjectURL(blobUrl);
                    resolve();
                };
                imgObj.src = blobUrl;
            });
        }
    };

    const renderLayerList = () => {
        const container = document.getElementById("dt-layer-list");
        const badge = document.getElementById("dt-layer-count-badge");
        if (!container) return;

        const count = state.bg_layers ? state.bg_layers.length : 0;
        if (badge) badge.innerText = String(count);

        if (count === 0) {
            container.innerHTML = `
                <div style="text-align: center; color: #666; font-size: 11px; padding: 25px 4px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; user-select: none;">
                    <div style="font-style: italic; color: #777;">${T("(暂无底图图层)")}</div>
                    <div style="font-size: 10px; color: #666; display: flex; align-items: center; justify-content: center; gap: 4px; padding: 3px 8px; background: rgba(255,255,255,0.03); border: 1px dashed #444; border-radius: 4px;">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color: #2196F3; opacity: 0.85;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                        <span>${T("拖入图片添加为底图")}</span>
                    </div>
                </div>
            `;
            return;
        }

        container.innerHTML = "";

        const createDropIndicator = (index, position) => {
            const line = document.createElement("div");
            line.className = "dt-layer-drop-indicator";
            line.dataset.dropIndex = String(index);
            line.dataset.dropPosition = position;
            line.style.cssText = `
                height: 2px;
                margin: -2px 0;
                background: #2196F3;
                box-shadow: 0 0 6px rgba(33, 150, 243, 0.9);
                border-radius: 2px;
                display: none;
                pointer-events: none;
                z-index: 10;
                position: relative;
            `;
            return line;
        };

        const updateIndicators = (targetIdx, pos) => {
            container.querySelectorAll(".dt-layer-drop-indicator").forEach(el => {
                const idx = parseInt(el.dataset.dropIndex, 10);
                const p = el.dataset.dropPosition;
                if (targetIdx !== -1 && idx === targetIdx && p === pos) {
                    el.style.display = "block";
                } else {
                    el.style.display = "none";
                }
            });
        };

        const clearIndicators = () => {
            currentDropTargetIdx = -1;
            container.querySelectorAll(".dt-layer-drop-indicator").forEach(el => {
                el.style.display = "none";
            });
        };

        state.bg_layers.forEach((layer, idx) => {
            const isSelected = (idx === state.active_bg_layer_idx);

            // 顶端放置指示线（仅在第0项之前放置一个首部指示线）
            if (idx === 0) {
                container.appendChild(createDropIndicator(0, 'before'));
            }

            const item = document.createElement("div");
            item.setAttribute("draggable", "true");
            item.dataset.layerIdx = String(idx);
            item.style.cssText = `
                display: flex;
                align-items: center;
                gap: 5px;
                padding: 4px 6px;
                border-radius: 3px;
                cursor: grab;
                user-select: none;
                background: ${isSelected ? '#2b3d52' : '#222'};
                border: 1px solid ${isSelected ? '#2196F3' : '#333'};
                color: ${isSelected ? '#fff' : '#bbb'};
                transition: background 0.1s, border-color 0.1s;
                position: relative;
            `;

            // 构造鼠标悬浮时的丰富属性提示
            const natW = layer.imgObject ? layer.imgObject.naturalWidth : (layer.w || 512);
            const natH = layer.imgObject ? layer.imgObject.naturalHeight : (layer.h || 512);
            const layerOpacity = layer.opacity !== undefined ? layer.opacity : 1.0;
            const layerW = layer.w !== undefined ? Math.round(layer.w) : natW;
            const layerH = layer.h !== undefined ? Math.round(layer.h) : natH;
            const layerX = layer.x !== undefined ? Math.round(layer.x) : 0;
            const layerY = layer.y !== undefined ? Math.round(layer.y) : 0;
            const layerTooltip = `${T("图")}${idx + 1}\n${T("原图分辨率:")} ${natW}×${natH}\n${T("宽:")} ${layerW}  ${T("高:")} ${layerH}\n${T("X偏移:")} ${layerX}  ${T("Y偏移:")} ${layerY}\n${T("不透明度:")} ${layerOpacity}`;
            item.title = layerTooltip;

            // 拖拽排序把手
            const grip = document.createElement("span");
            grip.style.cssText = "display: flex; align-items: center; cursor: grab;";
            grip.innerHTML = DRAG_HANDLE_SVG;
            item.appendChild(grip);

            // 眼睛图标按钮 (可见性切换)
            const eyeBtn = document.createElement("button");
            eyeBtn.style.cssText = `
                display: flex;
                align-items: center;
                justify-content: center;
                width: 18px;
                height: 18px;
                padding: 0;
                background: transparent;
                border: none;
                cursor: pointer;
                color: ${layer.visible !== false ? '#ddd' : '#555'};
                flex-shrink: 0;
            `;
            eyeBtn.title = T("显示/隐藏图层");
            eyeBtn.innerHTML = layer.visible !== false ? EYE_OPEN_SVG : EYE_CLOSED_SVG;
            eyeBtn.onclick = (e) => {
                e.stopPropagation();
                layer.visible = (layer.visible === false);
                eyeBtn.innerHTML = layer.visible ? EYE_OPEN_SVG : EYE_CLOSED_SVG;
                eyeBtn.style.color = layer.visible ? '#ddd' : '#555';
                if (typeof drawCanvas === 'function') drawCanvas();
                if (updateStateCallback) updateStateCallback();
            };
            item.appendChild(eyeBtn);

            // 缩略图
            const thumb = document.createElement("img");
            thumb.style.cssText = "width: 20px; height: 20px; object-fit: cover; border-radius: 2px; background: #000; border: 1px solid #444; flex-shrink: 0;";
            if (layer.imgObject && layer.imgObject.src) {
                thumb.src = layer.imgObject.src;
            } else if (layer.filename) {
                const getUrl = (p) => window.location.pathname.replace(/\/$/, '') + p;
                const typeParam = layer.filetype ? `&type=${encodeURIComponent(layer.filetype)}` : '&type=temp';
                const subParam = layer.subfolder ? `&subfolder=${encodeURIComponent(layer.subfolder)}` : '';
                thumb.onerror = () => {
                    if (!layer.filetype || layer.filetype === 'temp') {
                        thumb.src = getUrl(`/view?filename=${encodeURIComponent(layer.filename)}&type=input${subParam}`);
                    }
                };
                thumb.src = getUrl(`/view?filename=${encodeURIComponent(layer.filename)}${typeParam}${subParam}`);
            }
            item.appendChild(thumb);

            // 图层名字 (纯粹的 图1, 图2)
            const nameSpan = document.createElement("span");
            nameSpan.style.cssText = "flex: 1; min-width: 0; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: " + (isSelected ? "bold" : "normal") + ";";
            const displayName = `${T("图")}${idx + 1}`;
            nameSpan.innerText = displayName;
            item.appendChild(nameSpan);

            // 右侧删除按钮 (叉号图标)
            const delBtn = document.createElement("button");
            delBtn.style.cssText = `
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 18px;
                height: 18px;
                padding: 0;
                background: transparent;
                border: none;
                border-radius: 3px;
                cursor: pointer;
                color: #888;
                flex-shrink: 0;
                transition: all 0.15s;
            `;
            delBtn.title = T("删除此图层");
            delBtn.innerHTML = CROSS_ICON_SVG;
            delBtn.onmouseover = () => {
                delBtn.style.color = '#ff5252';
                delBtn.style.background = 'rgba(255,82,82,0.2)';
            };
            delBtn.onmouseout = () => {
                delBtn.style.color = '#888';
                delBtn.style.background = 'transparent';
            };
            delBtn.onclick = (e) => {
                e.stopPropagation();
                state.bg_layers.splice(idx, 1);
                if (state.bg_layers.length === 0) {
                    state.active_bg_layer_idx = 0;
                    bgImgObject = null;
                } else if (state.active_bg_layer_idx >= state.bg_layers.length) {
                    state.active_bg_layer_idx = state.bg_layers.length - 1;
                    bgImgObject = state.bg_layers[state.active_bg_layer_idx].imgObject;
                } else {
                    bgImgObject = state.bg_layers[state.active_bg_layer_idx] ? state.bg_layers[state.active_bg_layer_idx].imgObject : null;
                }
                node.properties = node.properties || {};
                node.properties.bg_image_paths = state.bg_layers.map(l => l.filename).filter(Boolean);
                node.properties.bg_image_path = node.properties.bg_image_paths[0] || null;
                renderLayerList();
                syncActiveLayerToUI();
                if (typeof drawCanvas === 'function') drawCanvas();
                if (updateStateCallback) updateStateCallback();
            };
            item.appendChild(delBtn);

            // 点击切换选中活动图层
            item.onclick = () => {
                state.active_bg_layer_idx = idx;
                renderLayerList();
                syncActiveLayerToUI();
                if (typeof drawCanvas === 'function') drawCanvas();
                if (updateStateCallback) updateStateCallback();
            };

            // 拖拽排序逻辑 (HTML5 Drag & Drop - 蓝色放置指引线)
            item.ondragstart = (e) => {
                currentDragSourceIdx = idx;
                e.dataTransfer.setData("text/plain", String(idx));
                item.style.opacity = "0.4";
            };
            item.ondragend = () => {
                currentDragSourceIdx = -1;
                item.style.opacity = "1.0";
                clearIndicators();
            };
            item.ondragover = (e) => {
                e.preventDefault();
                const rect = item.getBoundingClientRect();
                const midY = rect.top + rect.height / 2;
                const pos = e.clientY < midY ? 'before' : 'after';
                currentDropTargetIdx = idx;
                currentDropPosition = pos;
                updateIndicators(idx, pos);
            };
            item.ondragleave = (e) => {
                // 如果鼠标移出容器则清空
                if (!container.contains(e.relatedTarget)) {
                    clearIndicators();
                }
            };
            item.ondrop = (e) => {
                e.preventDefault();
                e.stopPropagation();
                clearIndicators();
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    let toIdx = currentDropPosition === 'before' ? idx : idx + 1;
                    handleExternalImageFiles(e.dataTransfer.files, toIdx);
                    return;
                }
                const fromIdx = parseInt(e.dataTransfer.getData("text/plain"), 10);
                if (!isNaN(fromIdx) && fromIdx >= 0 && fromIdx < state.bg_layers.length) {
                    let toIdx = currentDropPosition === 'before' ? idx : idx + 1;
                    if (fromIdx < toIdx) toIdx--; // 移除自身后的索引偏移处理
                    if (fromIdx !== toIdx && toIdx >= 0 && toIdx < state.bg_layers.length) {
                        const [moved] = state.bg_layers.splice(fromIdx, 1);
                        state.bg_layers.splice(toIdx, 0, moved);
                        state.active_bg_layer_idx = toIdx;
                        renderLayerList();
                        syncActiveLayerToUI();
                        if (typeof drawCanvas === 'function') drawCanvas();
                        if (updateStateCallback) updateStateCallback();
                    }
                }
            };

            container.appendChild(item);

            // 每项底部放置一条指示线 (即此项之后的放置线)
            container.appendChild(createDropIndicator(idx, 'after'));
        });
    };

    // 自由变换(Transform)核心变量 (提前声明以防止 TDZ / 悬空引用)
    let pivot = null;
    let pivotRelativeX = 0.5, pivotRelativeY = 0.5;
    let bboxAngle = 0; // 绕锚点旋转的角度（弧度）
    let bboxScaleX = 1.0;
    let bboxScaleY = 1.0;
    let lastSelKey = "";
    let innerBbox = null, outerBbox = null;
    let initialBboxCenter = null; // 选择开始时的初始包围盒中心点，用于计算中心偏移量
    let selectionStartPointsSnapshot = {}; // 选择开始时所有被选中关键点的初始坐标快照，用于“归位”操作

    // 拖拽时的起始数值，用于解析计算有向包围盒(OBB)的缩放和旋转
    let startBboxAngle = 0;
    let startBboxCenter = { x: 0, y: 0 };
    let startBboxWidth = 0;
    let startBboxHeight = 0;
    let startPivot = { x: 0, y: 0 };
    let startBboxScaleX = 1.0;
    let startBboxScaleY = 1.0;

    // 通用数值框拖拽滑块与文本输入双模绑定器
    const bindSimpleDragToSlide = (inp, isDecimal, onUpdate) => {
        if (!inp || inp._dragBound) return;
        inp._dragBound = true;

        inp.title = T("按住并左右拖拽可快速调整数值（左小右大）");
        inp.style.cursor = "ew-resize";

        inp.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return; // 仅限鼠标左键
            if (inp.disabled || inp.readOnly) return;
            if (document.activeElement === inp) {
                // 已处于输入模式（焦点状态），允许文本选择/输入
                return;
            }

            const startX = e.clientX;
            const startVal = parseFloat(inp.value) || 0;
            let hasMoved = false;

            const step = isDecimal ? 0.05 : 1;

            const onMouseMove = (ev) => {
                const deltaX = ev.clientX - startX;
                if (!hasMoved && Math.abs(deltaX) > 3) {
                    hasMoved = true;
                    inp.blur();
                    document.body.style.cursor = 'ew-resize';
                    inp.style.cursor = 'ew-resize';
                }

                if (hasMoved) {
                    ev.preventDefault();

                    let targetVal = startVal + deltaX * step;

                    const minAttr = inp.getAttribute("min");
                    const maxAttr = inp.getAttribute("max");
                    if (minAttr !== null && minAttr !== "") {
                        targetVal = Math.max(parseFloat(minAttr), targetVal);
                    }
                    if (maxAttr !== null && maxAttr !== "") {
                        targetVal = Math.min(parseFloat(maxAttr), targetVal);
                    }

                    if (isDecimal) {
                        targetVal = Math.round(targetVal / 0.05) * 0.05;
                        targetVal = parseFloat(targetVal.toFixed(3));
                    } else {
                        targetVal = Math.round(targetVal);
                    }

                    inp.value = targetVal;
                    inp.dispatchEvent(new Event('input', { bubbles: true }));
                }
            };

            const onMouseUp = () => {
                window.removeEventListener("mousemove", onMouseMove);
                window.removeEventListener("mouseup", onMouseUp);
                if (hasMoved) {
                    document.body.style.cursor = '';
                    inp.style.cursor = 'ew-resize';
                    inp.dispatchEvent(new Event('change', { bubbles: true }));
                    if (onUpdate) onUpdate();
                }
            };

            window.addEventListener("mousemove", onMouseMove);
            window.addEventListener("mouseup", onMouseUp);
        });
    };

    // 绑定左侧面板及顶部 Header 静态数值框
    const staticIntInputs = ["dt-z-w", "dt-z-h", "dt-z-x", "dt-z-y", "dt-b-w", "dt-b-h", "dt-b-x", "dt-b-y", "dt-ui-pts-num"];
    const staticFloatInputs = ["dt-b-op-num", "dt-ui-pose-op-num", "dt-ui-thresh-num"];

    staticIntInputs.forEach(id => {
        const inp = document.getElementById(id);
        if (inp) bindSimpleDragToSlide(inp, false, () => { updateStateCallback(); drawCanvas(); });
    });

    staticFloatInputs.forEach(id => {
        const inp = document.getElementById(id);
        if (inp) bindSimpleDragToSlide(inp, true, () => { updateStateCallback(); drawCanvas(); });
    });

    // 范围滑块 (Range Sliders) 与数值输入框联动绑定
    const linkRangeToNum = (sliderId, numId) => {
        const slider = document.getElementById(sliderId);
        const num = document.getElementById(numId);
        if (slider && num) {
            slider.addEventListener("input", () => {
                num.value = slider.value;
                updateStateCallback();
                drawCanvas();
            });
            num.addEventListener("input", () => {
                slider.value = num.value;
            });
        }
    };
    linkRangeToNum("dt-b-op-slider", "dt-b-op-num");
    linkRangeToNum("dt-ui-pts-slider", "dt-ui-pts-num");
    linkRangeToNum("dt-ui-pose-op-slider", "dt-ui-pose-op-num");
    linkRangeToNum("dt-ui-thresh-slider", "dt-ui-thresh-num");

    // 🔥 历史记录与撤回引擎 (Ctrl+Z)
    let poseHistory = [];
    let redoHistory = []; // 新增重做栈

    const saveHistory = () => {
        if (poseHistory.length > 30) poseHistory.shift();
        poseHistory.push(JSON.stringify({
            workingPose: workingPose,
            pivot: pivot ? { x: pivot.x, y: pivot.y } : null,
            pivotRelativeX: pivotRelativeX,
            pivotRelativeY: pivotRelativeY,
            bboxAngle: bboxAngle,
            bboxScaleX: bboxScaleX,
            bboxScaleY: bboxScaleY,
            innerBbox: innerBbox ? { cx: innerBbox.cx, cy: innerBbox.cy, w: innerBbox.w, h: innerBbox.h } : null,
            outerBbox: outerBbox ? { cx: outerBbox.cx, cy: outerBbox.cy, w: outerBbox.w, h: outerBbox.h } : null,
            lastSelKey: lastSelKey,
            initialBboxCenter: initialBboxCenter ? { x: initialBboxCenter.x, y: initialBboxCenter.y } : null,
            selectionStartPointsSnapshot: selectionStartPointsSnapshot ? JSON.parse(JSON.stringify(selectionStartPointsSnapshot)) : {}
        }));
        redoHistory = []; // 一旦有任何新的手动操作，彻底清空重做栈
    };
    saveHistory(); // 保存初始状态

    const undoHandler = (e) => {
        const consumeEvent = () => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
        };

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
            consumeEvent();
            if (poseHistory.length > 1) {
                redoHistory.push(poseHistory.pop());
                const histState = JSON.parse(poseHistory[poseHistory.length - 1]);
                workingPose = histState.workingPose;
                pivot = histState.pivot;
                pivotRelativeX = histState.pivotRelativeX;
                pivotRelativeY = histState.pivotRelativeY;
                bboxAngle = histState.bboxAngle || 0;
                bboxScaleX = histState.bboxScaleX !== undefined ? histState.bboxScaleX : 1.0;
                bboxScaleY = histState.bboxScaleY !== undefined ? histState.bboxScaleY : 1.0;
                innerBbox = histState.innerBbox;
                outerBbox = histState.outerBbox;
                lastSelKey = histState.lastSelKey || "";
                initialBboxCenter = histState.initialBboxCenter;
                selectionStartPointsSnapshot = histState.selectionStartPointsSnapshot || {};
                calcBBox(true); drawCanvas(); renderTree();
            }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
            consumeEvent();
            if (redoHistory.length > 0) {
                const nextState = redoHistory.pop();
                poseHistory.push(nextState);
                const histState = JSON.parse(nextState);
                workingPose = histState.workingPose;
                pivot = histState.pivot;
                pivotRelativeX = histState.pivotRelativeX;
                pivotRelativeY = histState.pivotRelativeY;
                bboxAngle = histState.bboxAngle || 0;
                bboxScaleX = histState.bboxScaleX !== undefined ? histState.bboxScaleX : 1.0;
                bboxScaleY = histState.bboxScaleY !== undefined ? histState.bboxScaleY : 1.0;
                innerBbox = histState.innerBbox;
                outerBbox = histState.outerBbox;
                lastSelKey = histState.lastSelKey || "";
                initialBboxCenter = histState.initialBboxCenter;
                selectionStartPointsSnapshot = histState.selectionStartPointsSnapshot || {};
                calcBBox(true); drawCanvas(); renderTree();
            }
        } else if (
            ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.code) &&
            !(e.target && (["INPUT", "SELECT", "TEXTAREA"].includes(e.target.tagName) || e.target.isContentEditable))
        ) {
            consumeEvent();
        }
    };
    window.addEventListener("keydown", undoHandler, true);
    if (modalContainer) {
        modalContainer._cleanup = () => {
            window.removeEventListener("keydown", undoHandler, true);
        };
    }

    // 🔥 第三阶段交互状态引擎变量
    let selSet = new Set();
    let lockSet = new Set();
    let v_scale = 1.0, v_x = 0, v_y = 0; // 视口缩放与平移
    let isFirstDraw = true;
    let isDragging = false, dragType = null; // 'pan', 'bg', 'points', 'marquee', 'pivot', 'handle', 'rotate'
    let lastMx = 0, lastMy = 0, startMx = 0, startMy = 0;
    let marqueeStart = null, marqueeEnd = null, marqueeMode = 'new';

    // 自由变换(Transform)核心变量
    let transformSnapshot = [], transformAnchor = null, activeHandle = null;
    let startAngle = 0;

    // 3D 手部自定义模式状态总线
    let custom3dState = {
        active: false,
        personIndex: 0,
        handKey: 'hand_left_keypoints_2d',
        isLeft: true,
        yaw: 0,
        pitch: -90,
        roll: 0,
        distance: 500,
        camCenterX: 256,
        camCenterY: 256,
        scaleGlobal: 1.0,
        scaleLength: 1.0,
        scaleWidth: 1.0,
        scaleThickness: 1.0,
        fingerTotalScales: [1.0, 1.0, 1.0, 1.0, 1.0],
        fingerAbsLengths: [...DEFAULT_FINGER_BASE_LENGTHS],
        fingerProportions: JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS)),
        fingerScales: JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS)),
        fingerBasePos: JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS)),
        fingerBaseOrient: JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT)),
        fingerAbduction: [0, 0, 0, 0, 0], // 手指摆动 (偏航) 角度: f=1食指, 2中指, 3无名指, 4小指
        thumbSpread: 0,
        thumbOpposition: 0,
        thumbTwist: 0,
        palmArch: 0, // 掌弓控制角度 (小指绕手腕X轴旋转角度, 无名指衰减为0.2倍)
        fingerFlexions: [
            [0, 0, 0], // 拇指
            [0, 0, 0], // 食指 [MCP(1节), PIP(2节), DIP(3节)]
            [0, 0, 0], // 中指
            [0, 0, 0], // 无名指
            [0, 0, 0]  // 小指
        ],
        root2d: { x: 256, y: 256 },
        projectedPts: []
    };

    const update3DHandProjection = () => {
        const vec3Normalize = (v) => {
            const len = Math.hypot(v[0], v[1], v[2]);
            return len === 0 ? [0, 1, 0] : [v[0] / len, v[1] / len, v[2] / len];
        };
        const vec3Cross = (a, b) => {
            return [
                a[1] * b[2] - a[2] * b[1],
                a[2] * b[0] - a[0] * b[2],
                a[0] * b[1] - a[1] * b[0]
            ];
        };
        const rotatePointAroundAxis = (pt, axis, angleDeg) => {
            const rad = angleDeg * Math.PI / 180;
            const cosA = Math.cos(rad);
            const sinA = Math.sin(rad);
            const dot = pt[0] * axis[0] + pt[1] * axis[1] + pt[2] * axis[2];
            const crossX = axis[1] * pt[2] - axis[2] * pt[1];
            const crossY = axis[2] * pt[0] - axis[0] * pt[2];
            const crossZ = axis[0] * pt[1] - axis[1] * pt[0];
            return [
                pt[0] * cosA + crossX * sinA + axis[0] * dot * (1 - cosA),
                pt[1] * cosA + crossY * sinA + axis[1] * dot * (1 - cosA),
                pt[2] * cosA + crossZ * sinA + axis[2] * dot * (1 - cosA)
            ];
        };

        const isLeft = custom3dState.isLeft;
        const root2d = custom3dState.root2d;
        // 视角基准 (Pitch = 0 指尖朝前+Z, 掌心朝下-Y):
        // - 左手 (isLeft = true): 大拇指朝左 (-X)，小拇指朝右 (+X)
        // - 右手 (isLeft = false): 大拇指朝右 (+X)，小拇指朝左 (-X)
        const sideMult = isLeft ? 1 : -1;

        const base3D_front = [
            // 0: 手腕 (Wrist)
            [0, 0, 0],

            // 1-4: 大拇指 (Thumb) -> 拉直姿态：指节 xy 与 MCP 一致，仅 z 轴递增
            [-16 * sideMult, -8, 14],
            [-16 * sideMult, -8, 31],
            [-16 * sideMult, -8, 47],
            [-16 * sideMult, -8, 61],

            // 5-8: 食指 (Index) -> 完全直线伸展，指向 Z 轴正方向
            [-14 * sideMult, -2, 61],
            [-14 * sideMult, -2, 89],
            [-14 * sideMult, -2, 109],
            [-14 * sideMult, -2, 125],

            // 9-12: 中指 (Middle) -> 完全直线伸展，指向 Z 轴正方向
            [0, 0, 65],
            [0, 0, 95],
            [0, 0, 118],
            [0, 0, 135],

            // 13-16: 无名指 (Ring) -> 完全直线伸展，指向 Z 轴正方向
            [14 * sideMult, -1, 61],
            [14 * sideMult, -1, 89],
            [14 * sideMult, -1, 109],
            [14 * sideMult, -1, 125],

            // 17-20: 小拇指 (Pinky) -> 完全直线伸展，指向 Z 轴正方向
            [26 * sideMult, -3, 53],
            [26 * sideMult, -3, 76],
            [26 * sideMult, -3, 93],
            [26 * sideMult, -3, 106]
        ];

        // 应用整体缩放 scaleG 与手掌造型(长Z/宽X/厚Y)及指节缩放，计算出 21 个点的动态 3D 坐标 dynamicBase3D
        const scaleG = custom3dState.scaleGlobal !== undefined ? custom3dState.scaleGlobal : 1.0;
        const scaleL = custom3dState.scaleLength !== undefined ? custom3dState.scaleLength : 1.0;
        const scaleW = custom3dState.scaleWidth !== undefined ? custom3dState.scaleWidth : 1.0;
        const scaleT = custom3dState.scaleThickness !== undefined ? custom3dState.scaleThickness : 1.0;
        const fAbsLens = custom3dState.fingerAbsLengths || DEFAULT_FINGER_BASE_LENGTHS;
        const fScalesTot = custom3dState.fingerTotalScales || [1.0, 1.0, 1.0, 1.0, 1.0];
        const fProportions = custom3dState.fingerProportions || custom3dState.fingerScales || DEFAULT_FINGER_PROPORTIONS;

        const fBaseOrients = custom3dState.fingerBaseOrient || [
            [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]
        ];
        const fAbductions = custom3dState.fingerAbduction || [0, 0, 0, 0, 0];
        const fFlexions = custom3dState.fingerFlexions || [
            [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]
        ];

        // 3D 向量三轴旋转辅助计算器
        const rotX = (v, rad) => {
            const c = Math.cos(rad), s = Math.sin(rad);
            return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
        };
        const rotY = (v, rad) => {
            const c = Math.cos(rad), s = Math.sin(rad);
            return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
        };
        const rotZ = (v, rad) => {
            const c = Math.cos(rad), s = Math.sin(rad);
            return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]];
        };

        const dynamicBase3D = new Array(21);
        dynamicBase3D[0] = [0, 0, 0]; // 0: 手腕

        const fBasePos = custom3dState.fingerBasePos || DEFAULT_FINGER_BASE_POS;

        for (let f = 0; f < 5; f++) {
            const baseIdx = 1 + f * 4;
            const origMcpBase = base3D_front[baseIdx];
            const userPos = (fBasePos && fBasePos[f]) ? fBasePos[f] : DEFAULT_FINGER_BASE_POS[f];
            // 掌骨/MCP 节点 (base3D: [0]=X 宽, [1]=Y 厚, [2]=Z 长)，受手掌造型 (W, T, L) 与整体缩放 G 影响
            const mcpBase = [
                userPos[0] * sideMult,
                userPos[1],
                userPos[2]
            ];
            let mcp = [
                mcpBase[0] * scaleW * scaleG,
                mcpBase[1] * scaleT * scaleG,
                mcpBase[2] * scaleL * scaleG
            ];

            // 掌弓控制计算 (小指 f=4: 1.0倍; 无名指 f=3: 0.2倍; 其余手指: 0)
            let archDeg = 0;
            if (f === 4) {
                archDeg = (custom3dState.palmArch || 0);
            } else if (f === 3) {
                archDeg = (custom3dState.palmArch || 0) * 0.2;
            }
            const archRad = (archDeg * Math.PI) / 180;

            if (archRad !== 0) {
                mcp = rotX(mcp, archRad);
            }
            dynamicBase3D[baseIdx] = mcp;

            // 内在欧拉角 (Y偏航 -> X俯仰 -> Z扭曲) 计算指根初始姿态变换
            // 掌弓控制附加自旋: 小指附加 -palmArch (1.0倍取反), 无名指附加 -0.2 * palmArch (0.2倍取反)
            let archRollDeg = 0;
            if (f === 4) {
                archRollDeg = -(custom3dState.palmArch || 0);
            } else if (f === 3) {
                archRollDeg = -(custom3dState.palmArch || 0) * 0.2;
            }

            const baseYawRad = ((fBaseOrients[f] ? fBaseOrients[f][0] : 0) * sideMult * Math.PI) / 180;
            const basePitchRad = ((fBaseOrients[f] ? fBaseOrients[f][1] : 0) * Math.PI) / 180;
            const baseRollRad = (((fBaseOrients[f] ? fBaseOrients[f][2] : 0) + archRollDeg) * sideMult * Math.PI) / 180;

            const applyBaseOrient = (v) => {
                // 内在欧拉角 (Yaw Y -> Pitch X' -> Roll Z''):
                // 对应向量计算顺序: 沿向量先做 Z 轴自旋(Roll)，再做 X 轴俯仰(Pitch)，最后做 Y 轴偏航(Yaw)
                let res = rotZ(v, baseRollRad);
                res = rotX(res, basePitchRad);
                res = rotY(res, baseYawRad);
                return res;
            };

            const abdRad = ((fAbductions[f] || 0) * sideMult * Math.PI) / 180;
            const flex1Rad = ((fFlexions[f] ? fFlexions[f][0] : 0) * Math.PI) / 180;
            const flex2Rad = ((fFlexions[f] ? fFlexions[f][1] : 0) * Math.PI) / 180;
            const flex3Rad = ((fFlexions[f] ? fFlexions[f][2] : 0) * Math.PI) / 180;

            const j1Base = base3D_front[baseIdx + 1];
            const j2Base = base3D_front[baseIdx + 2];
            const j3Base = base3D_front[baseIdx + 3];

            const absLen = fAbsLens[f] !== undefined ? fAbsLens[f] : DEFAULT_FINGER_BASE_LENGTHS[f];
            const scaleTot = fScalesTot[f] !== undefined ? fScalesTot[f] : 1.0;
            const props = fProportions[f] || DEFAULT_FINGER_PROPORTIONS[f];
            const p1 = props[0] !== undefined ? props[0] : DEFAULT_FINGER_PROPORTIONS[f][0];
            const p2 = props[1] !== undefined ? props[1] : DEFAULT_FINGER_PROPORTIONS[f][1];
            const p3 = props[2] !== undefined ? props[2] : DEFAULT_FINGER_PROPORTIONS[f][2];

            const totLen = absLen * scaleTot * scaleG;

            const l1 = totLen * p1;
            const l2 = totLen * p2;
            const l3 = totLen * p3;

            if (f === 0) {
                // 0: 大拇指
                const v1Base = [0, 0, l1];
                const v2Base = [0, 0, l2];
                const v3Base = [0, 0, l3];

                // 拇指现在的两节屈伸 (MCP, IP) 绑定到 fFlexions[0][0] 和 [1]
                const tFlex1 = ((fFlexions[0] ? fFlexions[0][0] : 0) * Math.PI) / 180;
                const tFlex2 = ((fFlexions[0] ? fFlexions[0][1] : 0) * Math.PI) / 180;

                // 骨骼先在自身空间进行屈伸
                let v1 = v1Base; // 掌骨本身不屈曲
                let v2 = rotX(v2Base, tFlex1);
                let v3 = rotX(v3Base, tFlex1 + tFlex2);

                // 应用初始姿态 (base orient) 到局部骨骼
                v1 = applyBaseOrient(v1);
                v2 = applyBaseOrient(v2);
                v3 = applyBaseOrient(v3);

                // 获取拇指根部(CMC)和食指根部(MCP)的初始坐标，以此连线作为旋转轴
                const p1 = fBasePos[0] || DEFAULT_FINGER_BASE_POS[0];
                const p5 = fBasePos[1] || DEFAULT_FINGER_BASE_POS[1];

                // Account for sideMult in base pos to mirror correctly
                const p1_real = [p1[0] * sideMult, p1[1], p1[2]];
                const p5_real = [p5[0] * sideMult, p5[1], p5[2]];

                const axisOpp = vec3Normalize([p5_real[0] - p1_real[0], p5_real[1] - p1_real[1], p5_real[2] - p1_real[2]]);
                const vRest = vec3Normalize(v1);
                const axisSpread = vec3Normalize(vec3Cross(axisOpp, vRest));

                const spread = (custom3dState.thumbSpread || 0); // 叉乘(cross product)在镜像空间自带手性反转(-1)，故无需再乘以 sideMult
                const opp = (custom3dState.thumbOpposition || 0) * sideMult;
                const twist = (custom3dState.thumbTwist || 0) * sideMult;

                // 虎口张角 (Spread)
                v1 = rotatePointAroundAxis(v1, axisSpread, spread);
                v2 = rotatePointAroundAxis(v2, axisSpread, spread);
                v3 = rotatePointAroundAxis(v3, axisSpread, spread);

                // 对掌抬起 (Opposition)
                v1 = rotatePointAroundAxis(v1, axisOpp, opp);
                v2 = rotatePointAroundAxis(v2, axisOpp, opp);
                v3 = rotatePointAroundAxis(v3, axisOpp, opp);

                // 指腹自旋 (Twist) - 绕当前的掌骨向量自旋
                const vMeta = vec3Normalize(v1);
                v1 = rotatePointAroundAxis(v1, vMeta, twist);
                v2 = rotatePointAroundAxis(v2, vMeta, twist);
                v3 = rotatePointAroundAxis(v3, vMeta, twist);

                // 累加坐标得出最终点位
                const j1 = [mcp[0] + v1[0], mcp[1] + v1[1], mcp[2] + v1[2]];
                dynamicBase3D[baseIdx + 1] = j1;

                const j2 = [j1[0] + v2[0], j1[1] + v2[1], j1[2] + v2[2]];
                dynamicBase3D[baseIdx + 2] = j2;

                const j3 = [j2[0] + v3[0], j2[1] + v3[1], j2[2] + v3[2]];
                dynamicBase3D[baseIdx + 3] = j3;
            } else {
                // 1-4: 四指 (食指、中指、无名指、小拇指) 使用真实解剖正向运动学 (FK) 链算式
                // 骨骼 1 (MCP -> PIP): 关节运动 (屈伸rotX -> 摆动rotY) 叠加上指根初始坐标系变换与手腕X轴掌弓旋转
                let v1 = rotX([0, 0, l1], flex1Rad);
                v1 = rotY(v1, abdRad);
                v1 = applyBaseOrient(v1);
                if (archRad !== 0) {
                    v1 = rotX(v1, archRad);
                }

                const j1 = [mcp[0] + v1[0], mcp[1] + v1[1], mcp[2] + v1[2]];
                dynamicBase3D[baseIdx + 1] = j1;

                // 骨骼 2 (PIP -> DIP): 本地屈伸rotX -> 继承MCP屈伸与摆动 -> 叠加上指根初始坐标系变换与手腕X轴掌弓旋转
                let v2 = rotX([0, 0, l2], flex2Rad);
                v2 = rotX(v2, flex1Rad);
                v2 = rotY(v2, abdRad);
                v2 = applyBaseOrient(v2);
                if (archRad !== 0) {
                    v2 = rotX(v2, archRad);
                }

                const j2 = [j1[0] + v2[0], j1[1] + v2[1], j1[2] + v2[2]];
                dynamicBase3D[baseIdx + 2] = j2;

                // 骨骼 3 (DIP -> TIP): 本地屈伸rotX -> 继承PIP/MCP屈伸与摆动 -> 叠加上指根初始坐标系变换与手腕X轴掌弓旋转
                let v3 = rotX([0, 0, l3], flex2Rad + flex3Rad);
                v3 = rotX(v3, flex1Rad);
                v3 = rotY(v3, abdRad);
                v3 = applyBaseOrient(v3);
                if (archRad !== 0) {
                    v3 = rotX(v3, archRad);
                }

                const j3 = [j2[0] + v3[0], j2[1] + v3[1], j2[2] + v3[2]];
                dynamicBase3D[baseIdx + 3] = j3;
            }
        }

        const yaw = custom3dState.yaw || 0;
        const pitch = custom3dState.pitch !== undefined ? custom3dState.pitch : -90;
        const roll = custom3dState.roll || 0;

        const radY = (yaw * Math.PI) / 180;
        const radP = (pitch * Math.PI) / 180;
        const radR = (roll * Math.PI) / 180;

        const cy = Math.cos(radY), sy = Math.sin(radY);
        const cp = Math.cos(radP), sp = Math.sin(radP);
        const cr = Math.cos(radR), sr = Math.sin(radR);

        const canvasW = workingPose.canvas_width || 512;
        const canvasH = workingPose.canvas_height || 512;

        // 拍摄距离 (以像素为单位，默认 2000px，掌根深度设在 Z=distance 平面)
        const dist = Math.max(10, custom3dState.distance !== undefined ? custom3dState.distance : 2000);

        // 相机拍摄中心 (直接以显示像素坐标作为中心参数，无限制允许小数)
        const cx = custom3dState.camCenterX !== undefined ? custom3dState.camCenterX : (canvasW / 2);
        const cyCenter = custom3dState.camCenterY !== undefined ? custom3dState.camCenterY : (canvasH / 2);

        // 手根节点在 3D 空间中的坐标，确保在掌根处无论距离如何缩放，2D 投影永远焊死在原位 root2d (x, y)
        const wristWorldX = root2d.x - cx;
        const wristWorldY = cyCenter - root2d.y;
        const wristWorldZ = 0;

        custom3dState.projectedPts = dynamicBase3D.map(([X, Y, Z]) => {
            // 局部坐标系内先后施加 Roll (局部Z), Pitch (局部X), Yaw (局部Y)
            const rx = X * cr - Y * sr;
            const ry = X * sr + Y * cr;
            const rz = Z;

            const px = rx;
            const py = ry * cp - rz * sp;
            const pz = ry * sp + rz * cp;

            const localX = px * cy + pz * sy;
            const localY = py;
            const localZ = -px * sy + pz * cy;

            // 合成到以手掌根为原点的 3D 世界空间
            const worldX = wristWorldX + localX;
            const worldY = wristWorldY + localY;
            const worldZ = wristWorldZ + localZ;

            // 透视投影比例：通过反向缩放补偿 dist / (dist - worldZ)，锁定掌根基准投影大小恒定不变
            // worldZ > 0 (朝向视点靠近/伸出): 缩放 > 1 (近大); worldZ < 0: 缩放 < 1 (远小)
            const effDist = Math.max(1, dist - worldZ);
            const projFactor = dist / effDist;

            const screenX = cx + worldX * projFactor;
            const screenY = cyCenter - worldY * projFactor; // 转换回画布 2D 坐标 (Y 向下)

            return {
                x: screenX,
                y: screenY,
                distZ: effDist
            };
        });
    };

    const open3DCustomHandMode = (pIdx, partName) => {
        const cw = workingPose.canvas_width || (state && state.zoom ? state.zoom.w : 512) || 512;
        const ch = workingPose.canvas_height || (state && state.zoom ? state.zoom.h : 512) || 512;

        custom3dState.active = true;
        custom3dState.personIndex = pIdx;
        custom3dState.handKey = partName;
        custom3dState.isLeft = (partName === 'hand_left_keypoints_2d');
        custom3dState.yaw = 0;
        custom3dState.pitch = -90;
        custom3dState.roll = 0;
        custom3dState.distance = 2000;
        custom3dState.camCenterX = cw / 2;
        custom3dState.camCenterY = ch / 2;

        const p = workingPose.people[pIdx];
        let rootX = null, rootY = null;

        if (p && p[partName] && p[partName].length >= 3 && p[partName][2] > 0) {
            rootX = p[partName][0];
            rootY = p[partName][1];
        } else if (p && p.pose_keypoints_2d && p.pose_keypoints_2d.length >= 24) {
            const wristIdx = (partName === 'hand_left_keypoints_2d') ? 7 : 4;
            if (p.pose_keypoints_2d[wristIdx * 3 + 2] > 0) {
                rootX = p.pose_keypoints_2d[wristIdx * 3];
                rootY = p.pose_keypoints_2d[wristIdx * 3 + 1];
            }
        }

        if (rootX === null || rootY === null) {
            rootX = cw / 2;
            rootY = ch / 2;
        }

        custom3dState.initialRoot2d = { x: rootX, y: rootY };
        custom3dState.root2d = { x: rootX, y: rootY };
        update3DHandProjection();

        // 进入 3D 自定义模式时清空常规点位多选与变换包围盒
        selSet.clear();
        calcBBox();
        renderTree();

        const panel = document.getElementById("dt-3d-hand-panel");
        if (panel) {
            panel.style.display = "flex";
            // 恢复之前保存的位置并限制在画布包装区内
            if (state.ui && state.ui.hand_3d_panel_pos && state.ui.hand_3d_panel_pos.left !== undefined) {
                panel.style.right = 'auto';
                const wrapper = document.getElementById("dt-canvas-wrapper");
                let targetLeft = state.ui.hand_3d_panel_pos.left;
                let targetTop = state.ui.hand_3d_panel_pos.top;
                if (wrapper) {
                    const maxLeft = Math.max(0, wrapper.clientWidth - panel.offsetWidth);
                    const maxTop = Math.max(0, wrapper.clientHeight - panel.offsetHeight);
                    targetLeft = Math.max(0, Math.min(targetLeft, maxLeft));
                    targetTop = Math.max(0, Math.min(targetTop, maxTop));
                }
                panel.style.left = targetLeft + 'px';
                panel.style.top = targetTop + 'px';
            } else {
                panel.style.right = '15px';
                panel.style.top = '15px';
                panel.style.left = 'auto';
            }

            const radioLeft = document.getElementById("dt-3d-side-left");
            const radioRight = document.getElementById("dt-3d-side-right");
            if (radioLeft && radioRight) {
                radioLeft.checked = custom3dState.isLeft;
                radioRight.checked = !custom3dState.isLeft;
            }

            const yawNum = document.getElementById("dt-3d-yaw-num");
            const pitchNum = document.getElementById("dt-3d-pitch-num");
            const rollNum = document.getElementById("dt-3d-roll-num");

            const distNum = document.getElementById("dt-3d-dist-num");
            const camxNum = document.getElementById("dt-3d-camx-num");
            const camyNum = document.getElementById("dt-3d-camy-num");
            const posxNum = document.getElementById("dt-3d-posx-num");
            const posyNum = document.getElementById("dt-3d-posy-num");

            if (yawNum) yawNum.value = "0°";
            if (pitchNum) pitchNum.value = "-90°";
            if (rollNum) rollNum.value = "0°";
            if (distNum) distNum.value = "2000";
            if (camxNum) camxNum.value = parseFloat(custom3dState.camCenterX.toFixed(2)).toString();
            if (camyNum) camyNum.value = parseFloat(custom3dState.camCenterY.toFixed(2)).toString();
            if (posxNum && custom3dState.root2d) posxNum.value = parseFloat(custom3dState.root2d.x.toFixed(2)).toString();
            if (posyNum && custom3dState.root2d) posyNum.value = parseFloat(custom3dState.root2d.y.toFixed(2)).toString();

            custom3dState.scaleGlobal = 1.0;
            custom3dState.scaleLength = 1.0;
            custom3dState.scaleWidth = 1.0;
            custom3dState.scaleThickness = 1.0;
            custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
            custom3dState.fingerProportions = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerScales = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
            custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
            custom3dState.fingerAbduction = [0, 0, 0, 0, 0];
            custom3dState.thumbSpread = 0;
            custom3dState.thumbOpposition = 0;
            custom3dState.thumbTwist = 0;
            custom3dState.palmArch = 0;
            custom3dState.fingerFlexions = [
                [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]
            ];

            const scalegEl = document.getElementById("dt-3d-scaleg-num");
            const scalelEl = document.getElementById("dt-3d-scalel-num");
            const scalewEl = document.getElementById("dt-3d-scalew-num");
            const scaletEl = document.getElementById("dt-3d-scalet-num");
            if (scalegEl) scalegEl.value = "1.00";
            if (scalelEl) scalelEl.value = "1.00";
            if (scalewEl) scalewEl.value = "1.00";
            if (scaletEl) scaletEl.value = "1.00";
            for (let f = 0; f < 5; f++) {
                const scaleEl = document.getElementById(`dt-3d-fscaletot-${f}`);
                if (scaleEl) scaleEl.value = "1.00";
                const totEl = document.getElementById(`dt-3d-ftotallen-${f}`);
                if (totEl) totEl.value = DEFAULT_FINGER_BASE_LENGTHS[f].toFixed(2);
                for (let j = 0; j < 3; j++) {
                    const el = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                    if (el) el.value = DEFAULT_FINGER_PROPORTIONS[f][j].toFixed(2);
                }
            }
            // 重置指根初始位置 UI
            for (let f = 0; f < 5; f++) {
                for (let a = 0; a < 3; a++) {
                    const el = document.getElementById(`dt-3d-fbasepos-${f}-${a}`);
                    if (el) el.value = `${DEFAULT_FINGER_BASE_POS[f][a]}`;
                }
            }
            // 重置指根初始姿态 UI
            for (let f = 0; f < 5; f++) {
                for (let a = 0; a < 3; a++) {
                    const el = document.getElementById(`dt-3d-fbase-${f}-${a}`);
                    if (el) el.value = `${DEFAULT_FINGER_BASE_ORIENT[f][a]}°`;
                }
            }
            // 重置摆动 UI
            for (let f = 0; f < 5; f++) {
                const el = document.getElementById(`dt-3d-fabd-${f}`);
                if (el) el.value = "0°";
            }
            // 重置屈曲 UI
            for (let f = 0; f < 5; f++) {
                for (let j = 0; j < 3; j++) {
                    const el = document.getElementById(`dt-3d-fflex-${f}-${j}`);
                    if (el) el.value = "0°";
                }
            }
            const thumbSpreadEl = document.getElementById("dt-3d-thumb-spread");
            if (thumbSpreadEl) thumbSpreadEl.value = "0°";
            const thumbOppEl = document.getElementById("dt-3d-thumb-opp");
            if (thumbOppEl) thumbOppEl.value = "0°";
            const thumbTwistEl = document.getElementById("dt-3d-thumb-twist");
            if (thumbTwistEl) thumbTwistEl.value = "0°";
            const palmArchEl = document.getElementById("dt-3d-palm-arch");
            if (palmArchEl) palmArchEl.value = "0°";
            if (typeof flexSelectedSet !== 'undefined') {
                flexSelectedSet.clear();
                if (typeof updateFlexionUI === 'function') updateFlexionUI();
            }
            if (typeof matrixSelectedSet !== 'undefined') {
                matrixSelectedSet.clear();
                if (typeof updateMatrixUI === 'function') updateMatrixUI();
            }
            if (typeof fslSelectedSet !== 'undefined') {
                fslSelectedSet.clear();
                if (typeof updateFslUI === 'function') updateFslUI();
            }

            // 动态读取并设置动作模板与形状模板下拉列表
            loadAndRenderPresetOptions("hand_poses");
            loadAndRenderPresetOptions("hand_shapes");
        }
        drawCanvas();
    };

    // 3D 手部自定义浮动面板事件绑定
    const radio3DLeft = document.getElementById("dt-3d-side-left");
    const radio3DRight = document.getElementById("dt-3d-side-right");
    if (radio3DLeft && radio3DRight) {
        radio3DLeft.addEventListener("change", () => {
            if (radio3DLeft.checked && !custom3dState.isLeft) {
                custom3dState.isLeft = true;
                update3DHandProjection();
                drawCanvas();
            }
        });
        radio3DRight.addEventListener("change", () => {
            if (radio3DRight.checked && custom3dState.isLeft) {
                custom3dState.isLeft = false;
                update3DHandProjection();
                drawCanvas();
            }
        });
    }

    // 动态同步 3D 相机中心 DOM 输入框
    const update3DCenterInputs = () => {
        const camxNum = document.getElementById("dt-3d-camx-num");
        const camyNum = document.getElementById("dt-3d-camy-num");
        if (custom3dState.camCenterX !== undefined && camxNum) {
            camxNum.value = parseFloat(custom3dState.camCenterX.toFixed(2));
        }
        if (custom3dState.camCenterY !== undefined && camyNum) {
            camyNum.value = parseFloat(custom3dState.camCenterY.toFixed(2));
        }
    };

    // 动态同步 3D 手部位置 (根骨骼绝对坐标) DOM 输入框
    const update3DHandPosInputs = () => {
        const posxNum = document.getElementById("dt-3d-posx-num");
        const posyNum = document.getElementById("dt-3d-posy-num");
        if (custom3dState.root2d && posxNum) {
            posxNum.value = parseFloat(custom3dState.root2d.x.toFixed(2));
        }
        if (custom3dState.root2d && posyNum) {
            posyNum.value = parseFloat(custom3dState.root2d.y.toFixed(2));
        }
    };

    // ================= 3D 自定义面板统一数值输入框双模交互 (拖拽 / 点击输入) =================
    /**
     * 统一 3D 数值输入框双模交互绑定函数:
     * 1. 拖拽模式(未聚焦状态): 鼠标拖动调整数值，绝对禁止文本选中(无蓝底白字效果)。
     * 2. 点击进入输入模式: 未拖拽且单击时，自动聚焦(focus)并全选文本(select)。
     * 3. 输入模式(已聚焦状态): 保持输入模式，支持文本光标定位与拖拽文本选区(蓝底白字)，绝对禁止触发拖拽调整数值。
     * 4. 退出输入模式: 按回车(Enter)、Esc 或点击别处失焦(blur)时统一解析提交数值，格式化显示，恢复拖拽/点击交互。
     */
    const setupDualModeNumericInput = (inputEl, config = {}) => {
        if (!inputEl) return;

        inputEl.readOnly = true;
        inputEl.style.cursor = "ew-resize";
        inputEl.style.userSelect = "none";
        inputEl.style.webkitUserSelect = "none";

        let isDragging = false;
        let startX = 0;
        let startVal = 0;
        let hasMoved = false;

        inputEl.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;

            // 点击新控件时，若存在其他已聚焦输入框，立即触发其失焦退出输入模式
            if (document.activeElement && document.activeElement !== inputEl && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }

            // 如果当前已处于聚焦输入状态，则由原生输入框处理文本交互与选区(允许蓝底白字选区)，绝对不触发拖动改值
            if (document.activeElement === inputEl) {
                return;
            }

            // 未聚焦状态下，阻止浏览器默认文本选择行为，避免拖拽时选中文字
            e.preventDefault();
            isDragging = true;
            hasMoved = false;
            startX = e.clientX;

            if (config.getValue) {
                startVal = config.getValue();
            } else {
                const rawNum = config.parseInput ? config.parseInput(inputEl.value) : parseFloat(inputEl.value);
                startVal = isNaN(rawNum) ? 0 : rawNum;
            }

            if (config.onDragStart) {
                config.onDragStart(e, startVal);
            }

            const onPointerMove = (moveEvt) => {
                if (!isDragging) return;
                const dx = moveEvt.clientX - startX;
                if (Math.abs(dx) >= 1) {
                    hasMoved = true;
                    // 清理任何潜在的文本选中状态
                    if (window.getSelection) {
                        const sel = window.getSelection();
                        if (sel && sel.removeAllRanges) sel.removeAllRanges();
                    }

                    if (config.onDragMove) {
                        config.onDragMove(dx, moveEvt, startVal);
                    } else {
                        const sens = config.sensitivity !== undefined ? config.sensitivity : 0.25;
                        let newVal = startVal + dx * sens;
                        if (config.isInteger) newVal = Math.round(newVal);
                        if (isFinite(config.min)) newVal = Math.max(config.min, newVal);
                        if (isFinite(config.max)) newVal = Math.min(config.max, newVal);
                        if (!config.isInteger && config.precision !== undefined) {
                            newVal = parseFloat(newVal.toFixed(config.precision));
                        }

                        if (config.setValue) config.setValue(newVal);
                        inputEl.value = config.formatDisplay ? config.formatDisplay(newVal) : `${newVal}`;
                        update3DHandProjection();
                        drawCanvas();
                    }
                }
            };

            const onPointerUp = (upEvt) => {
                if (isDragging) {
                    isDragging = false;
                    window.removeEventListener("pointermove", onPointerMove);
                    window.removeEventListener("pointerup", onPointerUp);

                    if (config.onDragEnd) {
                        config.onDragEnd(hasMoved, upEvt);
                    }

                    if (!hasMoved) {
                        // 单击：进入输入模式并全选
                        inputEl.readOnly = false;
                        inputEl.style.cursor = "text";
                        inputEl.style.userSelect = "text";
                        inputEl.style.webkitUserSelect = "text";
                        inputEl.focus();
                        inputEl.select();
                    } else {
                        // 拖拽结束：保持非聚焦状态
                        inputEl.readOnly = true;
                        inputEl.style.cursor = "ew-resize";
                        inputEl.style.userSelect = "none";
                        inputEl.style.webkitUserSelect = "none";
                    }
                }
            };

            window.addEventListener("pointermove", onPointerMove);
            window.addEventListener("pointerup", onPointerUp);
        });

        // 键盘回车或 Esc 触发提交失焦
        inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                inputEl.blur();
            }
        });

        // 获得焦点进入输入模式时背景变深并保持统一边框，消除浏览器默认高亮描边
        inputEl.addEventListener("focus", () => {
            inputEl.style.background = "#0c0c0c";
            inputEl.style.border = "1px solid #555";
            inputEl.style.outline = "none";
        });

        // 失焦时统一解析并提交数值，恢复非聚焦拖拽样式与背景色，并清除文本选中高亮与描边
        inputEl.addEventListener("blur", () => {
            inputEl.readOnly = true;
            inputEl.style.cursor = "ew-resize";
            inputEl.style.userSelect = "none";
            inputEl.style.webkitUserSelect = "none";
            inputEl.style.background = "#222";
            inputEl.style.border = "1px solid #555";
            inputEl.style.outline = "none";

            // 取消文本选区高亮（防止浏览器失焦后仍保留蓝色文本选中背景）
            if (typeof inputEl.setSelectionRange === "function") {
                try {
                    inputEl.setSelectionRange(0, 0);
                } catch (e) { }
            }
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }

            const rawStr = inputEl.value;
            let val = config.parseInput ? config.parseInput(rawStr) : parseFloat(rawStr.replace(/[^0-9.-]/g, ''));
            if (isNaN(val)) {
                val = config.getValue ? config.getValue() : 0;
            }
            if (isFinite(config.min)) val = Math.max(config.min, val);
            if (isFinite(config.max)) val = Math.min(config.max, val);
            if (config.isInteger) val = Math.round(val);
            else if (config.precision !== undefined) val = parseFloat(val.toFixed(config.precision));

            if (config.setValue) config.setValue(val);
            if (config.onCommit) config.onCommit(val);

            inputEl.value = config.formatDisplay ? config.formatDisplay(val) : `${val}`;
            update3DHandProjection();
            drawCanvas();
        });
    };

    // 全局捕获 pointerdown：点击任何非当前聚焦输入框的目标元素时，强制使当前聚焦的数值输入框失焦退出编辑模式并清除文本选区
    window.addEventListener("pointerdown", (e) => {
        if (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA") && document.activeElement !== e.target) {
            const el = document.activeElement;
            if (typeof el.setSelectionRange === "function") {
                try { el.setSelectionRange(0, 0); } catch (err) { }
            }
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }
            el.blur();
        }
    }, true);

    // ================= 相机与手掌姿态数值框绑定 =================
    setupDualModeNumericInput(document.getElementById("dt-3d-yaw-num"), {
        getValue: () => custom3dState.yaw || 0,
        setValue: (v) => { custom3dState.yaw = v; },
        formatDisplay: (v) => `${v}°`,
        sensitivity: 0.25,
        isInteger: true
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-pitch-num"), {
        getValue: () => custom3dState.pitch !== undefined ? custom3dState.pitch : -90,
        setValue: (v) => { custom3dState.pitch = v; },
        formatDisplay: (v) => `${v}°`,
        sensitivity: 0.25,
        isInteger: true
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-roll-num"), {
        getValue: () => custom3dState.roll || 0,
        setValue: (v) => { custom3dState.roll = v; },
        formatDisplay: (v) => `${v}°`,
        sensitivity: 0.25,
        isInteger: true
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-dist-num"), {
        getValue: () => custom3dState.distance !== undefined ? custom3dState.distance : 2000,
        setValue: (v) => { custom3dState.distance = v; },
        formatDisplay: (v) => `${v}`,
        min: 10,
        sensitivity: 1.0,
        isInteger: true
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-camx-num"), {
        getValue: () => custom3dState.camCenterX !== undefined ? custom3dState.camCenterX : 256,
        setValue: (v) => { custom3dState.camCenterX = v; },
        formatDisplay: (v) => parseFloat(v.toFixed(2)).toString(),
        sensitivity: 1.0,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-camy-num"), {
        getValue: () => custom3dState.camCenterY !== undefined ? custom3dState.camCenterY : 256,
        setValue: (v) => { custom3dState.camCenterY = v; },
        formatDisplay: (v) => parseFloat(v.toFixed(2)).toString(),
        sensitivity: 1.0,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-posx-num"), {
        getValue: () => custom3dState.root2d ? custom3dState.root2d.x : 256,
        setValue: (v) => {
            if (!custom3dState.root2d) custom3dState.root2d = { x: 256, y: 256 };
            custom3dState.root2d.x = v;
            update3DHandProjection();
            drawCanvas();
        },
        formatDisplay: (v) => parseFloat(v.toFixed(2)).toString(),
        sensitivity: 1.0,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-posy-num"), {
        getValue: () => custom3dState.root2d ? custom3dState.root2d.y : 256,
        setValue: (v) => {
            if (!custom3dState.root2d) custom3dState.root2d = { x: 256, y: 256 };
            custom3dState.root2d.y = v;
            update3DHandProjection();
            drawCanvas();
        },
        formatDisplay: (v) => parseFloat(v.toFixed(2)).toString(),
        sensitivity: 1.0,
        precision: 2
    });

    // ================= 指根初始位置 核心控制 =================
    const basePosCells = document.querySelectorAll(".dt-3d-basepos-cell");
    basePosCells.forEach(cell => {
        const fIdx = parseInt(cell.dataset.f);
        const axisIdx = parseInt(cell.dataset.axis); // 0: X, 1: Y, 2: Z
        setupDualModeNumericInput(cell, {
            getValue: () => {
                if (!custom3dState.fingerBasePos) {
                    custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
                }
                return custom3dState.fingerBasePos[fIdx] ? (custom3dState.fingerBasePos[fIdx][axisIdx] ?? DEFAULT_FINGER_BASE_POS[fIdx][axisIdx]) : DEFAULT_FINGER_BASE_POS[fIdx][axisIdx];
            },
            setValue: (v) => {
                if (!custom3dState.fingerBasePos) {
                    custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
                }
                if (!custom3dState.fingerBasePos[fIdx]) {
                    custom3dState.fingerBasePos[fIdx] = [...DEFAULT_FINGER_BASE_POS[fIdx]];
                }
                custom3dState.fingerBasePos[fIdx][axisIdx] = v;
            },
            formatDisplay: (v) => `${v}`,
            sensitivity: 0.25,
            precision: 1
        });
    });

    const basePosResetBtn = document.getElementById("dt-3d-basepos-reset");
    if (basePosResetBtn) {
        basePosResetBtn.addEventListener("click", () => {
            custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
            basePosCells.forEach(cell => {
                const fIdx = parseInt(cell.dataset.f);
                const axisIdx = parseInt(cell.dataset.axis);
                cell.value = `${DEFAULT_FINGER_BASE_POS[fIdx][axisIdx]}`;
            });
            update3DHandProjection();
            drawCanvas();
        });
    }

    // ================= 指根初始坐标系姿态 核心控制 =================
    const baseOrientCells = document.querySelectorAll(".dt-3d-baseorient-cell");
    baseOrientCells.forEach(cell => {
        const fIdx = parseInt(cell.dataset.f);
        const axisIdx = parseInt(cell.dataset.axis); // 0: Y(Yaw), 1: X(Pitch), 2: Z(Roll/Twist)
        setupDualModeNumericInput(cell, {
            getValue: () => {
                if (!custom3dState.fingerBaseOrient) {
                    custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
                }
                return custom3dState.fingerBaseOrient[fIdx] ? (custom3dState.fingerBaseOrient[fIdx][axisIdx] ?? DEFAULT_FINGER_BASE_ORIENT[fIdx][axisIdx]) : DEFAULT_FINGER_BASE_ORIENT[fIdx][axisIdx];
            },
            setValue: (v) => {
                if (!custom3dState.fingerBaseOrient) {
                    custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
                }
                if (!custom3dState.fingerBaseOrient[fIdx]) {
                    custom3dState.fingerBaseOrient[fIdx] = [...DEFAULT_FINGER_BASE_ORIENT[fIdx]];
                }
                custom3dState.fingerBaseOrient[fIdx][axisIdx] = v;
            },
            formatDisplay: (v) => `${v}°`,
            min: -180,
            max: 180,
            sensitivity: 0.25,
            isInteger: true
        });
    });

    const baseOrientResetBtn = document.getElementById("dt-3d-baseorient-reset");
    if (baseOrientResetBtn) {
        baseOrientResetBtn.addEventListener("click", () => {
            custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
            baseOrientCells.forEach(cell => {
                const fIdx = parseInt(cell.dataset.f);
                const axisIdx = parseInt(cell.dataset.axis);
                cell.value = `${DEFAULT_FINGER_BASE_ORIENT[fIdx][axisIdx]}°`;
            });
            update3DHandProjection();
            drawCanvas();
        });
    }

    // ================= 手指摆动 (Abduction) 核心控制 =================
    const abdCells = document.querySelectorAll(".dt-3d-abd-cell");
    abdCells.forEach(cell => {
        const fIdx = parseInt(cell.dataset.f);
        const minLimit = (fIdx === 0) ? -90 : -45;
        const maxLimit = (fIdx === 0) ? 90 : 45;
        setupDualModeNumericInput(cell, {
            getValue: () => (custom3dState.fingerAbduction && custom3dState.fingerAbduction[fIdx]) || 0,
            setValue: (v) => {
                if (!custom3dState.fingerAbduction) custom3dState.fingerAbduction = [0, 0, 0, 0, 0];
                custom3dState.fingerAbduction[fIdx] = v;
            },
            formatDisplay: (v) => `${v}°`,
            min: minLimit,
            max: maxLimit,
            sensitivity: 0.25,
            isInteger: true
        });
    });

    const abdResetBtn = document.getElementById("dt-3d-abd-reset");
    if (abdResetBtn) {
        abdResetBtn.addEventListener("click", () => {
            custom3dState.fingerAbduction = [0, 0, 0, 0, 0];
            abdCells.forEach(cell => {
                cell.value = "0°";
            });
            update3DHandProjection();
            drawCanvas();
        });
    }

    // ================= 手指屈曲 (Flexion) 矩阵联动核心控制 =================
    let flexSelectedSet = new Set();
    let flexStartDegMap = new Map();

    const updateFlexionUI = () => {
        // 更新 5 根手指 x 3 节 = 15 个单元格高亮与数值显示
        for (let f = 0; f < 5; f++) {
            for (let j = 0; j < 3; j++) {
                const cell = document.getElementById(`dt-3d-fflex-${f}-${j}`);
                if (!cell) continue;
                const isSelected = flexSelectedSet.has(`${f}-${j}`);
                const isFocused = (document.activeElement === cell);
                const currentDeg = custom3dState.fingerFlexions[f] ? custom3dState.fingerFlexions[f][j] : 0;
                cell.value = `${currentDeg}°`;
                if (isSelected) {
                    cell.style.borderColor = isFocused ? "#66bb6a" : "#4CAF50";
                    cell.style.background = isFocused ? "#0b1c0e" : "#1b3a20";
                    cell.style.color = isFocused ? "#a5d6a7" : "#81C784";
                } else {
                    cell.style.borderColor = isFocused ? "#777" : "#444";
                    cell.style.background = isFocused ? "#0c0c0c" : "#222";
                    cell.style.color = "#fff";
                }
            }
        }

        // 更新列头高亮 (MCP=0, PIP=1, DIP=2)，检测四指 (f=1..4)
        for (let j = 0; j < 3; j++) {
            const hdrCol = document.getElementById(`dt-3d-flex-hdr-col-${j}`);
            if (!hdrCol) continue;
            let count = 0;
            for (let f = 1; f <= 4; f++) {
                if (flexSelectedSet.has(`${f}-${j}`)) count++;
            }
            if (count === 4) {
                hdrCol.style.borderColor = "#4CAF50";
                hdrCol.style.background = "#1b3a20";
                hdrCol.style.color = "#81C784";
            } else {
                hdrCol.style.borderColor = "#444";
                hdrCol.style.background = "#222";
                hdrCol.style.color = "#aaa";
            }
        }

        // 更新行头高亮 (拇=0, 食=1, 中=2, 无名=3, 小=4)
        const rowHdrs = document.querySelectorAll(".dt-3d-flex-row-hdr");
        rowHdrs.forEach(hdr => {
            const f = parseInt(hdr.dataset.row);
            const maxJ = (f === 0) ? 2 : 3;
            let count = 0;
            for (let j = 0; j < maxJ; j++) {
                if (flexSelectedSet.has(`${f}-${j}`)) count++;
            }
            if (count === maxJ) {
                hdr.style.borderColor = "#4CAF50";
                hdr.style.background = "#1b3a20";
                hdr.style.color = "#81C784";
            } else {
                hdr.style.borderColor = "#444";
                hdr.style.background = "#222";
                hdr.style.color = "#aaa";
            }
        });

        // 更新全选角块高亮 (仅针对四指 12 个单元格)
        const hdrAll = document.getElementById("dt-3d-flex-hdr-all");
        if (hdrAll) {
            let fourFingersCount = 0;
            for (let f = 1; f <= 4; f++) {
                for (let j = 0; j < 3; j++) {
                    if (flexSelectedSet.has(`${f}-${j}`)) fourFingersCount++;
                }
            }
            if (fourFingersCount === 12) {
                hdrAll.style.borderColor = "#4CAF50";
                hdrAll.style.background = "#1b3a20";
                hdrAll.style.color = "#81C784";
            } else {
                hdrAll.style.borderColor = "#444";
                hdrAll.style.background = "#222";
                hdrAll.style.color = "#aaa";
            }
        }
    };

    // 获取屈曲关节的上下限角度限制：拇指(f=0)及所有手指第1节(j=0)为 [-30, 110]，四指第2节(j=1)为 [-5, 110]，四指第3节(j=2)为 [-5, 85]
    const getFlexionLimits = (f, j) => {
        if (f === 0 || j === 0) {
            return { min: -30, max: 110 };
        }
        if (j === 1) {
            return { min: -5, max: 110 };
        }
        if (j === 2) {
            return { min: -5, max: 85 };
        }
        return { min: -30, max: 110 };
    };

    // 绑定 15 个屈曲单元格的单选/多选/左右拖拽联动控制 + 双击进入输入模式批量应用
    const flexCells = document.querySelectorAll(".dt-3d-flex-cell");
    flexCells.forEach(cell => {
        const fIdx = parseInt(cell.dataset.f);
        const jIdx = parseInt(cell.dataset.j);
        const cellKey = `${fIdx}-${jIdx}`;

        cell.readOnly = true;
        cell.style.cursor = "ew-resize";
        cell.style.userSelect = "none";
        cell.style.webkitUserSelect = "none";

        let isDragging = false;
        let startX = 0;
        let hasMoved = false;
        let wasAlreadySelected = false;
        let lastClickTime = 0;

        cell.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;

            // 点击新单元格时，若存在其他已聚焦输入框，立即触发其失焦退出输入模式
            if (document.activeElement && document.activeElement !== cell && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }

            // 如果已处于输入聚焦状态，由原生输入框处理文本选区与光标，不触发拖动或选中切换
            if (document.activeElement === cell) return;

            e.preventDefault();
            isDragging = true;
            hasMoved = false;
            startX = e.clientX;
            const isShift = !!e.shiftKey;

            wasAlreadySelected = flexSelectedSet.has(cellKey);
            if (isShift) {
                if (!wasAlreadySelected) {
                    flexSelectedSet.add(cellKey);
                }
            } else {
                if (!wasAlreadySelected) {
                    flexSelectedSet.clear();
                    flexSelectedSet.add(cellKey);
                }
            }
            updateFlexionUI();

            // 快照当前所有选中单元格的起始度数
            flexStartDegMap.clear();
            flexSelectedSet.forEach(key => {
                const [f, j] = key.split("-").map(Number);
                const cur = custom3dState.fingerFlexions[f] ? custom3dState.fingerFlexions[f][j] : 0;
                flexStartDegMap.set(key, cur);
            });

            const onPointerMove = (moveEvt) => {
                if (!isDragging) return;
                const dx = moveEvt.clientX - startX;
                if (Math.abs(dx) >= 1) {
                    hasMoved = true;
                    if (window.getSelection) {
                        const sel = window.getSelection();
                        if (sel && sel.removeAllRanges) sel.removeAllRanges();
                    }
                    const deltaDeg = Math.round(dx / 4);
                    flexSelectedSet.forEach(key => {
                        const [f, j] = key.split("-").map(Number);
                        const baseDeg = flexStartDegMap.get(key) || 0;
                        const lim = getFlexionLimits(f, j);
                        let newDeg = Math.max(lim.min, Math.min(lim.max, baseDeg + deltaDeg));
                        if (!custom3dState.fingerFlexions[f]) custom3dState.fingerFlexions[f] = [0, 0, 0];
                        custom3dState.fingerFlexions[f][j] = newDeg;
                    });
                    updateFlexionUI();
                    update3DHandProjection();
                    drawCanvas();
                }
            };

            const onPointerUp = () => {
                if (isDragging) {
                    isDragging = false;
                    window.removeEventListener("pointermove", onPointerMove);
                    window.removeEventListener("pointerup", onPointerUp);

                    if (!hasMoved) {
                        const now = performance.now();
                        const isFastDbl = (now - lastClickTime < 300);
                        lastClickTime = now;

                        if (isFastDbl) {
                            lastClickTime = 0;
                            if (!isShift) {
                                flexSelectedSet.clear();
                            }
                            flexSelectedSet.add(cellKey);
                            cell.readOnly = false;
                            cell.style.cursor = "text";
                            cell.style.userSelect = "text";
                            cell.style.webkitUserSelect = "text";
                            cell.focus();
                            cell.select();
                            updateFlexionUI();
                        } else {
                            if (isShift) {
                                // 按住 shift 单击已选中的项：取消选中该项
                                if (wasAlreadySelected) {
                                    flexSelectedSet.delete(cellKey);
                                    updateFlexionUI();
                                }
                            } else {
                                // 纯点击（未按 shift）：清除其他数值框的选中状态，仅选中当前项
                                if (wasAlreadySelected && flexSelectedSet.size > 1) {
                                    flexSelectedSet.clear();
                                    flexSelectedSet.add(cellKey);
                                    updateFlexionUI();
                                }
                            }
                        }
                    } else {
                        lastClickTime = 0;
                    }
                }
            };

            window.addEventListener("pointermove", onPointerMove);
            window.addEventListener("pointerup", onPointerUp);
        });

        // 阻止原生 500ms 慢速 dblclick 事件干扰，改用 pointerup 内部 300ms 精确双击检测
        cell.addEventListener("dblclick", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });

        cell.addEventListener("focus", () => {
            updateFlexionUI();
        });

        cell.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                cell.blur();
            }
        });

        // 焦点消失或回车提交时，将数值应用到所有选中的屈曲单元格
        cell.addEventListener("blur", () => {
            cell.readOnly = true;
            cell.style.cursor = "ew-resize";
            cell.style.userSelect = "none";
            cell.style.webkitUserSelect = "none";

            // 取消文本选区高亮（防止浏览器失焦后仍保留蓝色文本选中背景）
            if (typeof cell.setSelectionRange === "function") {
                try {
                    cell.setSelectionRange(0, 0);
                } catch (e) { }
            }
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }

            const rawStr = cell.value;
            let val = parseFloat(rawStr.replace(/[^0-9.-]/g, ''));
            if (isNaN(val)) {
                val = custom3dState.fingerFlexions[fIdx] ? custom3dState.fingerFlexions[fIdx][jIdx] : 0;
            }
            val = Math.round(val);

            if (flexSelectedSet.size === 0) {
                flexSelectedSet.add(cellKey);
            }

            flexSelectedSet.forEach(key => {
                const [f, j] = key.split("-").map(Number);
                const lim = getFlexionLimits(f, j);
                const clampedVal = Math.max(lim.min, Math.min(lim.max, val));
                if (!custom3dState.fingerFlexions[f]) custom3dState.fingerFlexions[f] = [0, 0, 0];
                custom3dState.fingerFlexions[f][j] = clampedVal;
            });

            updateFlexionUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 屈曲板块列头点击与重置
    const flexColHdrs = document.querySelectorAll(".dt-3d-flex-col-hdr");
    flexColHdrs.forEach(hdr => {
        const j = parseInt(hdr.dataset.col);
        hdr.addEventListener("click", (e) => {
            if (e.target.closest(".dt-3d-flex-reset-col")) return;
            const isShift = !!e.shiftKey;
            let count = 0;
            for (let f = 1; f <= 4; f++) {
                if (flexSelectedSet.has(`${f}-${j}`)) count++;
            }
            const isAllColSelected = (count === 4);

            if (isShift) {
                // 按住 Shift 多选/反选该列
                if (isAllColSelected) {
                    for (let f = 1; f <= 4; f++) flexSelectedSet.delete(`${f}-${j}`);
                } else {
                    for (let f = 1; f <= 4; f++) flexSelectedSet.add(`${f}-${j}`);
                }
            } else {
                // 纯点击（未按 Shift）：取消其他所有多选项，单选该列；若当前仅选中该列，则取消选中
                if (isAllColSelected && flexSelectedSet.size === 4) {
                    flexSelectedSet.clear();
                } else {
                    flexSelectedSet.clear();
                    for (let f = 1; f <= 4; f++) flexSelectedSet.add(`${f}-${j}`);
                }
            }
            updateFlexionUI();
        });
    });

    const flexResetCols = document.querySelectorAll(".dt-3d-flex-reset-col");
    flexResetCols.forEach(btn => {
        const j = parseInt(btn.dataset.col);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            for (let f = 1; f <= 4; f++) {
                if (custom3dState.fingerFlexions[f]) custom3dState.fingerFlexions[f][j] = 0;
            }
            updateFlexionUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 屈曲板块行头点击与重置
    const flexRowHdrs = document.querySelectorAll(".dt-3d-flex-row-hdr");
    flexRowHdrs.forEach(hdr => {
        const f = parseInt(hdr.dataset.row);
        const maxJ = (f === 0) ? 2 : 3;
        hdr.addEventListener("click", (e) => {
            if (e.target.closest(".dt-3d-flex-reset-row")) return;
            const isShift = !!e.shiftKey;
            let count = 0;
            for (let j = 0; j < maxJ; j++) {
                if (flexSelectedSet.has(`${f}-${j}`)) count++;
            }
            const isAllRowSelected = (count === maxJ);

            if (isShift) {
                // 按住 Shift 多选/反选该行
                if (isAllRowSelected) {
                    for (let j = 0; j < maxJ; j++) flexSelectedSet.delete(`${f}-${j}`);
                } else {
                    for (let j = 0; j < maxJ; j++) flexSelectedSet.add(`${f}-${j}`);
                }
            } else {
                // 纯点击（未按 Shift）：取消其他所有多选项，单选该行；若当前仅选中该行，则取消选中
                if (isAllRowSelected && flexSelectedSet.size === maxJ) {
                    flexSelectedSet.clear();
                } else {
                    flexSelectedSet.clear();
                    for (let j = 0; j < maxJ; j++) flexSelectedSet.add(`${f}-${j}`);
                }
            }
            updateFlexionUI();
        });
    });

    const flexResetRows = document.querySelectorAll(".dt-3d-flex-reset-row");
    flexResetRows.forEach(btn => {
        const f = parseInt(btn.dataset.row);
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            if (custom3dState.fingerFlexions[f]) {
                custom3dState.fingerFlexions[f] = [0, 0, 0];
            }
            updateFlexionUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 屈曲板块全选与全重置 (点击"全部"仅选择四指 12 个单元格，不含拇指)
    const flexHdrAll = document.getElementById("dt-3d-flex-hdr-all");
    if (flexHdrAll) {
        flexHdrAll.addEventListener("click", (e) => {
            if (e.target.closest("#dt-3d-flex-reset-all")) return;
            const isShift = !!e.shiftKey;
            let fourFingersCount = 0;
            for (let f = 1; f <= 4; f++) {
                for (let j = 0; j < 3; j++) {
                    if (flexSelectedSet.has(`${f}-${j}`)) fourFingersCount++;
                }
            }
            const isAllFourFingersSelected = (fourFingersCount === 12);

            if (isShift) {
                // 按住 Shift 多选/反选四指全部
                if (isAllFourFingersSelected) {
                    for (let f = 1; f <= 4; f++) {
                        for (let j = 0; j < 3; j++) {
                            flexSelectedSet.delete(`${f}-${j}`);
                        }
                    }
                } else {
                    for (let f = 1; f <= 4; f++) {
                        for (let j = 0; j < 3; j++) {
                            flexSelectedSet.add(`${f}-${j}`);
                        }
                    }
                }
            } else {
                // 纯点击（未按 Shift）：取消其他所有多选项（包括拇指），单选四指 12 个单元格；若当前仅选中四指 12 个单元格，则取消选中
                if (isAllFourFingersSelected && flexSelectedSet.size === 12) {
                    flexSelectedSet.clear();
                } else {
                    flexSelectedSet.clear();
                    for (let f = 1; f <= 4; f++) {
                        for (let j = 0; j < 3; j++) {
                            flexSelectedSet.add(`${f}-${j}`);
                        }
                    }
                }
            }
            updateFlexionUI();
        });
    }

    const flexResetAll = document.getElementById("dt-3d-flex-reset-all");
    if (flexResetAll) {
        flexResetAll.addEventListener("click", (e) => {
            e.stopPropagation();
            for (let f = 1; f <= 4; f++) {
                custom3dState.fingerFlexions[f] = [0, 0, 0];
            }
            updateFlexionUI();
            update3DHandProjection();
            drawCanvas();
        });
    }

    const flexResetGlobal = document.getElementById("dt-3d-flex-reset-global");
    if (flexResetGlobal) {
        flexResetGlobal.addEventListener("click", () => {
            custom3dState.fingerFlexions = [
                [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]
            ];
            updateFlexionUI();
            update3DHandProjection();
            drawCanvas();
        });
    }



    // ================= 拇指掌骨控制 =================
    const thumbSpreadInput = document.getElementById("dt-3d-thumb-spread");
    if (thumbSpreadInput) {
        setupDualModeNumericInput(thumbSpreadInput, {
            getValue: () => custom3dState.thumbSpread || 0,
            setValue: (v) => { custom3dState.thumbSpread = v; },
            formatDisplay: (v) => `${v}°`,
            min: -180, max: 180, sensitivity: 1.0, isInteger: true
        });
    }
    const thumbOppInput = document.getElementById("dt-3d-thumb-opp");
    if (thumbOppInput) {
        setupDualModeNumericInput(thumbOppInput, {
            getValue: () => custom3dState.thumbOpposition || 0,
            setValue: (v) => { custom3dState.thumbOpposition = v; },
            formatDisplay: (v) => `${v}°`,
            min: -180, max: 180, sensitivity: 1.0, isInteger: true
        });
    }
    const thumbTwistInput = document.getElementById("dt-3d-thumb-twist");
    if (thumbTwistInput) {
        setupDualModeNumericInput(thumbTwistInput, {
            getValue: () => custom3dState.thumbTwist || 0,
            setValue: (v) => { custom3dState.thumbTwist = v; },
            formatDisplay: (v) => `${v}°`,
            min: -180, max: 180, sensitivity: 1.0, isInteger: true
        });
    }

    bindSimpleReset("dt-3d-thumb-spread-reset", "dt-3d-thumb-spread", () => {
        custom3dState.thumbSpread = 0;
        if (thumbSpreadInput) thumbSpreadInput.value = "0°";
    });
    bindSimpleReset("dt-3d-thumb-opp-reset", "dt-3d-thumb-opp", () => {
        custom3dState.thumbOpposition = 0;
        if (thumbOppInput) thumbOppInput.value = "0°";
    });
    bindSimpleReset("dt-3d-thumb-twist-reset", "dt-3d-thumb-twist", () => {
        custom3dState.thumbTwist = 0;
        if (thumbTwistInput) thumbTwistInput.value = "0°";
    });

    const thumbMetaResetAllBtn = document.getElementById("dt-3d-thumb-meta-reset-all");
    if (thumbMetaResetAllBtn) {
        thumbMetaResetAllBtn.addEventListener("click", () => {
            custom3dState.thumbSpread = 0;
            custom3dState.thumbOpposition = 0;
            custom3dState.thumbTwist = 0;
            if (thumbSpreadInput) thumbSpreadInput.value = "0°";
            if (thumbOppInput) thumbOppInput.value = "0°";
            if (thumbTwistInput) thumbTwistInput.value = "0°";
            update3DHandProjection();
            drawCanvas();
        });
    }

    // ================= 掌弓控制 (Palm Arch) 核心控制 =================
    const palmArchInput = document.getElementById("dt-3d-palm-arch");
    if (palmArchInput) {
        setupDualModeNumericInput(palmArchInput, {
            getValue: () => custom3dState.palmArch || 0,
            setValue: (v) => {
                custom3dState.palmArch = v;
            },
            formatDisplay: (v) => `${v}°`,
            min: -5,
            max: 7,
            sensitivity: 0.25,
            precision: 1
        });
    }

    const palmArchResetBtn = document.getElementById("dt-3d-palm-arch-reset");
    if (palmArchResetBtn) {
        palmArchResetBtn.addEventListener("click", () => {
            custom3dState.palmArch = 0;
            if (palmArchInput) palmArchInput.value = "0°";
            update3DHandProjection();
            drawCanvas();
        });
    }

    // ================= 3D 缩放与指节矩阵联动核心控制 =================
    let matrixSelectedSet = new Set();
    let matrixStartValSnapshots = {};
    let matrixWasAlreadySelected = false;

    const updateMatrixUI = () => {
        // 更新所有 15 个单元格的高亮样式
        for (let f = 0; f < 5; f++) {
            for (let j = 0; j < 3; j++) {
                const cell = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                if (!cell) continue;
                const isSelected = matrixSelectedSet.has(`${f}-${j}`);
                const isFocused = (document.activeElement === cell);
                if (isSelected) {
                    cell.style.borderColor = isFocused ? "#66bb6a" : "#4CAF50";
                    cell.style.background = isFocused ? "#0b1c0e" : "#1b3a20";
                    cell.style.color = isFocused ? "#a5d6a7" : "#81C784";
                } else {
                    cell.style.borderColor = isFocused ? "#777" : "#444";
                    cell.style.background = isFocused ? "#0c0c0c" : "#222";
                    cell.style.color = "#fff";
                }
            }
        }

        // 更新列头高亮
        for (let j = 0; j < 3; j++) {
            const hdrCol = document.getElementById(`dt-3d-matrix-hdr-col-${j}`);
            if (!hdrCol) continue;
            let count = 0;
            for (let f = 0; f < 5; f++) {
                if (matrixSelectedSet.has(`${f}-${j}`)) count++;
            }
            if (count === 5) {
                hdrCol.style.borderColor = "#4CAF50";
                hdrCol.style.background = "#1b3a20";
                hdrCol.style.color = "#81C784";
            } else {
                hdrCol.style.borderColor = "#444";
                hdrCol.style.background = "#222";
                hdrCol.style.color = "#aaa";
            }
        }
    };

    // 列头按钮 (全选某指节，自动清理同手指的其他指节)
    document.querySelectorAll(".dt-3d-col-hdr").forEach(hdr => {
        hdr.addEventListener("click", () => {
            const j = parseInt(hdr.dataset.col);
            let allSelected = true;
            for (let f = 0; f < 5; f++) {
                if (!matrixSelectedSet.has(`${f}-${j}`)) {
                    allSelected = false;
                    break;
                }
            }
            if (allSelected) {
                for (let f = 0; f < 5; f++) matrixSelectedSet.delete(`${f}-${j}`);
            } else {
                for (let f = 0; f < 5; f++) {
                    // 限制同一手指内单选：清理同手指的其他指节
                    for (let k = 0; k < 3; k++) matrixSelectedSet.delete(`${f}-${k}`);
                    matrixSelectedSet.add(`${f}-${j}`);
                }
            }
            updateMatrixUI();
        });
    });

    // 辅助函数：根据规则设置指节比例，并自动联动保持三节之和为 1.00
    const setFingerProportion = (f, j, rawTargetVal) => {
        const currentProps = custom3dState.fingerProportions[f] || [...DEFAULT_FINGER_PROPORTIONS[f]];
        let p0 = currentProps[0];
        let p1 = currentProps[1];
        let p2 = currentProps[2];

        if (j === 0) {
            // 改变第 1 指节：2、3 指节按原有比例缩放，三节之和保持 1.00
            let newP0 = Math.max(0.05, Math.min(0.90, rawTargetVal));
            let rem = 1.0 - newP0;
            let oldRem = p1 + p2;
            let newP1 = oldRem > 0 ? (p1 / oldRem) * rem : rem / 2;
            let newP2 = rem - newP1;
            custom3dState.fingerProportions[f] = [
                parseFloat(newP0.toFixed(2)),
                parseFloat(newP1.toFixed(2)),
                parseFloat((1.0 - parseFloat(newP0.toFixed(2)) - parseFloat(newP1.toFixed(2))).toFixed(2))
            ];
        } else if (j === 1) {
            // 改变第 2 指节：不影响第 1 指节，仅同步改变第 3 指节，三节之和保持 1.00
            let maxP1 = Math.max(0.05, 1.0 - p0 - 0.05);
            let newP1 = Math.max(0.05, Math.min(maxP1, rawTargetVal));
            let newP2 = 1.0 - p0 - newP1;
            custom3dState.fingerProportions[f] = [
                parseFloat(p0.toFixed(2)),
                parseFloat(newP1.toFixed(2)),
                parseFloat(newP2.toFixed(2))
            ];
        } else if (j === 2) {
            // 改变第 3 指节：不影响第 1 指节，仅同步改变第 2 指节，三节之和保持 1.00
            let maxP2 = Math.max(0.05, 1.0 - p0 - 0.05);
            let newP2 = Math.max(0.05, Math.min(maxP2, rawTargetVal));
            let newP1 = 1.0 - p0 - newP2;
            custom3dState.fingerProportions[f] = [
                parseFloat(p0.toFixed(2)),
                parseFloat(newP1.toFixed(2)),
                parseFloat(newP2.toFixed(2))
            ];
        }
        for (let c = 0; c < 3; c++) {
            const inp = document.getElementById(`dt-3d-fscale-${f}-${c}`);
            if (inp) inp.value = custom3dState.fingerProportions[f][c].toFixed(2);
        }
        custom3dState.fingerScales[f] = [...custom3dState.fingerProportions[f]];
    };

    // ================= 手指缩放与总长度 矩阵表格多选与联动控制 =================
    let fslSelectedSet = new Set();
    let fslStartValSnapshots = {};

    const updateFslUI = () => {
        // 更新所有 10 个单元格的高亮与聚焦样式
        for (let f = 0; f < 5; f++) {
            ['scale', 'len'].forEach(type => {
                const cell = document.getElementById(type === 'scale' ? `dt-3d-fscaletot-${f}` : `dt-3d-ftotallen-${f}`);
                if (!cell) return;
                const isSelected = fslSelectedSet.has(`${f}-${type}`);
                const isFocused = (document.activeElement === cell);
                if (isSelected) {
                    cell.style.borderColor = isFocused ? "#66bb6a" : "#4CAF50";
                    cell.style.background = isFocused ? "#0b1c0e" : "#1b3a20";
                    cell.style.color = isFocused ? "#a5d6a7" : "#81C784";
                } else {
                    cell.style.borderColor = isFocused ? "#777" : "#444";
                    cell.style.background = isFocused ? "#0c0c0c" : "#222";
                    cell.style.color = "#fff";
                }
            });
        }

        // 更新列头高亮
        ['scale', 'len'].forEach(type => {
            const hdrCol = document.getElementById(`dt-3d-fsl-hdr-col-${type}`);
            if (!hdrCol) return;
            let count = 0;
            for (let f = 0; f < 5; f++) {
                if (fslSelectedSet.has(`${f}-${type}`)) count++;
            }
            if (count === 5) {
                hdrCol.style.borderColor = "#4CAF50";
                hdrCol.style.background = "#1b3a20";
                hdrCol.style.color = "#81C784";
            } else {
                hdrCol.style.borderColor = "#444";
                hdrCol.style.background = "#222";
                hdrCol.style.color = "#aaa";
            }
        });
    };

    // 全部重置按钮 (右上角)
    const fslResetAllBtn = document.getElementById("dt-3d-fsl-reset-all");
    if (fslResetAllBtn) {
        fslResetAllBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
            for (let f = 0; f < 5; f++) {
                const scaleEl = document.getElementById(`dt-3d-fscaletot-${f}`);
                if (scaleEl) scaleEl.value = "1.00";
                const totEl = document.getElementById(`dt-3d-ftotallen-${f}`);
                if (totEl) totEl.value = DEFAULT_FINGER_BASE_LENGTHS[f].toFixed(2);
            }
            update3DHandProjection();
            drawCanvas();
        });
    }

    // 列头选择与重置 (缩放列与长度列相互独立互斥)
    const fslColHdrs = document.querySelectorAll(".dt-3d-fsl-col-hdr");
    fslColHdrs.forEach(hdr => {
        const colType = hdr.dataset.col;
        const otherType = colType === 'scale' ? 'len' : 'scale';
        hdr.addEventListener("click", (e) => {
            if (e.target.closest(".dt-3d-fsl-reset-col")) return;
            // 相互独立互斥：清理另一列的选中
            for (let f = 0; f < 5; f++) fslSelectedSet.delete(`${f}-${otherType}`);

            let count = 0;
            for (let f = 0; f < 5; f++) {
                if (fslSelectedSet.has(`${f}-${colType}`)) count++;
            }
            if (count === 5) {
                for (let f = 0; f < 5; f++) fslSelectedSet.delete(`${f}-${colType}`);
            } else {
                for (let f = 0; f < 5; f++) fslSelectedSet.add(`${f}-${colType}`);
            }
            updateFslUI();
        });
    });

    const fslScaleResetBtn = document.getElementById("dt-3d-fscaletot-reset");
    if (fslScaleResetBtn) {
        fslScaleResetBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            for (let f = 0; f < 5; f++) {
                const scaleEl = document.getElementById(`dt-3d-fscaletot-${f}`);
                if (scaleEl) scaleEl.value = "1.00";
            }
            update3DHandProjection();
            drawCanvas();
        });
    }

    const fslLenResetBtn = document.getElementById("dt-3d-ftotallen-reset");
    if (fslLenResetBtn) {
        fslLenResetBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
            for (let f = 0; f < 5; f++) {
                const totEl = document.getElementById(`dt-3d-ftotallen-${f}`);
                if (totEl) totEl.value = DEFAULT_FINGER_BASE_LENGTHS[f].toFixed(2);
            }
            update3DHandProjection();
            drawCanvas();
        });
    }

    // 绑定 10 个单元格的单选/多选/左右拖拽联动控制 + 双击直接输入
    document.querySelectorAll(".dt-3d-fsl-cell").forEach(cell => {
        const f = parseInt(cell.dataset.f);
        const type = cell.dataset.type; // 'scale' or 'len'
        const otherType = type === 'scale' ? 'len' : 'scale';
        const key = `${f}-${type}`;

        cell.readOnly = true;
        cell.style.cursor = "ew-resize";
        cell.style.userSelect = "none";
        cell.style.webkitUserSelect = "none";

        let isDragging = false;
        let startX = 0;
        let hasMoved = false;
        let wasAlreadySelected = false;
        let lastClickTime = 0;

        cell.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;

            // 点击新单元格时，若存在其他已聚焦输入框，立即触发其失焦退出输入模式
            if (document.activeElement && document.activeElement !== cell && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }

            if (document.activeElement === cell) return;

            e.preventDefault();
            isDragging = true;
            hasMoved = false;
            startX = e.clientX;
            const isShift = !!e.shiftKey;

            // 相互独立互斥：清理另一类型列的所有选中项，绝不同时选中缩放与长度
            for (let of = 0; of < 5; of++) {
                fslSelectedSet.delete(`${of}-${otherType}`);
            }

            wasAlreadySelected = fslSelectedSet.has(key);

            if (isShift) {
                if (!wasAlreadySelected) {
                    fslSelectedSet.add(key);
                }
            } else {
                if (!wasAlreadySelected) {
                    fslSelectedSet.clear();
                    fslSelectedSet.add(key);
                }
            }
            updateFslUI();

            // 记录选中的各单元格初始值
            fslStartValSnapshots = {};
            fslSelectedSet.forEach(selKey => {
                const [sfStr, stype] = selKey.split('-');
                const sf = parseInt(sfStr);
                if (stype === 'scale') {
                    fslStartValSnapshots[selKey] = (custom3dState.fingerTotalScales && custom3dState.fingerTotalScales[sf] !== undefined)
                        ? custom3dState.fingerTotalScales[sf]
                        : 1.0;
                } else {
                    fslStartValSnapshots[selKey] = (custom3dState.fingerAbsLengths && custom3dState.fingerAbsLengths[sf] !== undefined)
                        ? custom3dState.fingerAbsLengths[sf]
                        : DEFAULT_FINGER_BASE_LENGTHS[sf];
                }
            });

            const onPointerMove = (moveEvt) => {
                if (!isDragging) return;
                const dx = moveEvt.clientX - startX;
                if (Math.abs(dx) >= 1) {
                    hasMoved = true;
                    if (window.getSelection) {
                        const sel = window.getSelection();
                        if (sel && sel.removeAllRanges) sel.removeAllRanges();
                    }

                    if (!custom3dState.fingerTotalScales) custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
                    if (!custom3dState.fingerAbsLengths) custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];

                    fslSelectedSet.forEach(selKey => {
                        const [sfStr, stype] = selKey.split('-');
                        const sf = parseInt(sfStr);
                        const baseVal = fslStartValSnapshots[selKey] !== undefined ? fslStartValSnapshots[selKey] : (stype === 'scale' ? 1.0 : DEFAULT_FINGER_BASE_LENGTHS[sf]);
                        if (stype === 'scale') {
                            const delta = dx / 400;
                            const newVal = Math.max(0.01, baseVal + delta);
                            custom3dState.fingerTotalScales[sf] = parseFloat(newVal.toFixed(2));
                            const el = document.getElementById(`dt-3d-fscaletot-${sf}`);
                            if (el) el.value = custom3dState.fingerTotalScales[sf].toFixed(2);
                        } else {
                            const delta = dx * 0.2;
                            const newVal = Math.max(1.0, baseVal + delta);
                            custom3dState.fingerAbsLengths[sf] = parseFloat(newVal.toFixed(2));
                            const el = document.getElementById(`dt-3d-ftotallen-${sf}`);
                            if (el) el.value = custom3dState.fingerAbsLengths[sf].toFixed(2);
                        }
                    });

                    update3DHandProjection();
                    drawCanvas();
                }
            };

            const onPointerUp = () => {
                if (isDragging) {
                    isDragging = false;
                    window.removeEventListener("pointermove", onPointerMove);
                    window.removeEventListener("pointerup", onPointerUp);

                    if (!hasMoved) {
                        const now = performance.now();
                        const isFastDbl = (now - lastClickTime < 300);
                        lastClickTime = now;

                        if (isFastDbl) {
                            lastClickTime = 0;
                            // 相互独立互斥：清理另一类型列的所有选中项
                            for (let of = 0; of < 5; of++) {
                                fslSelectedSet.delete(`${of}-${otherType}`);
                            }
                            if (!isShift) {
                                fslSelectedSet.clear();
                            }
                            fslSelectedSet.add(key);
                            cell.readOnly = false;
                            cell.style.cursor = "text";
                            cell.style.userSelect = "text";
                            cell.style.webkitUserSelect = "text";
                            cell.focus();
                            cell.select();
                            updateFslUI();
                        } else {
                            if (isShift) {
                                if (wasAlreadySelected) {
                                    fslSelectedSet.delete(key);
                                    updateFslUI();
                                }
                            } else {
                                if (wasAlreadySelected && fslSelectedSet.size > 1) {
                                    fslSelectedSet.clear();
                                    fslSelectedSet.add(key);
                                    updateFslUI();
                                }
                            }
                        }
                    } else {
                        lastClickTime = 0;
                    }
                }
            };

            window.addEventListener("pointermove", onPointerMove);
            window.addEventListener("pointerup", onPointerUp);
        });

        // 阻止原生 500ms 慢速 dblclick 事件干扰，改用 pointerup 内部 300ms 精确双击检测
        cell.addEventListener("dblclick", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });

        cell.addEventListener("focus", () => {
            updateFslUI();
        });

        cell.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                cell.blur();
            }
        });

        cell.addEventListener("blur", () => {
            cell.readOnly = true;
            cell.style.cursor = "ew-resize";
            cell.style.userSelect = "none";
            cell.style.webkitUserSelect = "none";

            // 取消文本选区高亮（防止浏览器失焦后仍保留蓝色文本选中背景）
            if (typeof cell.setSelectionRange === "function") {
                try {
                    cell.setSelectionRange(0, 0);
                } catch (e) { }
            }
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }

            const rawStr = cell.value;
            let val = parseFloat(rawStr.replace(/[^0-9.-]/g, ''));
            if (isNaN(val)) {
                if (type === 'scale') {
                    val = (custom3dState.fingerTotalScales && custom3dState.fingerTotalScales[f] !== undefined) ? custom3dState.fingerTotalScales[f] : 1.0;
                } else {
                    val = (custom3dState.fingerAbsLengths && custom3dState.fingerAbsLengths[f] !== undefined) ? custom3dState.fingerAbsLengths[f] : DEFAULT_FINGER_BASE_LENGTHS[f];
                }
            }

            if (!custom3dState.fingerTotalScales) custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            if (!custom3dState.fingerAbsLengths) custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];

            if (fslSelectedSet.size === 0) {
                fslSelectedSet.add(key);
            }

            // 对选区中所有同类型的单元格应用该数值
            fslSelectedSet.forEach(selKey => {
                const [sfStr, stype] = selKey.split('-');
                const sf = parseInt(sfStr);
                if (stype === type) {
                    if (stype === 'scale') {
                        const clamped = Math.max(0.01, val);
                        custom3dState.fingerTotalScales[sf] = parseFloat(clamped.toFixed(2));
                        const el = document.getElementById(`dt-3d-fscaletot-${sf}`);
                        if (el) el.value = custom3dState.fingerTotalScales[sf].toFixed(2);
                    } else {
                        const clamped = Math.max(1.0, val);
                        custom3dState.fingerAbsLengths[sf] = parseFloat(clamped.toFixed(2));
                        const el = document.getElementById(`dt-3d-ftotallen-${sf}`);
                        if (el) el.value = custom3dState.fingerAbsLengths[sf].toFixed(2);
                    }
                }
            });

            updateFslUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 矩阵重置事件：全部重置、列重置、行重置
    const btnResetAllMatrix = document.getElementById("dt-3d-matrix-reset-all");
    if (btnResetAllMatrix) {
        btnResetAllMatrix.addEventListener("click", (e) => {
            e.stopPropagation();
            custom3dState.fingerProportions = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerScales = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            for (let f = 0; f < 5; f++) {
                for (let j = 0; j < 3; j++) {
                    const cellInput = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                    if (cellInput) cellInput.value = DEFAULT_FINGER_PROPORTIONS[f][j].toFixed(2);
                }
            }
            update3DHandProjection();
            drawCanvas();
        });
    }

    document.querySelectorAll(".dt-3d-matrix-reset-col").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const j = parseInt(btn.dataset.col);
            for (let f = 0; f < 5; f++) {
                setFingerProportion(f, j, DEFAULT_FINGER_PROPORTIONS[f][j]);
            }
            update3DHandProjection();
            drawCanvas();
        });
    });

    document.querySelectorAll(".dt-3d-matrix-reset-row").forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const f = parseInt(btn.dataset.row);
            custom3dState.fingerProportions[f] = [...DEFAULT_FINGER_PROPORTIONS[f]];
            custom3dState.fingerScales[f] = [...DEFAULT_FINGER_PROPORTIONS[f]];
            for (let j = 0; j < 3; j++) {
                const cellInput = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                if (cellInput) cellInput.value = DEFAULT_FINGER_PROPORTIONS[f][j].toFixed(2);
            }
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 绑定 15 个指节比例单元格的单选/多选/左右拖拽联动控制 + 双击进入输入模式批量应用
    document.querySelectorAll(".dt-3d-cell").forEach(cell => {
        const f = parseInt(cell.dataset.f);
        const j = parseInt(cell.dataset.j);
        const key = `${f}-${j}`;

        cell.readOnly = true;
        cell.style.cursor = "ew-resize";
        cell.style.userSelect = "none";
        cell.style.webkitUserSelect = "none";

        let isDragging = false;
        let startX = 0;
        let hasMoved = false;
        let wasAlreadySelected = false;
        let lastClickTime = 0;

        cell.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;

            // 点击新单元格时，若存在其他已聚焦输入框，立即触发其失焦退出输入模式
            if (document.activeElement && document.activeElement !== cell && typeof document.activeElement.blur === "function") {
                document.activeElement.blur();
            }

            // 如果已处于输入聚焦状态，由原生输入框处理文本选区与光标，不触发拖动或选中切换
            if (document.activeElement === cell) return;

            e.preventDefault();
            isDragging = true;
            hasMoved = false;
            startX = e.clientX;
            const isShift = !!e.shiftKey;

            wasAlreadySelected = matrixSelectedSet.has(key);

            if (isShift) {
                // 限制同一手指内单选：清除该手指上的其他指节选中状态
                for (let k = 0; k < 3; k++) {
                    if (k !== j) {
                        matrixSelectedSet.delete(`${f}-${k}`);
                    }
                }
                if (!wasAlreadySelected) {
                    matrixSelectedSet.add(key);
                }
            } else {
                if (!wasAlreadySelected) {
                    matrixSelectedSet.clear();
                    matrixSelectedSet.add(key);
                }
            }
            updateMatrixUI();

            // 记录当前所有被选中单元格的初始数值快照
            matrixStartValSnapshots = {};
            matrixSelectedSet.forEach(selKey => {
                const [sf, sj] = selKey.split('-').map(Number);
                matrixStartValSnapshots[selKey] = (custom3dState.fingerProportions[sf] && custom3dState.fingerProportions[sf][sj] !== undefined)
                    ? custom3dState.fingerProportions[sf][sj]
                    : DEFAULT_FINGER_PROPORTIONS[sf][sj];
            });

            const onPointerMove = (moveEvt) => {
                if (!isDragging) return;
                const dx = moveEvt.clientX - startX;
                if (Math.abs(dx) >= 1) {
                    hasMoved = true;
                    if (window.getSelection) {
                        const sel = window.getSelection();
                        if (sel && sel.removeAllRanges) sel.removeAllRanges();
                    }
                    const delta = dx / 400; // 4 像素对应 0.01
                    matrixSelectedSet.forEach(selKey => {
                        const [sf, sj] = selKey.split('-').map(Number);
                        const baseV = matrixStartValSnapshots[selKey] !== undefined ? matrixStartValSnapshots[selKey] : DEFAULT_FINGER_PROPORTIONS[sf][sj];
                        setFingerProportion(sf, sj, baseV + delta);
                    });
                    update3DHandProjection();
                    drawCanvas();
                }
            };

            const onPointerUp = () => {
                if (isDragging) {
                    isDragging = false;
                    window.removeEventListener("pointermove", onPointerMove);
                    window.removeEventListener("pointerup", onPointerUp);

                    if (!hasMoved) {
                        const now = performance.now();
                        const isFastDbl = (now - lastClickTime < 300);
                        lastClickTime = now;

                        if (isFastDbl) {
                            lastClickTime = 0;
                            // 限制同一手指内单选：清除该手指上的其他指节选中状态
                            for (let k = 0; k < 3; k++) {
                                if (k !== j) {
                                    matrixSelectedSet.delete(`${f}-${k}`);
                                }
                            }
                            if (!isShift) {
                                matrixSelectedSet.clear();
                            }
                            matrixSelectedSet.add(key);

                            cell.readOnly = false;
                            cell.style.cursor = "text";
                            cell.style.userSelect = "text";
                            cell.style.webkitUserSelect = "text";
                            cell.focus();
                            cell.select();
                            updateMatrixUI();
                        } else {
                            if (isShift) {
                                if (wasAlreadySelected) {
                                    matrixSelectedSet.delete(key);
                                    updateMatrixUI();
                                }
                            } else {
                                if (wasAlreadySelected && matrixSelectedSet.size > 1) {
                                    matrixSelectedSet.clear();
                                    matrixSelectedSet.add(key);
                                    updateMatrixUI();
                                }
                            }
                        }
                    } else {
                        lastClickTime = 0;
                    }
                }
            };

            window.addEventListener("pointermove", onPointerMove);
            window.addEventListener("pointerup", onPointerUp);
        });

        // 阻止原生 500ms 慢速 dblclick 事件干扰，改用 pointerup 内部 300ms 精确双击检测
        cell.addEventListener("dblclick", (e) => {
            e.preventDefault();
            e.stopPropagation();
        });

        cell.addEventListener("focus", () => {
            updateMatrixUI();
        });

        cell.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                cell.blur();
            }
        });

        // 焦点消失或回车提交时，将数值应用到所有选中的指节比例单元格
        cell.addEventListener("blur", () => {
            cell.readOnly = true;
            cell.style.cursor = "ew-resize";
            cell.style.userSelect = "none";
            cell.style.webkitUserSelect = "none";

            // 取消文本选区高亮（防止浏览器失焦后仍保留蓝色文本选中背景）
            if (typeof cell.setSelectionRange === "function") {
                try {
                    cell.setSelectionRange(0, 0);
                } catch (e) { }
            }
            if (window.getSelection) {
                const sel = window.getSelection();
                if (sel && sel.removeAllRanges) sel.removeAllRanges();
            }

            const rawStr = cell.value;
            let val = parseFloat(rawStr.replace(/[^0-9.-]/g, ''));
            if (isNaN(val)) {
                val = (custom3dState.fingerProportions[f] && custom3dState.fingerProportions[f][j] !== undefined)
                    ? custom3dState.fingerProportions[f][j]
                    : DEFAULT_FINGER_PROPORTIONS[f][j];
            }
            val = Math.max(0.05, Math.min(0.90, val));
            val = parseFloat(val.toFixed(2));

            if (matrixSelectedSet.size === 0) {
                matrixSelectedSet.add(key);
            }

            matrixSelectedSet.forEach(selKey => {
                const [sf, sj] = selKey.split('-').map(Number);
                setFingerProportion(sf, sj, val);
            });

            updateMatrixUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // 手掌 3D 全局缩放与长/宽/厚尺寸 双模交互绑定
    setupDualModeNumericInput(document.getElementById("dt-3d-scaleg-num"), {
        getValue: () => custom3dState.scaleGlobal || 1.0,
        setValue: (v) => { custom3dState.scaleGlobal = v; },
        formatDisplay: (v) => v.toFixed(2),
        min: 0.01,
        sensitivity: 0.0025,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-scalel-num"), {
        getValue: () => custom3dState.scaleLength || 1.0,
        setValue: (v) => { custom3dState.scaleLength = v; },
        formatDisplay: (v) => v.toFixed(2),
        min: 0.01,
        sensitivity: 0.0025,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-scalew-num"), {
        getValue: () => custom3dState.scaleWidth || 1.0,
        setValue: (v) => { custom3dState.scaleWidth = v; },
        formatDisplay: (v) => v.toFixed(2),
        min: 0.01,
        sensitivity: 0.0025,
        precision: 2
    });
    setupDualModeNumericInput(document.getElementById("dt-3d-scalet-num"), {
        getValue: () => custom3dState.scaleThickness || 1.0,
        setValue: (v) => { custom3dState.scaleThickness = v; },
        formatDisplay: (v) => v.toFixed(2),
        min: 0.01,
        sensitivity: 0.0025,
        precision: 2
    });

    // 重置按钮 (把整体缩放与手掌长/宽/厚造型重置为 1.0，各指节总长度及比例重置)
    const btnScaleReset = document.getElementById("dt-3d-scale-reset");
    if (btnScaleReset) {
        btnScaleReset.addEventListener("click", () => {
            custom3dState.scaleGlobal = 1.0;
            custom3dState.scaleLength = 1.0;
            custom3dState.scaleWidth = 1.0;
            custom3dState.scaleThickness = 1.0;
            custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
            custom3dState.fingerProportions = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerScales = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            const scalegEl = document.getElementById("dt-3d-scaleg-num");
            const scalelEl = document.getElementById("dt-3d-scalel-num");
            const scalewEl = document.getElementById("dt-3d-scalew-num");
            const scaletEl = document.getElementById("dt-3d-scalet-num");
            if (scalegEl) scalegEl.value = "1.00";
            if (scalelEl) scalelEl.value = "1.00";
            if (scalewEl) scalewEl.value = "1.00";
            if (scaletEl) scaletEl.value = "1.00";
            for (let f = 0; f < 5; f++) {
                const scaleEl = document.getElementById(`dt-3d-fscaletot-${f}`);
                if (scaleEl) scaleEl.value = "1.00";
                const totEl = document.getElementById(`dt-3d-ftotallen-${f}`);
                if (totEl) totEl.value = DEFAULT_FINGER_BASE_LENGTHS[f].toFixed(2);
                for (let j = 0; j < 3; j++) {
                    const el = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                    if (el) el.value = DEFAULT_FINGER_PROPORTIONS[f][j].toFixed(2);
                }
            }
            matrixSelectedSet.clear();
            updateMatrixUI();
            if (typeof fslSelectedSet !== 'undefined') fslSelectedSet.clear();
            if (typeof updateFslUI === 'function') updateFslUI();
            update3DHandProjection();
            drawCanvas();
        });
    }

    // 单独数值框内嵌复位按钮绑定 (总控区、手掌姿态、手掌缩放)
    function bindSimpleReset(btnId, inputId, onReset) {
        const btn = document.getElementById(btnId);
        if (btn) {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                onReset();
                update3DHandProjection();
                drawCanvas();
            });
        }
    };

    bindSimpleReset("dt-3d-camx-reset", "dt-3d-camx-num", () => {
        const cw = workingPose.canvas_width || (state && state.zoom ? state.zoom.w : 512) || 512;
        custom3dState.camCenterX = cw / 2;
        const el = document.getElementById("dt-3d-camx-num");
        if (el) el.value = parseFloat(custom3dState.camCenterX.toFixed(2)).toString();
    });
    bindSimpleReset("dt-3d-camy-reset", "dt-3d-camy-num", () => {
        const ch = workingPose.canvas_height || (state && state.zoom ? state.zoom.h : 512) || 512;
        custom3dState.camCenterY = ch / 2;
        const el = document.getElementById("dt-3d-camy-num");
        if (el) el.value = parseFloat(custom3dState.camCenterY.toFixed(2)).toString();
    });
    bindSimpleReset("dt-3d-dist-reset", "dt-3d-dist-num", () => {
        custom3dState.distance = 2000;
        const el = document.getElementById("dt-3d-dist-num");
        if (el) el.value = "2000";
    });
    bindSimpleReset("dt-3d-scaleg-reset", "dt-3d-scaleg-num", () => {
        custom3dState.scaleGlobal = 1.0;
        const el = document.getElementById("dt-3d-scaleg-num");
        if (el) el.value = "1.00";
    });
    bindSimpleReset("dt-3d-posx-reset", "dt-3d-posx-num", () => {
        const defaultX = (custom3dState.initialRoot2d && custom3dState.initialRoot2d.x !== undefined)
            ? custom3dState.initialRoot2d.x
            : ((workingPose.canvas_width || (state && state.zoom ? state.zoom.w : 512) || 512) / 2);
        if (!custom3dState.root2d) custom3dState.root2d = { x: defaultX, y: 256 };
        custom3dState.root2d.x = defaultX;
        const el = document.getElementById("dt-3d-posx-num");
        if (el) el.value = parseFloat(defaultX.toFixed(2)).toString();
    });
    bindSimpleReset("dt-3d-posy-reset", "dt-3d-posy-num", () => {
        const defaultY = (custom3dState.initialRoot2d && custom3dState.initialRoot2d.y !== undefined)
            ? custom3dState.initialRoot2d.y
            : ((workingPose.canvas_height || (state && state.zoom ? state.zoom.h : 512) || 512) / 2);
        if (!custom3dState.root2d) custom3dState.root2d = { x: 256, y: defaultY };
        custom3dState.root2d.y = defaultY;
        const el = document.getElementById("dt-3d-posy-num");
        if (el) el.value = parseFloat(defaultY.toFixed(2)).toString();
    });

    bindSimpleReset("dt-3d-yaw-reset", "dt-3d-yaw-num", () => {
        custom3dState.yaw = 0;
        const el = document.getElementById("dt-3d-yaw-num");
        if (el) el.value = "0°";
    });
    bindSimpleReset("dt-3d-pitch-reset", "dt-3d-pitch-num", () => {
        custom3dState.pitch = -90;
        const el = document.getElementById("dt-3d-pitch-num");
        if (el) el.value = "-90°";
    });
    bindSimpleReset("dt-3d-roll-reset", "dt-3d-roll-num", () => {
        custom3dState.roll = 0;
        const el = document.getElementById("dt-3d-roll-num");
        if (el) el.value = "0°";
    });

    const palmOrientResetAllBtn = document.getElementById("dt-3d-palm-orient-reset-all");
    if (palmOrientResetAllBtn) {
        palmOrientResetAllBtn.addEventListener("click", () => {
            custom3dState.yaw = 0;
            custom3dState.pitch = -90;
            custom3dState.roll = 0;
            const yawNum = document.getElementById("dt-3d-yaw-num");
            const pitchNum = document.getElementById("dt-3d-pitch-num");
            const rollNum = document.getElementById("dt-3d-roll-num");
            if (yawNum) yawNum.value = "0°";
            if (pitchNum) pitchNum.value = "-90°";
            if (rollNum) rollNum.value = "0°";
            update3DHandProjection();
            drawCanvas();
        });
    }

    bindSimpleReset("dt-3d-scalel-reset", "dt-3d-scalel-num", () => {
        custom3dState.scaleLength = 1.0;
        const el = document.getElementById("dt-3d-scalel-num");
        if (el) el.value = "1.00";
    });
    bindSimpleReset("dt-3d-scalew-reset", "dt-3d-scalew-num", () => {
        custom3dState.scaleWidth = 1.0;
        const el = document.getElementById("dt-3d-scalew-num");
        if (el) el.value = "1.00";
    });
    bindSimpleReset("dt-3d-scalet-reset", "dt-3d-scalet-num", () => {
        custom3dState.scaleThickness = 1.0;
        const el = document.getElementById("dt-3d-scalet-num");
        if (el) el.value = "1.00";
    });

    const palmScaleResetAllBtn = document.getElementById("dt-3d-palm-scale-reset-all");
    if (palmScaleResetAllBtn) {
        palmScaleResetAllBtn.addEventListener("click", () => {
            custom3dState.scaleLength = 1.0;
            custom3dState.scaleWidth = 1.0;
            custom3dState.scaleThickness = 1.0;
            const scalelEl = document.getElementById("dt-3d-scalel-num");
            const scalewEl = document.getElementById("dt-3d-scalew-num");
            const scaletEl = document.getElementById("dt-3d-scalet-num");
            if (scalelEl) scalelEl.value = "1.00";
            if (scalewEl) scalewEl.value = "1.00";
            if (scaletEl) scaletEl.value = "1.00";
            update3DHandProjection();
            drawCanvas();
        });
    }

    // 单元格内嵌复位按钮绑定 (.dt-3d-cell-reset-btn)
    const cellResetBtns = document.querySelectorAll(".dt-3d-cell-reset-btn");
    cellResetBtns.forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const type = btn.dataset.type;
            const f = parseInt(btn.dataset.f);
            const j = btn.dataset.j !== undefined ? parseInt(btn.dataset.j) : undefined;
            const axis = btn.dataset.axis !== undefined ? parseInt(btn.dataset.axis) : undefined;

            if (type === "abd") {
                if (custom3dState.fingerAbduction) {
                    custom3dState.fingerAbduction[f] = 0;
                }
                const inputEl = document.getElementById(`dt-3d-fabd-${f}`);
                if (inputEl) inputEl.value = "0°";
            } else if (type === "flex") {
                if (!custom3dState.fingerFlexions) custom3dState.fingerFlexions = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
                if (!custom3dState.fingerFlexions[f]) custom3dState.fingerFlexions[f] = [0, 0, 0];
                custom3dState.fingerFlexions[f][j] = 0;
                const inputEl = document.getElementById(`dt-3d-fflex-${f}-${j}`);
                if (inputEl) inputEl.value = "0°";
                if (typeof updateFlexionUI === "function") updateFlexionUI();
            } else if (type === "prop") {
                const defProp = DEFAULT_FINGER_PROPORTIONS[f][j];
                setFingerProportion(f, j, defProp);
                if (typeof updateMatrixUI === "function") updateMatrixUI();
            } else if (type === "baseorient") {
                if (!custom3dState.fingerBaseOrient) {
                    custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
                }
                if (!custom3dState.fingerBaseOrient[f]) {
                    custom3dState.fingerBaseOrient[f] = [...DEFAULT_FINGER_BASE_ORIENT[f]];
                }
                const defVal = DEFAULT_FINGER_BASE_ORIENT[f][axis];
                custom3dState.fingerBaseOrient[f][axis] = defVal;
                const inputEl = document.getElementById(`dt-3d-fbase-${f}-${axis}`);
                if (inputEl) inputEl.value = `${defVal}°`;
            } else if (type === "basepos") {
                if (!custom3dState.fingerBasePos) {
                    custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
                }
                if (!custom3dState.fingerBasePos[f]) {
                    custom3dState.fingerBasePos[f] = [...DEFAULT_FINGER_BASE_POS[f]];
                }
                const defVal = DEFAULT_FINGER_BASE_POS[f][axis];
                custom3dState.fingerBasePos[f][axis] = defVal;
                const inputEl = document.getElementById(`dt-3d-fbasepos-${f}-${axis}`);
                if (inputEl) inputEl.value = `${defVal}`;
            }

            update3DHandProjection();
            drawCanvas();
        });
    });

    // 手指总缩放与总长度单元格内嵌复位按钮 (.dt-3d-fsl-cell-reset-btn)
    const fslCellResetBtns = document.querySelectorAll(".dt-3d-fsl-cell-reset-btn");
    fslCellResetBtns.forEach(btn => {
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            const f = parseInt(btn.dataset.f);
            const type = btn.dataset.type;
            if (type === "scale") {
                if (typeof setFingerTotalScale === "function") {
                    setFingerTotalScale(f, 1.0);
                } else {
                    if (!custom3dState.fingerTotalScales) custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
                    custom3dState.fingerTotalScales[f] = 1.0;
                    const inputEl = document.getElementById(`dt-3d-fscaletot-${f}`);
                    if (inputEl) inputEl.value = "1.00";
                }
            } else if (type === "len") {
                const defLen = DEFAULT_FINGER_BASE_LENGTHS[f];
                if (typeof setFingerTotalLen === "function") {
                    setFingerTotalLen(f, defLen);
                } else {
                    if (!custom3dState.fingerAbsLengths) custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
                    custom3dState.fingerAbsLengths[f] = defLen;
                    const inputEl = document.getElementById(`dt-3d-ftotallen-${f}`);
                    if (inputEl) inputEl.value = defLen.toFixed(2);
                }
            }
            if (typeof updateFslUI === "function") updateFslUI();
            update3DHandProjection();
            drawCanvas();
        });
    });

    // --- 模板 (Presets) 读写与删除管理器 ---
    let posePresetsCache = [];
    let shapePresetsCache = [];
    let currentPosePresetName = "";
    let currentShapePresetName = "";

    const fetchPresetList = async (category) => {
        try {
            const res = await fetch(`/data_tool/preset/list?category=${category}`);
            if (res.ok) {
                return await res.json();
            }
        } catch (e) {
            console.warn(`[Data_Tool] 获取 ${category} 模板失败:`, e);
        }
        return [];
    };

    const loadAndRenderPresetOptions = async (category) => {
        const isPose = category === "hand_poses";
        const labelEl = document.getElementById(isPose ? "dt-3d-pose-preset-label" : "dt-3d-shape-preset-label");
        const listEl = document.getElementById(isPose ? "dt-3d-pose-preset-list" : "dt-3d-shape-preset-list");
        if (!listEl) return;

        const presets = await fetchPresetList(category);
        if (isPose) posePresetsCache = presets;
        else shapePresetsCache = presets;

        const currentSelectedName = isPose ? currentPosePresetName : currentShapePresetName;
        const defaultLabel = isPose ? T("默认动作") : T("默认形状");

        if (currentSelectedName && !presets.some(p => p.name === currentSelectedName)) {
            if (isPose) currentPosePresetName = "";
            else currentShapePresetName = "";
        }

        const activeName = isPose ? currentPosePresetName : currentShapePresetName;
        if (labelEl) {
            labelEl.textContent = activeName || defaultLabel;
        }

        let itemsHtml = `
            <div class="dt-preset-item ${!activeName ? 'dt-preset-active' : ''}" data-category="${category}" data-val="">
                <span style="flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${defaultLabel}</span>
            </div>
        `;

        presets.forEach(p => {
            const isSelected = p.name === activeName;
            itemsHtml += `
                <div class="dt-preset-item ${isSelected ? 'dt-preset-active' : ''}" data-category="${category}" data-val="${p.name}" style="gap: 6px;">
                    <span class="dt-preset-item-name" style="flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${p.name}</span>
                    <button class="dt-preset-del-btn" data-category="${category}" data-name="${p.name}" title="${T("删除此模板")}" style="background: transparent; border: none; color: #ef4444; cursor: pointer; padding: 2px 4px; border-radius: 3px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: background 0.2s;" onmouseover="this.style.background='#450a0a'" onmouseout="this.style.background='transparent'">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                    </button>
                </div>
            `;
        });

        listEl.innerHTML = itemsHtml;

        const itemEls = listEl.querySelectorAll(".dt-preset-item");
        itemEls.forEach(item => {
            item.addEventListener("click", async (e) => {
                const val = item.getAttribute("data-val");
                if (isPose) {
                    currentPosePresetName = val;
                    if (labelEl) labelEl.textContent = val || defaultLabel;
                    listEl.style.display = "none";
                    if (!val) {
                        applyPosePreset(null);
                    } else {
                        const found = posePresetsCache.find(p => p.name === val);
                        if (found && found.data) applyPosePreset(found.data);
                    }
                    await loadAndRenderPresetOptions("hand_poses");
                } else {
                    currentShapePresetName = val;
                    if (labelEl) labelEl.textContent = val || defaultLabel;
                    listEl.style.display = "none";
                    if (!val) {
                        applyShapePreset(null);
                    } else {
                        const found = shapePresetsCache.find(p => p.name === val);
                        if (found && found.data) applyShapePreset(found.data);
                    }
                    await loadAndRenderPresetOptions("hand_shapes");
                }
            });
        });

        const delBtns = listEl.querySelectorAll(".dt-preset-del-btn");
        delBtns.forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const nameToDelete = btn.getAttribute("data-name");
                if (!nameToDelete) return;
                const confirmMsg = isPose
                    ? `${T("确定要删除动作模板「")}${nameToDelete}${T("」吗？")}`
                    : `${T("确定要删除形状模板「")}${nameToDelete}${T("」吗？")}`;
                if (confirm(confirmMsg)) {
                    const res = await deletePresetFromBackend(category, nameToDelete);
                    if (res && res.success) {
                        if (isPose && currentPosePresetName === nameToDelete) {
                            currentPosePresetName = "";
                            applyPosePreset(null);
                        } else if (!isPose && currentShapePresetName === nameToDelete) {
                            currentShapePresetName = "";
                            applyShapePreset(null);
                        }
                        await loadAndRenderPresetOptions(category);
                    }
                }
            });
        });
    };

    const savePresetToBackend = async (category, name, data) => {
        try {
            const res = await fetch('/data_tool/preset/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ category, name, data })
            });
            if (res.ok) {
                return await res.json();
            }
        } catch (e) {
            console.error(`[Data_Tool] 保存 ${category} 模板失败:`, e);
        }
        return null;
    };

    const deletePresetFromBackend = async (category, name) => {
        try {
            const res = await fetch('/data_tool/preset/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ category, name })
            });
            if (res.ok) {
                return await res.json();
            }
        } catch (e) {
            console.error(`[Data_Tool] 删除 ${category} 模板失败:`, e);
        }
        return null;
    };

    const applyPosePreset = (presetData) => {
        if (!presetData) {
            custom3dState.yaw = 0;
            custom3dState.pitch = -90;
            custom3dState.roll = 0;
            custom3dState.fingerAbduction = [0, 0, 0, 0, 0];
            custom3dState.thumbSpread = 0;
            custom3dState.thumbOpposition = 0;
            custom3dState.thumbTwist = 0;
            custom3dState.palmArch = 0;
            custom3dState.fingerFlexions = [
                [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]
            ];
        } else {
            if (presetData.yaw !== undefined) custom3dState.yaw = presetData.yaw;
            if (presetData.pitch !== undefined) custom3dState.pitch = presetData.pitch;
            if (presetData.roll !== undefined) custom3dState.roll = presetData.roll;
            if (presetData.fingerAbduction) custom3dState.fingerAbduction = [...presetData.fingerAbduction];
            if (presetData.fingerFlexions) custom3dState.fingerFlexions = JSON.parse(JSON.stringify(presetData.fingerFlexions));
            custom3dState.thumbSpread = (presetData && presetData.thumbSpread !== undefined) ? presetData.thumbSpread : 0;
            custom3dState.thumbOpposition = (presetData && presetData.thumbOpposition !== undefined) ? presetData.thumbOpposition : 0;
            custom3dState.thumbTwist = (presetData && presetData.thumbTwist !== undefined) ? presetData.thumbTwist : 0;
            custom3dState.palmArch = (presetData && presetData.palmArch !== undefined) ? presetData.palmArch : 0;
        }

        const yawNum = document.getElementById("dt-3d-yaw-num");
        const pitchNum = document.getElementById("dt-3d-pitch-num");
        const rollNum = document.getElementById("dt-3d-roll-num");
        if (yawNum) yawNum.value = `${custom3dState.yaw}°`;
        if (pitchNum) pitchNum.value = `${custom3dState.pitch}°`;
        if (rollNum) rollNum.value = `${custom3dState.roll}°`;

        const thumbSpreadEl = document.getElementById("dt-3d-thumb-spread");
        if (thumbSpreadEl) thumbSpreadEl.value = `${custom3dState.thumbSpread || 0}°`;
        const thumbOppEl = document.getElementById("dt-3d-thumb-opp");
        if (thumbOppEl) thumbOppEl.value = `${custom3dState.thumbOpposition || 0}°`;
        const thumbTwistEl = document.getElementById("dt-3d-thumb-twist");
        if (thumbTwistEl) thumbTwistEl.value = `${custom3dState.thumbTwist || 0}°`;
        const palmArchEl = document.getElementById("dt-3d-palm-arch");
        if (palmArchEl) palmArchEl.value = `${custom3dState.palmArch || 0}°`;

        for (let f = 0; f < 5; f++) {
            const abdEl = document.getElementById(`dt-3d-fabd-${f}`);
            if (abdEl) abdEl.value = `${custom3dState.fingerAbduction[f] || 0}°`;
            for (let j = 0; j < 3; j++) {
                const flexEl = document.getElementById(`dt-3d-fflex-${f}-${j}`);
                if (flexEl) flexEl.value = `${(custom3dState.fingerFlexions[f] && custom3dState.fingerFlexions[f][j]) || 0}°`;
            }
        }
        if (typeof flexSelectedSet !== 'undefined') flexSelectedSet.clear();
        update3DHandProjection();
        drawCanvas();
    };

    const applyShapePreset = (presetData) => {
        if (!presetData) {
            custom3dState.scaleGlobal = 1.0;
            custom3dState.scaleLength = 1.0;
            custom3dState.scaleWidth = 1.0;
            custom3dState.scaleThickness = 1.0;
            custom3dState.fingerTotalScales = [1.0, 1.0, 1.0, 1.0, 1.0];
            custom3dState.fingerAbsLengths = [...DEFAULT_FINGER_BASE_LENGTHS];
            custom3dState.fingerProportions = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerScales = JSON.parse(JSON.stringify(DEFAULT_FINGER_PROPORTIONS));
            custom3dState.fingerBasePos = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_POS));
            custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(DEFAULT_FINGER_BASE_ORIENT));
        } else {
            if (presetData.scaleGlobal !== undefined) custom3dState.scaleGlobal = presetData.scaleGlobal;
            if (presetData.scaleLength !== undefined) custom3dState.scaleLength = presetData.scaleLength;
            if (presetData.scaleWidth !== undefined) custom3dState.scaleWidth = presetData.scaleWidth;
            if (presetData.scaleThickness !== undefined) custom3dState.scaleThickness = presetData.scaleThickness;
            if (presetData.fingerTotalScales) custom3dState.fingerTotalScales = [...presetData.fingerTotalScales];
            if (presetData.fingerAbsLengths) custom3dState.fingerAbsLengths = [...presetData.fingerAbsLengths];
            if (presetData.fingerProportions) custom3dState.fingerProportions = JSON.parse(JSON.stringify(presetData.fingerProportions));
            if (presetData.fingerScales) custom3dState.fingerScales = JSON.parse(JSON.stringify(presetData.fingerScales));
            if (presetData.fingerBasePos) custom3dState.fingerBasePos = JSON.parse(JSON.stringify(presetData.fingerBasePos));
            if (presetData.fingerBaseOrient) custom3dState.fingerBaseOrient = JSON.parse(JSON.stringify(presetData.fingerBaseOrient));
        }

        const scalegEl = document.getElementById("dt-3d-scaleg-num");
        const scalelEl = document.getElementById("dt-3d-scalel-num");
        const scalewEl = document.getElementById("dt-3d-scalew-num");
        const scaletEl = document.getElementById("dt-3d-scalet-num");
        if (scalegEl) scalegEl.value = custom3dState.scaleGlobal.toFixed(2);
        if (scalelEl) scalelEl.value = custom3dState.scaleLength.toFixed(2);
        if (scalewEl) scalewEl.value = custom3dState.scaleWidth.toFixed(2);
        if (scaletEl) scaletEl.value = custom3dState.scaleThickness.toFixed(2);

        for (let f = 0; f < 5; f++) {
            const scaleEl = document.getElementById(`dt-3d-fscaletot-${f}`);
            if (scaleEl) scaleEl.value = (custom3dState.fingerTotalScales[f] || 1.0).toFixed(2);
            const totEl = document.getElementById(`dt-3d-ftotallen-${f}`);
            if (totEl) totEl.value = (custom3dState.fingerAbsLengths[f] !== undefined ? custom3dState.fingerAbsLengths[f] : DEFAULT_FINGER_BASE_LENGTHS[f]).toFixed(2);
            for (let j = 0; j < 3; j++) {
                const el = document.getElementById(`dt-3d-fscale-${f}-${j}`);
                if (el && custom3dState.fingerProportions[f]) el.value = custom3dState.fingerProportions[f][j].toFixed(2);
            }
        }
        for (let f = 0; f < 5; f++) {
            for (let a = 0; a < 3; a++) {
                const elPos = document.getElementById(`dt-3d-fbasepos-${f}-${a}`);
                if (elPos && custom3dState.fingerBasePos[f]) elPos.value = `${custom3dState.fingerBasePos[f][a]}`;
                const elOrient = document.getElementById(`dt-3d-fbase-${f}-${a}`);
                if (elOrient && custom3dState.fingerBaseOrient[f]) elOrient.value = `${custom3dState.fingerBaseOrient[f][a]}°`;
            }
        }
        if (typeof matrixSelectedSet !== 'undefined') {
            matrixSelectedSet.clear();
            if (typeof updateMatrixUI === 'function') updateMatrixUI();
        }
        if (typeof fslSelectedSet !== 'undefined') {
            fslSelectedSet.clear();
            if (typeof updateFslUI === 'function') updateFslUI();
        }
        update3DHandProjection();
        drawCanvas();
    };

    // 事件绑定: 动作模板与形状模板的保存与展开交互
    const setupPresetEventListeners = () => {
        const poseTrigger = document.getElementById("dt-3d-pose-preset-trigger");
        const poseList = document.getElementById("dt-3d-pose-preset-list");
        const shapeTrigger = document.getElementById("dt-3d-shape-preset-trigger");
        const shapeList = document.getElementById("dt-3d-shape-preset-list");

        if (poseTrigger && poseList) {
            poseTrigger.addEventListener("click", (e) => {
                e.stopPropagation();
                if (shapeList) shapeList.style.display = "none";
                poseList.style.display = poseList.style.display === "block" ? "none" : "block";
            });
        }

        if (shapeTrigger && shapeList) {
            shapeTrigger.addEventListener("click", (e) => {
                e.stopPropagation();
                if (poseList) poseList.style.display = "none";
                shapeList.style.display = shapeList.style.display === "block" ? "none" : "block";
            });
        }

        document.addEventListener("click", (e) => {
            const poseDropdown = document.getElementById("dt-3d-pose-preset-dropdown");
            const shapeDropdown = document.getElementById("dt-3d-shape-preset-dropdown");
            if (poseList && poseDropdown && !poseDropdown.contains(e.target)) {
                poseList.style.display = "none";
            }
            if (shapeList && shapeDropdown && !shapeDropdown.contains(e.target)) {
                shapeList.style.display = "none";
            }
        });

        // --- 动作模板保存事件 ---
        const poseNameInput = document.getElementById("dt-3d-pose-preset-name");
        const poseSaveBtn = document.getElementById("dt-3d-pose-preset-save");

        if (poseSaveBtn) {
            poseSaveBtn.addEventListener("click", async () => {
                let name = poseNameInput ? poseNameInput.value.trim() : "";
                if (!name && currentPosePresetName) name = currentPosePresetName.trim();
                if (!name) {
                    alert(T("请输入动作模板名称"));
                    return;
                }

                const poseData = {
                    yaw: custom3dState.yaw,
                    pitch: custom3dState.pitch,
                    roll: custom3dState.roll,
                    fingerAbduction: [...custom3dState.fingerAbduction],
                    thumbSpread: custom3dState.thumbSpread || 0,
                    thumbOpposition: custom3dState.thumbOpposition || 0,
                    thumbTwist: custom3dState.thumbTwist || 0,
                    palmArch: custom3dState.palmArch || 0,
                    fingerFlexions: JSON.parse(JSON.stringify(custom3dState.fingerFlexions))
                };

                const res = await savePresetToBackend("hand_poses", name, poseData);
                if (res && res.success) {
                    if (poseNameInput) poseNameInput.value = "";
                    currentPosePresetName = res.name;
                    await loadAndRenderPresetOptions("hand_poses");
                    if (poseList) poseList.style.display = "none";
                }
            });
        }

        // --- 形状模板保存事件 ---
        const shapeNameInput = document.getElementById("dt-3d-shape-preset-name");
        const shapeSaveBtn = document.getElementById("dt-3d-shape-preset-save");

        if (shapeSaveBtn) {
            shapeSaveBtn.addEventListener("click", async () => {
                let name = shapeNameInput ? shapeNameInput.value.trim() : "";
                if (!name && currentShapePresetName) name = currentShapePresetName.trim();
                if (!name) {
                    alert(T("请输入形状模板名称"));
                    return;
                }

                const shapeData = {
                    scaleGlobal: custom3dState.scaleGlobal,
                    scaleLength: custom3dState.scaleLength,
                    scaleWidth: custom3dState.scaleWidth,
                    scaleThickness: custom3dState.scaleThickness,
                    fingerTotalScales: [...custom3dState.fingerTotalScales],
                    fingerAbsLengths: [...custom3dState.fingerAbsLengths],
                    fingerProportions: JSON.parse(JSON.stringify(custom3dState.fingerProportions)),
                    fingerScales: JSON.parse(JSON.stringify(custom3dState.fingerScales)),
                    fingerBasePos: JSON.parse(JSON.stringify(custom3dState.fingerBasePos)),
                    fingerBaseOrient: JSON.parse(JSON.stringify(custom3dState.fingerBaseOrient))
                };

                const res = await savePresetToBackend("hand_shapes", name, shapeData);
                if (res && res.success) {
                    if (shapeNameInput) shapeNameInput.value = "";
                    currentShapePresetName = res.name;
                    await loadAndRenderPresetOptions("hand_shapes");
                    if (shapeList) shapeList.style.display = "none";
                }
            });
        }
    };

    setupPresetEventListeners();

    // ================= 3D 自定义手部面板拖拽功能 (支持全面板拖拽与位置持久化) =================
    const hand3DPanel = document.getElementById("dt-3d-hand-panel");
    if (hand3DPanel) {
        hand3DPanel.addEventListener("mousedown", (e) => {
            // 点击的是输入框、选择框、按钮、重置图标、表头切换单元格等交互元件，或者光标是 pointer，则不执行面板拖动
            const tagName = e.target.tagName.toLowerCase();
            if (
                tagName === "input" ||
                tagName === "button" ||
                tagName === "select" ||
                tagName === "textarea" ||
                e.target.closest("button") ||
                e.target.closest("input") ||
                e.target.closest("select") ||
                e.target.closest(".dt-3d-th-cell") ||
                window.getComputedStyle(e.target).cursor === "pointer"
            ) {
                return;
            }

            e.preventDefault(); // 阻止默认的文本选择高亮行为

            const wrapper = document.getElementById("dt-canvas-wrapper");
            if (!wrapper) return;

            const startPanelX = hand3DPanel.offsetLeft;
            const startPanelY = hand3DPanel.offsetTop;
            const startMouseX = e.clientX;
            const startMouseY = e.clientY;

            const onPanelMouseMove = (ev) => {
                const dx = ev.clientX - startMouseX;
                const dy = ev.clientY - startMouseY;
                let targetLeft = startPanelX + dx;
                let targetTop = startPanelY + dy;

                // 边界限制：卡住画布容器 boundaries
                const maxLeft = Math.max(0, wrapper.clientWidth - hand3DPanel.offsetWidth);
                const maxTop = Math.max(0, wrapper.clientHeight - hand3DPanel.offsetHeight);
                targetLeft = Math.max(0, Math.min(targetLeft, maxLeft));
                targetTop = Math.max(0, Math.min(targetTop, maxTop));

                hand3DPanel.style.right = "auto";
                hand3DPanel.style.left = targetLeft + "px";
                hand3DPanel.style.top = targetTop + "px";
            };

            const onPanelMouseUp = () => {
                window.removeEventListener("mousemove", onPanelMouseMove);
                window.removeEventListener("mouseup", onPanelMouseUp);

                // 持久化记录面板位置，确保重开或再次切换能恢复
                state.ui = state.ui || {};
                state.ui.hand_3d_panel_pos = {
                    left: parseInt(hand3DPanel.style.left),
                    top: parseInt(hand3DPanel.style.top)
                };
                if (updateStateCallback) {
                    updateStateCallback();
                }
            };

            window.addEventListener("mousemove", onPanelMouseMove);
            window.addEventListener("mouseup", onPanelMouseUp);
        });
    }

    const btn3DCancel = document.getElementById("dt-3d-btn-cancel");
    if (btn3DCancel) {
        btn3DCancel.addEventListener("click", () => {
            custom3dState.active = false;
            const panel = document.getElementById("dt-3d-hand-panel");
            if (panel) panel.style.display = "none";
            drawCanvas();
        });
    }

    const btn3DConfirm = document.getElementById("dt-3d-btn-confirm");
    if (btn3DConfirm) {
        btn3DConfirm.addEventListener("click", () => {
            if (!custom3dState.active) return;
            const pIdx = custom3dState.personIndex;
            const targetKey = custom3dState.handKey;
            if (workingPose.people[pIdx]) {
                let newArr = new Array(21 * 3).fill(0);
                custom3dState.projectedPts.forEach((pt, i) => {
                    newArr[i * 3] = parseFloat(pt.x.toFixed(3));
                    newArr[i * 3 + 1] = parseFloat(pt.y.toFixed(3));
                    newArr[i * 3 + 2] = 0.9;
                });
                workingPose.people[pIdx][targetKey] = newArr;
                saveHistory();
            }
            custom3dState.active = false;
            const panel = document.getElementById("dt-3d-hand-panel");
            if (panel) panel.style.display = "none";
            calcBBox();
            renderTree();
            drawCanvas();
        });
    }

    const cvs = document.getElementById("dt-canvas");
    const ctx = cvs.getContext("2d");

    // 缩小新增人物按钮前后的空隙
    document.getElementById("dt-t-add").parentElement.style.padding = "5px 10px";
    document.getElementById("dt-tree-container").style.padding = "5px 10px";

    // 浮动面板 UI 同步器
    const updateFloatPanelUI = () => {
        const panel = document.getElementById("dt-float-panel");
        if (selSet.size <= 1) { panel.style.display = "none"; return; }
        panel.style.display = "flex";

        // 恢复之前保存的位置并限制在画布包装区内
        if (state.ui && state.ui.float_panel_pos && state.ui.float_panel_pos.left !== undefined) {
            panel.style.right = 'auto';
            const wrapper = document.getElementById("dt-canvas-wrapper");
            let targetLeft = state.ui.float_panel_pos.left;
            let targetTop = state.ui.float_panel_pos.top;
            if (wrapper) {
                const maxLeft = Math.max(0, wrapper.clientWidth - panel.offsetWidth);
                const maxTop = Math.max(0, wrapper.clientHeight - panel.offsetHeight);
                targetLeft = Math.max(0, Math.min(targetLeft, maxLeft));
                targetTop = Math.max(0, Math.min(targetTop, maxTop));
            }
            panel.style.left = targetLeft + 'px';
            panel.style.top = targetTop + 'px';
        } else {
            panel.style.right = '15px';
            panel.style.top = '15px';
            panel.style.left = 'auto';
        }

        if (pivot) {
            document.getElementById("dt-fp-px").value = parseFloat(pivot.x.toFixed(3));
            document.getElementById("dt-fp-py").value = parseFloat(pivot.y.toFixed(3));
        }
        const ox = innerBbox && initialBboxCenter ? innerBbox.cx - initialBboxCenter.x : 0.0;
        const oy = innerBbox && initialBboxCenter ? innerBbox.cy - initialBboxCenter.y : 0.0;
        document.getElementById("dt-fp-ox").value = ox.toFixed(3);
        document.getElementById("dt-fp-oy").value = oy.toFixed(3);
        document.getElementById("dt-fp-sx").value = bboxScaleX.toFixed(3);
        document.getElementById("dt-fp-sy").value = bboxScaleY.toFixed(3);
        document.getElementById("dt-fp-rot").value = (bboxAngle * (180 / Math.PI)).toFixed(3);
    };

    // 核心矩阵变换器
    const applyTransform = (snapshot, sx, sy, angleDeg, origin) => {
        const rad = angleDeg * (Math.PI / 180);
        const cos_rot = Math.cos(rad), sin_rot = Math.sin(rad);
        const cos0 = Math.cos(startBboxAngle);
        const sin0 = Math.sin(startBboxAngle);
        snapshot.forEach(pt => {
            const { p, arr, i, ox, oy } = pt;
            // 1. 计算相对于变换锚点(anchor)的坐标偏移
            const dx = ox - origin.x;
            const dy = oy - origin.y;
            // 2. 投影到起始有向包围盒(OBB)的局部轴上
            const lx = dx * cos0 + dy * sin0;
            const ly = -dx * sin0 + dy * cos0;
            // 3. 沿局部轴进行缩放
            const lx_scaled = lx * sx;
            const ly_scaled = ly * sy;
            // 4. 转换回与起始 OBB 对齐的世界坐标
            const nx = origin.x + lx_scaled * cos0 - ly_scaled * sin0;
            const ny = origin.y + lx_scaled * sin0 + ly_scaled * cos0;
            // 5. 绕中心锚点(pivot)旋转 angleDeg 角度
            let rx, ry;
            if (angleDeg !== 0) {
                rx = pivot.x + (nx - pivot.x) * cos_rot - (ny - pivot.y) * sin_rot;
                ry = pivot.y + (nx - pivot.x) * sin_rot + (ny - pivot.y) * cos_rot;
            } else {
                rx = nx;
                ry = ny;
            }
            workingPose.people[p][arr][i * 3] = rx;
            workingPose.people[p][arr][i * 3 + 1] = ry;
            // 实时同步左侧树数值
            const inX = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="0"]`);
            const inY = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="1"]`);
            if (inX) inX.value = Math.round(rx);
            if (inY) inY.value = Math.round(ry);
        });
    };

    // 抓取当前快照
    const createSnapshot = () => {
        transformSnapshot = [];
        selSet.forEach(id => {
            if (lockSet.has(id)) return;
            const [p, arr, i] = id.split('|');
            transformSnapshot.push({ p, arr, i, ox: workingPose.people[p][arr][i * 3], oy: workingPose.people[p][arr][i * 3 + 1] });
        });
    };

    const getSelKey = () => {
        const ids = Array.from(selSet);
        ids.sort();
        return ids.join(",");
    };

    const calcBBox = (keepPivot = false) => {
        if (selSet.size <= 1) {
            innerBbox = null;
            outerBbox = null;
            pivot = null;
            bboxAngle = 0;
            bboxScaleX = 1.0;
            bboxScaleY = 1.0;
            lastSelKey = "";
            initialBboxCenter = null;
            updateFloatPanelUI();
            return;
        }
        const currentSelKey = getSelKey();
        if (currentSelKey !== lastSelKey) {
            // 全新选择：计算 AABB 并重置角度与缩放
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            selSet.forEach(id => {
                const [p, arr, i] = id.split('|');
                const x = workingPose.people[p][arr][i * 3], y = workingPose.people[p][arr][i * 3 + 1];
                if (x < minX) minX = x; if (y < minY) minY = y;
                if (x > maxX) maxX = x; if (y > maxY) maxY = y;
            });
            innerBbox = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
            outerBbox = { cx: innerBbox.cx, cy: innerBbox.cy, w: innerBbox.w + 30, h: innerBbox.h + 30 };
            bboxAngle = 0;
            bboxScaleX = 1.0;
            bboxScaleY = 1.0;
            pivot = { x: innerBbox.cx, y: innerBbox.cy };
            lastSelKey = currentSelKey;
            initialBboxCenter = { x: innerBbox.cx, y: innerBbox.cy };

            // 保存初始选中的关键点坐标快照
            selectionStartPointsSnapshot = {};
            selSet.forEach(id => {
                const [p, arr, i] = id.split('|');
                selectionStartPointsSnapshot[id] = {
                    x: workingPose.people[p][arr][i * 3],
                    y: workingPose.people[p][arr][i * 3 + 1]
                };
            });
        } else {
            // 相同选择
            if (isDragging) {
                // 拖拽期间，拖拽处理器解析地计算 OBB，所以我们不需要从点坐标重新计算！
                if (dragType === 'handle') {
                    const cos = Math.cos(bboxAngle);
                    const sin = Math.sin(bboxAngle);
                    const lx_pivot_new = (pivotRelativeX - 0.5) * innerBbox.w;
                    const ly_pivot_new = (pivotRelativeY - 0.5) * innerBbox.h;
                    pivot = {
                        x: innerBbox.cx + lx_pivot_new * cos - ly_pivot_new * sin,
                        y: innerBbox.cy + lx_pivot_new * sin + ly_pivot_new * cos
                    };
                }
            } else {
                // 选择相同但我们没有在拖拽（可能是撤销/重做、点输入变化、或刚结束拖拽）。
                // 如果 keepPivot 为 true，我们保留 innerBbox, outerBbox 和 bboxAngle（例如在控制面板编辑或撤销/重做之后）。
                if (keepPivot) {
                    // 不要从绝对坐标重建；保留 OBB 结构！
                } else {
                    // 从点坐标重建 AABB 并重置角度，因为在变换之外发生了手动点位编辑
                    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                    selSet.forEach(id => {
                        const [p, arr, i] = id.split('|');
                        const x = workingPose.people[p][arr][i * 3], y = workingPose.people[p][arr][i * 3 + 1];
                        if (x < minX) minX = x; if (y < minY) minY = y;
                        if (x > maxX) maxX = x; if (y > maxY) maxY = y;
                    });
                    innerBbox = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
                    outerBbox = { cx: innerBbox.cx, cy: innerBbox.cy, w: innerBbox.w + 30, h: innerBbox.h + 30 };
                    bboxAngle = 0;
                    bboxScaleX = 1.0;
                    bboxScaleY = 1.0;
                    pivot = { x: innerBbox.cx, y: innerBbox.cy };
                    initialBboxCenter = { x: innerBbox.cx, y: innerBbox.cy };
                }
            }
        }
        updateFloatPanelUI();
    };

    // 官方连线字典与彩虹色谱
    const body_limbSeq = [[1, 2], [1, 5], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [8, 9], [9, 10], [1, 11], [11, 12], [12, 13], [1, 0], [0, 14], [14, 16], [0, 15], [15, 17]];
    const hand_edges = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [0, 9], [9, 10], [10, 11], [11, 12], [0, 13], [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20]];
    const colors = [[255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0], [170, 255, 0], [85, 255, 0], [0, 255, 0], [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255], [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255], [255, 0, 170], [255, 0, 85]];

    const HSVtoRGB = (h, s, v) => {
        let r, g, b, i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
        switch (i % 6) { case 0: r = v, g = t, b = p; break; case 1: r = q, g = v, b = p; break; case 2: r = p, g = v, b = t; break; case 3: r = p, g = q, b = v; break; case 4: r = t, g = p, b = v; break; case 5: r = v, g = p, b = q; break; }
        return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    };

    let bgCompositeCanvas = null;
    let bgCompositeCtx = null;
    const getBgCompositeCanvas = (w, h) => {
        if (!bgCompositeCanvas) {
            bgCompositeCanvas = document.createElement("canvas");
            bgCompositeCtx = bgCompositeCanvas.getContext("2d");
        }
        if (bgCompositeCanvas.width !== w || bgCompositeCanvas.height !== h) {
            bgCompositeCanvas.width = w;
            bgCompositeCanvas.height = h;
        } else {
            bgCompositeCtx.clearRect(0, 0, w, h);
        }
        return { canvas: bgCompositeCanvas, ctx: bgCompositeCtx };
    };

    // 2. 无边界视口极速重绘引擎
    const drawCanvas = () => {
        const wrapper = document.getElementById("dt-canvas-wrapper");
        if (wrapper.clientWidth === 0) return;
        // 拖拽边框时的画面偏移：计算容器变化差值，按比例动态补偿视口平移
        if (!isFirstDraw && cvs.width > 0 && cvs.height > 0) {
            v_x += (wrapper.clientWidth - cvs.width) / 2;
            v_y += (wrapper.clientHeight - cvs.height) / 2;
        }

        // 强行把 canvas 的像素尺寸和外壳物理尺寸 1:1 绑定，突破死板截断
        cvs.width = wrapper.clientWidth; cvs.height = wrapper.clientHeight;

        const cw = workingPose.canvas_width || state.zoom.w;
        const ch = workingPose.canvas_height || state.zoom.h;

        // 首次绘制时，计算让有效画布在视口居中显示的缩放倍率
        if (isFirstDraw) {
            v_scale = Math.min((cvs.width - 60) / cw, (cvs.height - 60) / ch);
            if (v_scale <= 0) v_scale = 1;
            v_x = (cvs.width - cw * v_scale) / 2;
            v_y = (cvs.height - ch * v_scale) / 2;
            isFirstDraw = false;
        }

        // 画布外的无限底色 (深灰)
        ctx.fillStyle = "#1a1a1a";
        ctx.fillRect(0, 0, cvs.width, cvs.height);

        ctx.save();
        ctx.translate(v_x, v_y);
        ctx.scale(v_scale, v_scale);

        // 真实的逻辑画布底色 (纯黑)
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, cw, ch);

        // 绘制多图层底图 (整体先合成到离屏画布，各图层按自身不透明度独立覆盖；最后整层以总不透明度混合到主黑底画布上)
        const globalBgOp = (state.bg && state.bg.global_opacity !== undefined) ? state.bg.global_opacity : 0.5;
        if (globalBgOp > 0) {
            const { canvas: bgCvs, ctx: bgCtx } = getBgCompositeCanvas(cw, ch);
            let hasDrawn = false;

            if (state.bg_layers && state.bg_layers.length > 0) {
                for (let i = state.bg_layers.length - 1; i >= 0; i--) {
                    const layer = state.bg_layers[i];
                    if (layer && layer.visible !== false && layer.imgObject) {
                        const layerOp = layer.opacity !== undefined ? layer.opacity : 1.0;
                        if (layerOp > 0) {
                            bgCtx.globalAlpha = Math.max(0, Math.min(1, layerOp));
                            bgCtx.drawImage(layer.imgObject, layer.x || 0, layer.y || 0, layer.w || cw, layer.h || ch);
                            bgCtx.globalAlpha = 1.0;
                            hasDrawn = true;
                        }
                    }
                }
            } else if (bgImgObject) {
                const layerOp = state.bg.opacity !== undefined ? state.bg.opacity : 1.0;
                if (layerOp > 0) {
                    bgCtx.globalAlpha = Math.max(0, Math.min(1, layerOp));
                    bgCtx.drawImage(bgImgObject, state.bg.x, state.bg.y, state.bg.w, state.bg.h);
                    bgCtx.globalAlpha = 1.0;
                    hasDrawn = true;
                }
            }

            if (hasDrawn) {
                ctx.globalAlpha = Math.max(0, Math.min(1, globalBgOp));
                ctx.drawImage(bgCvs, 0, 0);
                ctx.globalAlpha = 1.0;
            }
        }

        const radius = state.ui.point_size;

        // 🔥 注入 Pose 的透明度状态
        ctx.globalAlpha = state.ui.pose_opacity;

        const getPt = (p, pIdx, arr, i) => {
            if (!p[arr]) return null;
            const score = p[arr][i * 3 + 2];
            const id = `${pIdx}|${arr}|${i}`;
            if (score <= 0 || (score < state.ui.threshold && !selSet.has(id))) return null;
            return { x: p[arr][i * 3], y: p[arr][i * 3 + 1], id: id };
        };
        workingPose.people.forEach((p, pIdx) => {

            body_limbSeq.forEach((limb, i) => {
                const pt1 = getPt(p, pIdx, 'pose_keypoints_2d', limb[0]), pt2 = getPt(p, pIdx, 'pose_keypoints_2d', limb[1]);
                if (pt1 && pt2) { ctx.beginPath(); ctx.moveTo(pt1.x, pt1.y); ctx.lineTo(pt2.x, pt2.y); ctx.strokeStyle = `rgb(${colors[i % colors.length].join(',')})`; ctx.lineWidth = 2; ctx.stroke(); }
            });
            ['hand_left_keypoints_2d', 'hand_right_keypoints_2d'].forEach(k => {
                hand_edges.forEach((edge, i) => {
                    const pt1 = getPt(p, pIdx, k, edge[0]), pt2 = getPt(p, pIdx, k, edge[1]);
                    if (pt1 && pt2) { ctx.beginPath(); ctx.moveTo(pt1.x, pt1.y); ctx.lineTo(pt2.x, pt2.y); ctx.strokeStyle = `rgb(${HSVtoRGB(i / 20.0, 1, 1).join(',')})`; ctx.lineWidth = 2; ctx.stroke(); }
                });
            });

            // 脚部点位动态“对半切”向脚踝连线逻辑
            if (state.ui.connect_feet && p['foot_keypoints_2d']) {
                const foot_len = p['foot_keypoints_2d'].length / 3;
                const mid = Math.floor(foot_len / 2);
                for (let i = 0; i < foot_len; i++) {
                    const ptF = getPt(p, pIdx, 'foot_keypoints_2d', i);
                    if (ptF) {
                        const ankleIdx = (i < mid) ? 13 : 10; // 左脚踝13，右脚踝10
                        const ptA = getPt(p, pIdx, 'pose_keypoints_2d', ankleIdx);
                        if (ptA) {
                            ctx.beginPath(); ctx.moveTo(ptF.x, ptF.y); ctx.lineTo(ptA.x, ptA.y);
                            ctx.strokeStyle = `rgb(${colors[(18 + i) % colors.length].join(',')})`; ctx.lineWidth = 2; ctx.stroke();
                        }
                    }
                }
            }

            const drawPts = (arr, colorOverride, colorShift) => {
                if (!p[arr]) return;
                for (let i = 0; i < p[arr].length / 3; i++) {
                    const pt = getPt(p, pIdx, arr, i);
                    if (pt) {
                        ctx.beginPath(); ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
                        if (selSet.has(pt.id)) { ctx.lineWidth = 3; ctx.strokeStyle = "#FFEB3B"; ctx.stroke(); }
                        ctx.fillStyle = colorOverride || `rgb(${colors[(i + colorShift) % colors.length].join(',')})`; ctx.fill();
                    }
                }
            };
            drawPts('pose_keypoints_2d', null, 0); drawPts('foot_keypoints_2d', null, 18);
            drawPts('hand_left_keypoints_2d', null, 0); drawPts('hand_right_keypoints_2d', null, 0);
            drawPts('face_keypoints_2d', 'white');
        });

        // 🔥 3D 自定义手部模式遮罩与投影手渲染
        if (custom3dState && custom3dState.active) {
            ctx.save();
            ctx.globalAlpha = 1.0;
            // 画布整体压暗以使亮度为 0.15 (0.85 黑色遮罩层)
            ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
            ctx.fillRect(0, 0, cw, ch);

            // 绘制 3D 相机拍摄中心十字点位
            const cx = custom3dState.camCenterX !== undefined ? custom3dState.camCenterX : (cw / 2);
            const cy = custom3dState.camCenterY !== undefined ? custom3dState.camCenterY : (ch / 2);

            ctx.save();
            ctx.lineWidth = 1.5 / v_scale;
            const crossLen = 14 / v_scale;
            const crossRadius = 5 / v_scale;

            // 十字交叉线
            ctx.beginPath();
            ctx.moveTo(cx - crossLen, cy); ctx.lineTo(cx + crossLen, cy);
            ctx.moveTo(cx, cy - crossLen); ctx.lineTo(cx, cy + crossLen);
            ctx.strokeStyle = "#00E5FF";
            ctx.stroke();

            // 十字外圈圆与中心高亮点
            ctx.beginPath();
            ctx.arc(cx, cy, crossRadius, 0, Math.PI * 2);
            ctx.strokeStyle = "#00E5FF";
            ctx.lineWidth = 2 / v_scale;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(cx, cy, 2 / v_scale, 0, Math.PI * 2);
            ctx.fillStyle = "#FFEB3B";
            ctx.fill();
            ctx.restore();

            const pts = custom3dState.projectedPts;
            if (pts && pts.length === 21) {
                // 计算手部所有 3D 点距离相机的最近与最远深度 (distZ)
                let minDistZ = Infinity;
                let maxDistZ = -Infinity;
                pts.forEach(pt => {
                    const zVal = pt.distZ !== undefined ? pt.distZ : 100;
                    if (zVal < minDistZ) minDistZ = zVal;
                    if (zVal > maxDistZ) maxDistZ = zVal;
                });

                const zRange = maxDistZ - minDistZ;
                // 计算每个点的深度明暗插值因子 t (1.0 = 最近/原明度，0.3 = 最远/与黑色混合 0.7)
                const getDepthFactor = (distZ) => {
                    if (zRange <= 0.0001) return 1.0;
                    const norm = (distZ - minDistZ) / zRange; // 0.0 (最近) ~ 1.0 (最远)
                    return 1.0 - norm * 0.7; // 1.0 (最近) ~ 0.3 (最远)
                };

                const ptsWithDepth = pts.map((pt, idx) => {
                    const zVal = pt.distZ !== undefined ? pt.distZ : 100;
                    return {
                        ...pt,
                        idx: idx,
                        t: getDepthFactor(zVal)
                    };
                });

                // 1. 绘制 3D 投影手部骨骼连线 (按深度从远到近排序绘制)
                const sortedEdges = hand_edges.map((edge, i) => {
                    const p1 = ptsWithDepth[edge[0]];
                    const p2 = ptsWithDepth[edge[1]];
                    const avgDistZ = ((p1 ? p1.distZ : 100) + (p2 ? p2.distZ : 100)) / 2;
                    const avgT = ((p1 ? p1.t : 1) + (p2 ? p2.t : 1)) / 2;
                    return { edge, i, p1, p2, avgDistZ, avgT };
                }).sort((a, b) => b.avgDistZ - a.avgDistZ);

                sortedEdges.forEach(({ i, p1, p2, avgT }) => {
                    if (p1 && p2) {
                        const [r, g, b] = HSVtoRGB(i / 20.0, 1, 1);
                        const dimR = Math.round(r * avgT);
                        const dimG = Math.round(g * avgT);
                        const dimB = Math.round(b * avgT);

                        ctx.beginPath();
                        ctx.moveTo(p1.x, p1.y);
                        ctx.lineTo(p2.x, p2.y);
                        ctx.strokeStyle = `rgb(${dimR}, ${dimG}, ${dimB})`;
                        ctx.lineWidth = 3 / v_scale;
                        ctx.stroke();
                    }
                });

                // 2. 绘制 21 个 3D 投影手部关键点 (按深度从远到近排序绘制，保证近点覆盖远点)
                const sortedPts = [...ptsWithDepth].sort((a, b) => (b.distZ || 0) - (a.distZ || 0));

                sortedPts.forEach((pt) => {
                    const t = pt.t;
                    ctx.beginPath();
                    ctx.arc(pt.x, pt.y, (radius + 1) / v_scale, 0, Math.PI * 2);

                    // 与 2D 画布手部保持一致的彩色点位色谱
                    const baseColor = colors[pt.idx % colors.length];
                    const r = Math.round(baseColor[0] * t);
                    const g = Math.round(baseColor[1] * t);
                    const b = Math.round(baseColor[2] * t);
                    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
                    ctx.strokeStyle = `rgb(${Math.round(20 * t)}, ${Math.round(20 * t)}, ${Math.round(20 * t)})`;
                    ctx.lineWidth = (pt.idx === 0 ? 2 : 1.5) / v_scale;
                    ctx.fill();
                    ctx.stroke();
                });
            }
            ctx.restore();
        }

        // 🔥 必须重置透明度，防止虚线框和边界框变淡
        ctx.globalAlpha = 1.0;

        // 画布边缘的白虚线，盖在所有骨骼和图片之上
        ctx.beginPath();
        ctx.rect(0, 0, cw, ch);
        ctx.lineWidth = 1.5 / v_scale;
        ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
        ctx.setLineDash([8 / v_scale, 8 / v_scale]);
        ctx.stroke();
        ctx.setLineDash([]);

        // 🔥 绘制自由变换控件
        if (outerBbox && innerBbox && pivot) {
            ctx.save();
            ctx.translate(innerBbox.cx, innerBbox.cy);
            ctx.rotate(bboxAngle);

            // 1. 真实边界框 (内框，半透明白虚线)
            ctx.beginPath();
            ctx.rect(-innerBbox.w / 2, -innerBbox.h / 2, innerBbox.w, innerBbox.h);
            ctx.lineWidth = 1 / v_scale;
            ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
            ctx.setLineDash([4 / v_scale, 4 / v_scale]);
            ctx.stroke();
            ctx.setLineDash([]);

            // 2. 交互边界框 (外框，绿色底)
            ctx.beginPath();
            ctx.rect(-outerBbox.w / 2, -outerBbox.h / 2, outerBbox.w, outerBbox.h);
            ctx.lineWidth = 1.5 / v_scale;
            ctx.strokeStyle = "#4CAF50";
            ctx.stroke();
            ctx.fillStyle = "rgba(76, 175, 80, 0.05)";
            ctx.fill();

            // 3. 绘制 8 个控制柄
            const hs = 9 / v_scale; // handle size
            const drawH = (lx, ly) => {
                ctx.fillRect(lx - hs / 2, ly - hs / 2, hs, hs);
                ctx.strokeRect(lx - hs / 2, ly - hs / 2, hs, hs);
            };
            ctx.fillStyle = "#fff";
            ctx.strokeStyle = "#000";
            ctx.lineWidth = 1 / v_scale;

            const ow = outerBbox.w, oh = outerBbox.h;
            drawH(-ow / 2, -oh / 2); drawH(0, -oh / 2); drawH(ow / 2, -oh / 2);
            drawH(-ow / 2, 0); drawH(ow / 2, 0);
            drawH(-ow / 2, oh / 2); drawH(0, oh / 2); drawH(ow / 2, oh / 2);

            ctx.restore();

            // 4. 绘制十字准星锚点 (Pivot) (🔥 调大尺寸并增加亮黄色醒目底板)
            const pr = 9 / v_scale, pl = 12 / v_scale; // pr=圆心半径, pl=十字线长度
            ctx.beginPath(); ctx.arc(pivot.x, pivot.y, pr, 0, Math.PI * 2);
            ctx.fillStyle = "#FFEB3B"; ctx.fill();
            ctx.lineWidth = 1.5 / v_scale; ctx.strokeStyle = "#222"; ctx.stroke();

            ctx.beginPath(); ctx.moveTo(pivot.x, pivot.y - pl); ctx.lineTo(pivot.x, pivot.y + pl); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(pivot.x - pl, pivot.y); ctx.lineTo(pivot.x + pl, pivot.y); ctx.stroke();
        }

        if (dragType === 'marquee' && marqueeStart && marqueeEnd) {
            const mx = Math.min(marqueeStart.x, marqueeEnd.x), my = Math.min(marqueeStart.y, marqueeEnd.y);
            const mw = Math.abs(marqueeStart.x - marqueeEnd.x), mh = Math.abs(marqueeStart.y - marqueeEnd.y);
            ctx.beginPath(); ctx.rect(mx, my, mw, mh);
            const isSub = (marqueeMode === 'sub');
            const strokeColor = isSub ? "#f44336" : "#2196F3";
            const fillColor = isSub ? "rgba(244, 67, 54, 0.2)" : "rgba(33, 150, 243, 0.2)";
            ctx.lineWidth = 1 / v_scale; ctx.strokeStyle = strokeColor; ctx.setLineDash([4 / v_scale, 4 / v_scale]); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = fillColor; ctx.fill();
        }
        ctx.restore();
    };

    // 3. 强互动的层级树 DOM 引擎 (🔥 彻底重构：阻止冒泡与一次性 DOM 生成)
    state.ui.tree_expanded = state.ui.tree_expanded || {};

    const renderTree = () => {
        const container = document.getElementById("dt-tree-container");
        if (!container) return;

        // 收集重新渲染前 DOM 中已有 details 元素的展开/收起状态
        container.querySelectorAll("details").forEach(d => {
            if (d.id) {
                state.ui.tree_expanded[d.id] = d.open;
            }
        });
        container.innerHTML = "";

        const eyeUI = (isVis, ids) => `<span class="dt-vis" data-ids='${JSON.stringify(ids)}' style="cursor:pointer; margin-right:5px; display:inline-flex; align-items:center; justify-content:center; width:16px; height:16px; color:${isVis ? '#ddd' : '#555'}; flex-shrink:0; vertical-align:middle;" title="${T("可见性")}">${isVis ? EYE_OPEN_SVG : EYE_CLOSED_SVG}</span>`;
        const lockUI = (isLock, ids) => `<span class="dt-lock" data-ids='${JSON.stringify(ids)}' style="cursor:pointer; margin-right:5px; display:inline-flex; align-items:center; justify-content:center; width:16px; height:16px; color:${isLock ? '#ffb74d' : '#555'}; flex-shrink:0; vertical-align:middle;" title="${T("锁定")}">${isLock ? LOCK_LOCKED_SVG : LOCK_UNLOCKED_SVG}</span>`;
        const selUI = (isSel, ids) => `<input type="checkbox" class="dt-sel" data-ids='${JSON.stringify(ids)}' ${isSel ? 'checked' : ''} style="margin-right:5px; cursor:pointer;" title="${T("选中")}">`;

        const getAllIds = (pIdx, arrName) => {
            let ids = [];
            const p = workingPose.people[pIdx];
            if (arrName) {
                if (p[arrName]) for (let i = 0; i < p[arrName].length / 3; i++) ids.push(`${pIdx}|${arrName}|${i}`);
            } else {
                ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d'].forEach(k => {
                    if (p[k]) for (let i = 0; i < p[k].length / 3; i++) ids.push(`${pIdx}|${k}|${i}`);
                });
            }
            return ids;
        };

        workingPose.people.forEach((p, pIdx) => {
            const pIds = getAllIds(pIdx, null);
            const pLocked = pIds.length > 0 && pIds.every(id => lockSet.has(id));
            const pSelected = pIds.length > 0 && pIds.every(id => selSet.has(id));
            const pVis = pIds.length > 0 && pIds.every(id => { const [pp, aa, ii] = id.split('|'); return workingPose.people[pp][aa][ii * 3 + 2] > 0; });
            const pHasSelected = pIds.length > 0 && pIds.some(id => selSet.has(id));

            const pId = `dt-p-${pIdx}`;
            let pIsOpen;
            if (pId in state.ui.tree_expanded) {
                pIsOpen = !!state.ui.tree_expanded[pId];
            } else {
                pIsOpen = true; // 人物层默认展开
                state.ui.tree_expanded[pId] = true;
            }

            const pDiv = document.createElement("details");
            pDiv.id = pId;
            pDiv.open = pIsOpen;
            pDiv.style.position = "relative"; // 供“添加部位”小面板定位

            const pStyle = pHasSelected
                ? "padding:5px; background:#383838; border:1px solid #888; color:#fff; border-radius:4px; margin-bottom:4px; cursor:pointer; font-weight:bold; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:4px; box-sizing:border-box; width:100%; max-width:100%;"
                : "padding:5px; background:#2a2a2a; border:1px solid #444; border-radius:4px; margin-bottom:4px; cursor:pointer; font-weight:bold; display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:4px; box-sizing:border-box; width:100%; max-width:100%;";

            let pHTML = `<summary style="${pStyle}">
                <div style="display:flex; align-items:center; white-space:nowrap; flex-shrink:0; max-width:100%;">${eyeUI(pVis, pIds)}${lockUI(pLocked, pIds)}${selUI(pSelected, pIds)} <span style="white-space:nowrap; word-break:keep-all; flex-shrink:0;">${T("人物 ")}${pIdx}</span></div>
                <div style="display:flex; align-items:center; gap:8px; flex-shrink:0; margin-left:auto;">
                    <span class="dt-add-part-btn" data-p="${pIdx}" style="color:#4CAF50; cursor:pointer; font-size:12px; border:1px solid #4CAF50; padding:1px 6px; border-radius:3px; white-space:nowrap; word-break:keep-all;">${T("添加部位")}</span>
                    <span class="dt-del" data-p="${pIdx}" title="${T("删除此人物")}" style="color:#ef4444; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; border:1px solid rgba(239,68,68,0.4); border-radius:3px; background:rgba(239,68,68,0.1); flex-shrink:0; transition:all 0.2s;" onmouseover="this.style.background='rgba(239,68,68,0.25)'; this.style.borderColor='#ef4444'" onmouseout="this.style.background='rgba(239,68,68,0.1)'; this.style.borderColor='rgba(239,68,68,0.4)'">${TRASH_ICON_SVG}</span>
                </div>
            </summary>`;

            const buildSection = (title, arrName, namesList) => {
                if (!p[arrName] || p[arrName].length === 0) return "";
                const secIds = getAllIds(pIdx, arrName);
                const sLocked = secIds.length > 0 && secIds.every(id => lockSet.has(id));
                const sSelected = secIds.length > 0 && secIds.every(id => selSet.has(id));
                const sVis = secIds.length > 0 && secIds.every(id => { const [pp, aa, ii] = id.split('|'); return workingPose.people[pp][aa][ii * 3 + 2] > 0; });
                const sHasSelected = secIds.length > 0 && secIds.some(id => selSet.has(id));

                const secId = `dt-sec-${pIdx}-${arrName}`;
                let secIsOpen;
                if (secId in state.ui.tree_expanded) {
                    secIsOpen = !!state.ui.tree_expanded[secId];
                } else {
                    secIsOpen = false; // 部位层默认收起
                    state.ui.tree_expanded[secId] = false;
                }
                const isOpenStr = secIsOpen ? 'open' : '';

                const sStyle = sHasSelected
                    ? "padding:4px 5px; background:#383838; border:1px solid #888; color:#fff; border-radius:4px; margin-bottom:4px; cursor:pointer; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px; box-sizing:border-box; width:100%; max-width:100%;"
                    : "padding:4px 5px; background:#2a2a2a; border:1px solid #444; border-radius:4px; margin-bottom:4px; cursor:pointer; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:4px; box-sizing:border-box; width:100%; max-width:100%;";

                const custom3dBtnHtml = (arrName === "hand_left_keypoints_2d" || arrName === "hand_right_keypoints_2d")
                    ? `<span class="dt-3d-custom-btn" data-p="${pIdx}" data-part="${arrName}" style="color:#4CAF50; cursor:pointer; font-size:12px; border:1px solid #4CAF50; padding:1px 6px; border-radius:3px; white-space:nowrap; word-break:keep-all; margin-left:auto; margin-right:6px;" title="${T("3D自定义手部")}">${T("3D自定义")}</span>`
                    : "";

                const delPartHtml = (arrName !== "pose_keypoints_2d")
                    ? `<span class="dt-del-part" data-p="${pIdx}" data-part="${arrName}" title="${T("删除此部位")}" style="color:#ef4444; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; border:1px solid rgba(239,68,68,0.4); border-radius:3px; background:rgba(239,68,68,0.1); flex-shrink:0; transition:all 0.2s; ${(arrName === "hand_left_keypoints_2d" || arrName === "hand_right_keypoints_2d") ? "" : "margin-left:auto;"}" onmouseover="this.style.background='rgba(239,68,68,0.25)'; this.style.borderColor='#ef4444'" onmouseout="this.style.background='rgba(239,68,68,0.1)'; this.style.borderColor='rgba(239,68,68,0.4)'">${TRASH_ICON_SVG}</span>`
                    : "";

                let html = `<details id="${secId}" ${isOpenStr} style="margin-left:10px; box-sizing:border-box; max-width:100%;"><summary style="${sStyle}"><div style="display:flex; align-items:center; white-space:nowrap; flex-shrink:0; max-width:100%;">${eyeUI(sVis, secIds)}${lockUI(sLocked, secIds)}${selUI(sSelected, secIds)} <span style="white-space:nowrap; word-break:keep-all; flex-shrink:0;">${T(title)}</span></div>${custom3dBtnHtml}${delPartHtml}</summary><div style="padding-left:8px; box-sizing:border-box; max-width:100%;">`;
                for (let i = 0; i < p[arrName].length / 3; i++) {
                    const x = p[arrName][i * 3], y = p[arrName][i * 3 + 1], actual_s = p[arrName][i * 3 + 2];
                    const name = namesList ? (namesList[i] ? T(namesList[i]) : T("点") + i) : T("点") + i;
                    const id = `${pIdx}|${arrName}|${i}`;
                    const isVis = actual_s > 0;
                    const isPointSelected = selSet.has(id);

                    const ptStyle = isPointSelected
                        ? "display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; margin-bottom:4px; background:#333; border:1px solid #888; color:#fff; border-radius:4px; padding:4px 6px; font-family:monospace; gap:4px; box-sizing:border-box; width:100%; max-width:100%; overflow:hidden;"
                        : "display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; margin-bottom:4px; background:#222; border:1px solid #444; border-radius:4px; padding:4px 6px; font-family:monospace; gap:4px; box-sizing:border-box; width:100%; max-width:100%; overflow:hidden;";

                    html += `<div style="${ptStyle}">
                        <div style="display:flex; align-items:center; white-space:nowrap; flex-shrink:0; max-width:100%;">
                            ${eyeUI(isVis, [id])}${lockUI(lockSet.has(id), [id])}${selUI(isPointSelected, [id])} 
                            <span style="white-space:nowrap; word-break:keep-all; flex-shrink:0;">${name}</span>
                        </div>
                        <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:4px 6px; flex-grow:1; margin-left:auto;">
                            <div style="display:inline-flex; align-items:center; white-space:nowrap; gap:2px; flex-shrink:0;">
                                <span style="color:#888; font-size:11px; white-space:nowrap; word-break:keep-all;">X:</span>
                                <input class="pt-inp" data-id="${id}" data-comp="0" type="number" step="any" ${lockSet.has(id) ? 'disabled' : ''} value="${x}" style="width:65px; min-width:45px; background:#111; color:#fff; border:1px solid #555; padding:1px 3px; box-sizing:border-box;">
                            </div>
                            <div style="display:inline-flex; align-items:center; white-space:nowrap; gap:2px; flex-shrink:0;">
                                <span style="color:#888; font-size:11px; white-space:nowrap; word-break:keep-all;">Y:</span>
                                <input class="pt-inp" data-id="${id}" data-comp="1" type="number" step="any" ${lockSet.has(id) ? 'disabled' : ''} value="${y}" style="width:65px; min-width:45px; background:#111; color:#fff; border:1px solid #555; padding:1px 3px; box-sizing:border-box;">
                            </div>
                            <div style="display:inline-flex; align-items:center; white-space:nowrap; gap:2px; flex-shrink:0;">
                                <span style="color:#888; font-size:11px; white-space:nowrap; word-break:keep-all;">${T("分数:")}</span>
                                <input class="pt-inp" data-id="${id}" data-comp="2" type="number" step="any" ${lockSet.has(id) ? 'disabled' : ''} value="${actual_s}" style="width:70px; min-width:50px; background:#111; color:#fff; border:1px solid #555; padding:1px 3px; box-sizing:border-box;">
                            </div>
                        </div>
                    </div>`;
                }
                html += `</div></details>`; return html;
            };

            const bodyNames = ["鼻子", "脖颈", "右肩", "右肘", "右腕", "左肩", "左肘", "左腕", "右髋", "右膝", "右踝", "左髋", "左膝", "左踝", "右眼", "左眼", "右耳", "左耳"];
            const handNames = ["手腕", "拇指1", "拇指2", "拇指3", "拇指4", "食指1", "食指2", "食指3", "食指4", "中指1", "中指2", "中指3", "中指4", "无名1", "无名2", "无名3", "无名4", "小指1", "小指2", "小指3", "小指4"];

            pHTML += buildSection("躯干", "pose_keypoints_2d", bodyNames);
            pHTML += buildSection("手部(左)", "hand_left_keypoints_2d", handNames);
            pHTML += buildSection("手部(右)", "hand_right_keypoints_2d", handNames);
            pHTML += buildSection("脚部", "foot_keypoints_2d", null);
            pHTML += buildSection("面部", "face_keypoints_2d", null);

            pDiv.innerHTML = pHTML;
            container.appendChild(pDiv);
        });

        // 绑定 details 的 toggle 事件监听，用户手动展开/收起时实时持久化记录到 workflow
        container.querySelectorAll("details").forEach(d => {
            d.addEventListener("toggle", () => {
                if (d.id) {
                    state.ui.tree_expanded[d.id] = d.open;
                    if (updateStateCallback) updateStateCallback();
                }
            });
        });

        // ================= 🌲 直接绑定输入与点击事件引擎 =================
        container.querySelectorAll(".pt-inp").forEach(inp => {
            const isDecimal = inp.dataset.comp === "2";
            bindSimpleDragToSlide(inp, isDecimal);

            inp.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    e.target.blur();
                }
            });
            inp.addEventListener("input", (e) => {
                const ds = e.target.dataset;
                const [p, arr, i] = ds.id.split('|');
                const comp = parseInt(ds.comp);
                let val = parseFloat(e.target.value);
                if (isNaN(val)) val = 0;
                workingPose.people[p][arr][i * 3 + comp] = val;
                calcBBox(); drawCanvas();
            });
            inp.addEventListener("change", (e) => {
                const ds = e.target.dataset;
                const [p, arr, i] = ds.id.split('|');
                const comp = parseInt(ds.comp);

                let val = parseFloat(e.target.value);
                if (isNaN(val)) val = 0;

                if (comp === 2) {
                    e.target.value = val;
                    workingPose.people[p][arr][i * 3 + 2] = val;
                } else {
                    workingPose.people[p][arr][i * 3 + comp] = val;
                    e.target.value = val;
                }
                calcBBox(); drawCanvas(); renderTree();
                saveHistory(); // 🔥 记录修改历史
            });
        });

        // 🔥 强力阻断机制：独立绑定点击事件并停止冒泡
        container.querySelectorAll(".dt-vis").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const targetIds = JSON.parse(btn.dataset.ids);
                const allVis = targetIds.every(id => { const [p, arr, i] = id.split('|'); return workingPose.people[p][arr][i * 3 + 2] > 0; });
                targetIds.forEach(id => {
                    const [p, arr, i] = id.split('|');
                    let sc = workingPose.people[p][arr][i * 3 + 2];
                    if (allVis && sc > 0) workingPose.people[p][arr][i * 3 + 2] = -sc;
                    else if (!allVis && sc <= 0) workingPose.people[p][arr][i * 3 + 2] = (sc === 0) ? 1 : Math.abs(sc);
                });
                calcBBox(); renderTree(); drawCanvas();
                saveHistory(); // 🔥 记录可见性历史
            });
        });

        container.querySelectorAll(".dt-lock").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const targetIds = JSON.parse(btn.dataset.ids);
                const allLocked = targetIds.every(id => lockSet.has(id));
                if (allLocked) targetIds.forEach(id => lockSet.delete(id)); else targetIds.forEach(id => lockSet.add(id));
                renderTree(); drawCanvas();
            });
        });

        container.querySelectorAll(".dt-sel").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                const targetIds = JSON.parse(btn.dataset.ids);
                const allSelected = targetIds.every(id => selSet.has(id));
                if (allSelected) targetIds.forEach(id => selSet.delete(id)); else targetIds.forEach(id => selSet.add(id));
                calcBBox(); renderTree(); drawCanvas();
            });
        });

        // 程序化单部位生成数据引擎 (用于给已有人物添加或覆盖部位)
        const generatePartData = (p, pIdx, partType, options = {}) => {
            const cw = workingPose.canvas_width || state.zoom.w || 512;
            const ch = workingPose.canvas_height || state.zoom.h || 512;
            const aw = 512, ah = 1024;
            const scale = Math.min(cw / aw, ch / ah) * 0.85;

            const ox = (cw - aw * scale) / 2;
            const oy = (ch - ah * scale) / 2;
            const tx = (x) => x * scale + ox;
            const ty = (y) => y * scale + oy;

            const body = p.pose_keypoints_2d;

            if (partType === 'hand') {
                const makeHand = (cx, cy, isL) => {
                    let pts = new Array(21 * 3).fill(0);
                    pts[0] = cx; pts[1] = cy; pts[2] = 0.9;
                    const sign = isL ? 1 : -1;
                    const angles = [Math.PI * 0.8, Math.PI * 0.6, Math.PI * 0.5, Math.PI * 0.4, Math.PI * 0.25];
                    const lengths = [12, 16, 18, 17, 13].map(l => l * scale);

                    for (let f = 0; f < 5; f++) {
                        let baseAngle = isL ? angles[f] : Math.PI - angles[f];
                        for (let j = 1; j <= 4; j++) {
                            const idx = 1 + f * 4 + (j - 1);
                            const curAngle = baseAngle + (j * 0.05 * sign);
                            const r = lengths[f] * j;
                            pts[idx * 3] = cx + Math.cos(curAngle) * r;
                            pts[idx * 3 + 1] = cy + Math.sin(curAngle) * r;
                            pts[idx * 3 + 2] = 0.9;
                        }
                    }
                    return pts;
                };

                let rwx = (body && body[4 * 3 + 2] > 0) ? body[4 * 3] : tx(157);
                let rwy = (body && body[4 * 3 + 2] > 0) ? body[4 * 3 + 1] : ty(476);
                let lwx = (body && body[7 * 3 + 2] > 0) ? body[7 * 3] : tx(355);
                let lwy = (body && body[7 * 3 + 2] > 0) ? body[7 * 3 + 1] : ty(476);

                p.hand_right_keypoints_2d = makeHand(rwx, rwy, false);
                p.hand_left_keypoints_2d = makeHand(lwx, lwy, true);
            } else if (partType === 'face') {
                const count = parseInt(options.facePts || "68");
                let pts = new Array(count * 3).fill(0);

                let fx_center = (body && body[0 * 3 + 2] > 0) ? body[0 * 3] : tx(256);
                let fy_center = (body && body[0 * 3 + 2] > 0) ? body[0 * 3 + 1] : ty(120);

                const setPt = (i, x, y) => {
                    if (i < count) {
                        pts[i * 3] = fx_center + (x - 256) * scale;
                        pts[i * 3 + 1] = fy_center + (y - 120) * scale;
                        pts[i * 3 + 2] = 0.9;
                    }
                };

                const fx = 256, fy = 120, fw = 35, fh = 45;
                for (let i = 0; i <= 16; i++) {
                    let a = Math.PI * (1 - i / 16);
                    setPt(i, fx + Math.cos(a) * fw, fy + 10 + Math.sin(a) * fh);
                }
                for (let i = 0; i < 5; i++) setPt(17 + i, fx - 28 + i * 6, fy - 20 - Math.sin((i / 4) * Math.PI) * 4);
                for (let i = 0; i < 5; i++) setPt(22 + i, fx + 4 + i * 6, fy - 20 - Math.sin((i / 4) * Math.PI) * 4);
                for (let i = 0; i < 4; i++) setPt(27 + i, fx, fy - 10 + i * 7);
                for (let i = 0; i < 5; i++) setPt(31 + i, fx - 12 + i * 6, fy + 15 + (i == 2 ? 2 : 0));

                const reX = fx - 16, reY = fy - 8, leX = fx + 16, leY = fy - 8;
                setPt(36, reX - 8, reY); setPt(37, reX - 4, reY - 3); setPt(38, reX + 4, reY - 3); setPt(39, reX + 8, reY); setPt(40, reX + 4, reY + 3); setPt(41, reX - 4, reY + 3);
                setPt(42, leX - 8, leY); setPt(43, leX - 4, leY - 3); setPt(44, leX + 4, leY - 3); setPt(45, leX + 8, leY); setPt(46, leX + 4, leY + 3); setPt(47, leX - 4, leY + 3);

                const mx = fx, my = fy + 28;
                setPt(48, mx - 18, my); setPt(49, mx - 10, my - 5); setPt(50, mx - 4, my - 6); setPt(51, mx, my - 5); setPt(52, mx + 4, my - 6); setPt(53, mx + 10, my - 5); setPt(54, mx + 18, my);
                setPt(55, mx + 10, my + 6); setPt(56, mx + 4, my + 7); setPt(57, mx, my + 7); setPt(58, mx - 4, my + 7); setPt(59, mx - 10, my + 6);
                setPt(60, mx - 14, my); setPt(61, mx - 5, my - 2); setPt(62, mx, my - 2); setPt(63, mx + 5, my - 2); setPt(64, mx + 14, my);
                setPt(65, mx + 5, my + 2); setPt(66, mx, my + 2); setPt(67, mx - 5, my + 2);

                if (count === 70) { setPt(68, reX, reY); setPt(69, leX, leY); }
                p.face_keypoints_2d = pts;
            } else if (partType === 'foot') {
                const count = parseInt(options.footPts || "1");
                let pts = new Array((count === 1 ? 2 : 6) * 3).fill(0);

                let lax = (body && body[13 * 3 + 2] > 0) ? body[13 * 3] : tx(283);
                let lay = (body && body[13 * 3 + 2] > 0) ? body[13 * 3 + 1] : ty(934);
                let rax = (body && body[10 * 3 + 2] > 0) ? body[10 * 3] : tx(229);
                let ray = (body && body[10 * 3 + 2] > 0) ? body[10 * 3 + 1] : ty(934);

                if (count === 1) {
                    pts[0] = lax - 5 * scale; pts[1] = lay + 59 * scale; pts[2] = 0.9;
                    pts[3] = rax + 5 * scale; pts[4] = ray + 59 * scale; pts[5] = 0.9;
                } else {
                    pts[0] = lax - 16 * scale; pts[1] = lay + 62 * scale; pts[2] = 0.9;
                    pts[3] = lax + 6 * scale; pts[4] = lay + 56 * scale; pts[5] = 0.9;
                    pts[6] = lax - 7 * scale; pts[7] = lay + 12 * scale; pts[8] = 0.9;

                    pts[9] = rax + 16 * scale; pts[10] = ray + 62 * scale; pts[11] = 0.9;
                    pts[12] = rax - 6 * scale; pts[13] = ray + 56 * scale; pts[14] = 0.9;
                    pts[15] = rax + 7 * scale; pts[16] = ray + 12 * scale; pts[17] = 0.9;
                }
                p.foot_keypoints_2d = pts;
            }
        };

        container.querySelectorAll(".dt-del").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const pIdx = parseInt(btn.dataset.p);
                workingPose.people.splice(pIdx, 1);
                selSet.clear(); lockSet.clear(); calcBBox(); renderTree(); drawCanvas();
                saveHistory(); // 🔥 记录删除历史
            });
        });

        // 部位 3D 自定义按钮
        container.querySelectorAll(".dt-3d-custom-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const pIdx = parseInt(btn.dataset.p);
                const partName = btn.dataset.part;
                open3DCustomHandMode(pIdx, partName);
            });
        });

        // 部位删除按钮
        container.querySelectorAll(".dt-del-part").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const pIdx = parseInt(btn.dataset.p);
                const partName = btn.dataset.part;
                if (partName && partName !== 'pose_keypoints_2d' && workingPose.people[pIdx]) {
                    delete workingPose.people[pIdx][partName];
                    for (const id of Array.from(selSet)) {
                        if (id.startsWith(`${pIdx}|${partName}|`)) selSet.delete(id);
                    }
                    for (const id of Array.from(lockSet)) {
                        if (id.startsWith(`${pIdx}|${partName}|`)) lockSet.delete(id);
                    }
                    calcBBox(); renderTree(); drawCanvas();
                    saveHistory(); // 🔥 记录删除部位历史
                }
            });
        });

        // 添加部位按钮（打开小面板）
        container.querySelectorAll(".dt-add-part-btn").forEach(btn => {
            btn.addEventListener("click", (e) => {
                e.preventDefault(); e.stopPropagation();
                const pIdx = parseInt(btn.dataset.p);
                const p = workingPose.people[pIdx];
                if (!p) return;

                const existingPanel = container.querySelector(`.dt-add-part-panel[data-p="${pIdx}"]`);
                if (existingPanel) {
                    existingPanel.remove();
                    const pDiv = document.getElementById(`dt-p-${pIdx}`);
                    if (pDiv) pDiv.style.zIndex = "";
                    return;
                }
                container.querySelectorAll(".dt-add-part-panel").forEach(pnl => pnl.remove());
                container.querySelectorAll("details").forEach(d => d.style.zIndex = "");

                const panel = document.createElement("div");
                panel.className = "dt-add-part-panel";
                panel.dataset.p = pIdx;
                panel.style.cssText = "position: absolute; right: 10px; bottom: 100%; margin-bottom: 6px; z-index: 1000; background: #2d2d2d; border: 1px solid #666; border-radius: 6px; padding: 10px; box-shadow: 0 4px 14px rgba(0,0,0,0.7); min-width: 175px; display: flex; flex-direction: column; gap: 8px;";

                panel.innerHTML = `
                    <div style="font-size: 12px; font-weight: bold; color: #eee; border-bottom: 1px solid #444; padding-bottom: 5px; display:flex; justify-content:space-between; align-items:center;">
                        <span>${T("添加部位")} - ${T("人物 ")}${pIdx}</span>
                        <span class="dt-app-close" style="cursor:pointer; color:#aaa; font-size:14px; font-weight:normal;">✕</span>
                    </div>
                    <div style="display:flex; flex-direction:column; gap:8px; font-size:12px; color:#ccc;">
                        <label style="cursor:pointer; display:flex; align-items:center;">
                            <input type="checkbox" class="dt-app-hand" style="margin-right:6px; cursor:pointer;"> ${T("手部")}
                        </label>
                        <div style="display:flex; align-items:center; justify-content:space-between;">
                            <label style="cursor:pointer; display:flex; align-items:center;">
                                <input type="checkbox" class="dt-app-face" style="margin-right:6px; cursor:pointer;"> ${T("面部")}
                            </label>
                            <select class="dt-app-face-pts" style="background:#111; color:#fff; border:1px solid #555; padding:2px 4px; border-radius:3px; font-size:11px; cursor:pointer;">
                                <option value="68" selected>${T("68(无瞳孔)")}</option>
                                <option value="70">${T("70(有瞳孔)")}</option>
                            </select>
                        </div>
                        <div style="display:flex; align-items:center; justify-content:space-between;">
                            <label style="cursor:pointer; display:flex; align-items:center;">
                                <input type="checkbox" class="dt-app-foot" style="margin-right:6px; cursor:pointer;"> ${T("脚部")}
                            </label>
                            <select class="dt-app-foot-pts" style="background:#111; color:#fff; border:1px solid #555; padding:2px 4px; border-radius:3px; font-size:11px; cursor:pointer;">
                                <option value="1">${T("1点")}</option>
                                <option value="3" selected>${T("3点")}</option>
                            </select>
                        </div>
                    </div>
                    <button class="dt-app-apply" style="margin-top:4px; padding:6px 0; background:#4CAF50; color:#fff; border:none; border-radius:3px; cursor:pointer; font-weight:bold; font-size:12px; width:100%;">
                        ${T("覆盖/添加")}
                    </button>
                `;

                panel.addEventListener("click", (ev) => ev.stopPropagation());
                const closePanel = () => {
                    panel.remove();
                    const pDiv = document.getElementById(`dt-p-${pIdx}`);
                    if (pDiv) pDiv.style.zIndex = "";
                };
                panel.querySelector(".dt-app-close").onclick = closePanel;

                panel.querySelector(".dt-app-apply").onclick = () => {
                    const chkHand = panel.querySelector(".dt-app-hand").checked;
                    const chkFace = panel.querySelector(".dt-app-face").checked;
                    const facePts = panel.querySelector(".dt-app-face-pts").value;
                    const chkFoot = panel.querySelector(".dt-app-foot").checked;
                    const footPts = panel.querySelector(".dt-app-foot-pts").value;

                    if (chkHand) generatePartData(p, pIdx, 'hand');
                    if (chkFace) generatePartData(p, pIdx, 'face', { facePts });
                    if (chkFoot) generatePartData(p, pIdx, 'foot', { footPts });

                    closePanel();
                    calcBBox(); renderTree(); drawCanvas();
                    saveHistory(); // 🔥 记录添加/覆盖部位历史
                };

                const pDiv = document.getElementById(`dt-p-${pIdx}`);
                if (pDiv) {
                    pDiv.style.zIndex = "100";
                    pDiv.appendChild(panel);
                }
            });
        });
    };

    // 4. 重映射数学引擎 (🔥 修复历史数据污染崩溃)
    const calcMatrix = (cw, ch, iw, ih, mode, align) => {
        mode = mode || "自适应";
        align = align || "居中";
        iw = Math.max(1, iw); ih = Math.max(1, ih); // 防止除0错误

        let sx = 1, sy = 1;
        if (mode === "自适应") { let s = Math.min(cw / iw, ch / ih); sx = s; sy = s; }
        else if (mode === "拉伸") { sx = cw / iw; sy = ch / ih; }
        else if (mode === "裁切") { let s = Math.max(cw / iw, ch / ih); sx = s; sy = s; }
        else if (mode === "对齐高度") { let s = ch / ih; sx = s; sy = s; }
        else if (mode === "对齐宽度") { let s = cw / iw; sx = s; sy = s; }

        let rw = cw - (iw * sx), rh = ch - (ih * sy), ax = 0, ay = 0;
        if (align.includes("居中")) { ax = rw / 2; ay = rh / 2; }
        if (align.includes("左")) ax = 0; if (align.includes("右")) ax = rw;
        if (align.includes("上")) ay = 0; if (align.includes("下")) ay = rh;
        return { sx, sy, ax, ay };
    };

    // 5. 事件绑定：应用骨架重映射
    document.getElementById("dt-z-apply").onclick = () => {
        let cw = state.zoom.w, ch = state.zoom.h;
        let iw = workingPose.canvas_width || cw, ih = workingPose.canvas_height || ch;

        if (cw === iw && ch === ih && state.zoom.x === 0 && state.zoom.y === 0) return;

        let mat = calcMatrix(cw, ch, iw, ih, state.zoom.mode, state.zoom.align);
        let fx = mat.ax + state.zoom.x, fy = mat.ay + state.zoom.y;

        workingPose.people.forEach(p => {
            ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d'].forEach(k => {
                if (p[k]) {
                    for (let i = 0; i < p[k].length; i += 3) {
                        if (p[k][i + 2] > 0) {
                            p[k][i] = p[k][i] * mat.sx + fx; p[k][i + 1] = p[k][i + 1] * mat.sy + fy;
                        }
                    }
                }
            });
        });
        workingPose.canvas_width = cw; workingPose.canvas_height = ch;
        document.getElementById("dt-z-x").value = 0; document.getElementById("dt-z-y").value = 0;
        updateStateCallback(); drawCanvas(); renderTree();
        saveHistory(); // 🔥 记录映射历史
    };

    // 6. 事件绑定：复位
    document.getElementById("dt-z-reset").onclick = () => {
        workingPose = JSON.parse(JSON.stringify(backupPose));
        document.getElementById("dt-z-w").value = workingPose.canvas_width || 512;
        document.getElementById("dt-z-h").value = workingPose.canvas_height || 512;
        document.getElementById("dt-z-x").value = 0; document.getElementById("dt-z-y").value = 0;
        updateStateCallback(); drawCanvas(); renderTree();
        saveHistory(); // 🔥 记录复位历史
    };

    // 7. 事件绑定：自动对齐底图
    document.getElementById("dt-b-auto-apply").onclick = () => {
        const activeLayer = getActiveLayer();
        const img = (activeLayer && activeLayer.imgObject) ? activeLayer.imgObject : bgImgObject;
        if (!img) return;

        const mode = (activeLayer && activeLayer.auto_mode) ? activeLayer.auto_mode : state.bg.auto_mode;
        const align = (activeLayer && activeLayer.auto_align) ? activeLayer.auto_align : state.bg.auto_align;
        let mat = calcMatrix(state.zoom.w, state.zoom.h, img.naturalWidth, img.naturalHeight, mode, align);

        const newW = Math.round(img.naturalWidth * mat.sx);
        const newH = Math.round(img.naturalHeight * mat.sy);
        const newX = Math.round(mat.ax);
        const newY = Math.round(mat.ay);

        document.getElementById("dt-b-w").value = newW;
        document.getElementById("dt-b-h").value = newH;
        document.getElementById("dt-b-x").value = newX;
        document.getElementById("dt-b-y").value = newY;

        state.bg.w = newW;
        state.bg.h = newH;
        state.bg.x = newX;
        state.bg.y = newY;

        if (activeLayer) {
            activeLayer.w = newW;
            activeLayer.h = newH;
            activeLayer.x = newX;
            activeLayer.y = newY;
        }

        updateStateCallback();
        drawCanvas();
    };

    // 8. 事件绑定：加载底图 (🔥 支持单图、批次与序列多图层加载，统一复用节点前端通信引擎)
    document.getElementById("dt-b-load").onclick = async () => {
        const btn = document.getElementById("dt-b-load");
        if (!btn || btn.disabled) return;
        btn.innerText = T("获取中...");
        btn.disabled = true;
        const getUrl = (path) => window.location.pathname.replace(/\/$/, '') + path;

        const resetLoadBtn = (labelText, delayMs = 0) => {
            const curBtn = document.getElementById("dt-b-load");
            if (!curBtn) return;
            if (delayMs > 0) {
                curBtn.innerText = labelText;
                setTimeout(() => {
                    const delayedBtn = document.getElementById("dt-b-load");
                    if (delayedBtn) {
                        delayedBtn.innerText = T("加载背景底图");
                        delayedBtn.disabled = false;
                    }
                }, delayMs);
            } else {
                curBtn.innerText = labelText || T("加载背景底图");
                curBtn.disabled = false;
            }
        };

        const processImages = async (imgList) => {
            if (!Array.isArray(imgList)) imgList = [imgList];
            const cleanList = imgList.filter(Boolean);
            if (cleanList.length === 0) {
                resetLoadBtn(T("未连图或失败"), 2000);
                return;
            }

            const existingCount = Array.isArray(state.bg_layers) ? state.bg_layers.length : 0;
            const loadPromises = cleanList.map((imgItem, idx) => {
                const filename = typeof imgItem === 'string' ? imgItem : imgItem.filename;
                const rawType = (typeof imgItem === 'object' && imgItem.type) ? imgItem.type : 'temp';
                const rawSub = (typeof imgItem === 'object' && imgItem.subfolder) ? imgItem.subfolder : '';
                const imgType = encodeURIComponent(rawType);
                const subfolder = rawSub ? `&subfolder=${encodeURIComponent(rawSub)}` : '';
                return new Promise((resolve) => {
                    const imgObj = new Image();
                    imgObj.onload = () => {
                        const mat = calcMatrix(state.zoom.w, state.zoom.h, imgObj.naturalWidth, imgObj.naturalHeight, "自适应", "居中");
                        resolve({
                            id: `layer_${Date.now()}_${existingCount + idx}`,
                            filename: filename,
                            filetype: rawType,
                            subfolder: rawSub,
                            name: `${T("图")}${existingCount + idx + 1}`,
                            imgObject: imgObj,
                            visible: true,
                            opacity: 1.0,
                            w: Math.round(imgObj.naturalWidth * mat.sx),
                            h: Math.round(imgObj.naturalHeight * mat.sy),
                            x: Math.round(mat.ax),
                            y: Math.round(mat.ay),
                            auto_mode: "自适应",
                            auto_align: "居中"
                        });
                    };
                    imgObj.onerror = () => resolve(null);
                    imgObj.src = getUrl(`/view?filename=${encodeURIComponent(filename)}&type=${imgType}${subfolder}&t=${Date.now()}`);
                });
            });

            const loaded = (await Promise.all(loadPromises)).filter(Boolean);
            if (loaded.length > 0) {
                state.bg_layers = Array.isArray(state.bg_layers) ? state.bg_layers : [];
                const firstNewIdx = state.bg_layers.length;
                state.bg_layers.push(...loaded);
                state.active_bg_layer_idx = firstNewIdx;
                node.properties.bg_image_paths = state.bg_layers.map(l => l.filename).filter(Boolean);
                node.properties.bg_image_path = node.properties.bg_image_paths[0] || null;
                bgImgObject = state.bg_layers[state.active_bg_layer_idx].imgObject;

                if (!modalContainer || document.body.contains(modalContainer)) {
                    syncActiveLayerToUI();
                    renderLayerList();
                    drawCanvas();
                    if (updateStateCallback) updateStateCallback();
                }
                resetLoadBtn(T("加载背景底图"), 0);
            } else {
                resetLoadBtn(T("图片加载失败"), 2000);
            }
        };

        try {
            if (typeof node.triggerPoseEditorAction !== "function") {
                throw new Error("节点通信方法未就绪");
            }
            const result = await node.triggerPoseEditorAction("BACKGROUND");
            if (result && result.has_data && Array.isArray(result.background_image) && result.background_image.length > 0) {
                await processImages(result.background_image);
            } else {
                resetLoadBtn(T("未连图或失败"), 2000);
            }
        } catch (e) {
            console.error("[UniversalPoseEditor] 加载背景底图失败:", e);
            resetLoadBtn(T("未连图或失败"), 2000);
        }
    };

    // 双向同步滑块与数值框
    const setupSync = (sliderId, numId) => {
        const slider = document.getElementById(sliderId);
        const num = document.getElementById(numId);
        slider.addEventListener('input', (e) => {
            num.value = e.target.value;
            if (sliderId === "dt-b-op-slider") {
                const activeLayer = getActiveLayer();
                if (activeLayer) activeLayer.opacity = parseFloat(e.target.value);
                state.bg.opacity = parseFloat(e.target.value);
            } else if (sliderId === "dt-bg-global-op-slider") {
                state.bg.global_opacity = parseFloat(e.target.value);
            }
            updateStateCallback();
            drawCanvas();
        });
        num.addEventListener('input', (e) => {
            slider.value = e.target.value;
            if (numId === "dt-b-op-num") {
                const activeLayer = getActiveLayer();
                if (activeLayer) activeLayer.opacity = parseFloat(e.target.value);
                state.bg.opacity = parseFloat(e.target.value);
            } else if (numId === "dt-bg-global-op-num") {
                state.bg.global_opacity = parseFloat(e.target.value);
            }
            updateStateCallback();
            drawCanvas();
        });
    };
    setupSync("dt-ui-pts-slider", "dt-ui-pts-num");
    setupSync("dt-ui-thresh-slider", "dt-ui-thresh-num");
    setupSync("dt-b-op-slider", "dt-b-op-num");
    setupSync("dt-bg-global-op-slider", "dt-bg-global-op-num");
    setupSync("dt-ui-pose-op-slider", "dt-ui-pose-op-num");

    // 单独绑定需要立刻触发绘制的输入框与脚部复选框
    document.getElementById("dt-b-w").addEventListener("input", (e) => {
        const activeLayer = getActiveLayer();
        const val = parseFloat(e.target.value) || 0;
        if (activeLayer) activeLayer.w = val;
        state.bg.w = val;
        updateStateCallback();
        drawCanvas();
    });
    document.getElementById("dt-b-h").addEventListener("input", (e) => {
        const activeLayer = getActiveLayer();
        const val = parseFloat(e.target.value) || 0;
        if (activeLayer) activeLayer.h = val;
        state.bg.h = val;
        updateStateCallback();
        drawCanvas();
    });
    document.getElementById("dt-b-x").addEventListener("input", (e) => {
        const activeLayer = getActiveLayer();
        const val = parseFloat(e.target.value) || 0;
        if (activeLayer) activeLayer.x = val;
        state.bg.x = val;
        updateStateCallback();
        drawCanvas();
    });
    document.getElementById("dt-b-y").addEventListener("input", (e) => {
        const activeLayer = getActiveLayer();
        const val = parseFloat(e.target.value) || 0;
        if (activeLayer) activeLayer.y = val;
        state.bg.y = val;
        updateStateCallback();
        drawCanvas();
    });
    document.getElementById("dt-b-auto-mode").addEventListener("change", (e) => {
        const activeLayer = getActiveLayer();
        if (activeLayer) activeLayer.auto_mode = e.target.value;
        state.bg.auto_mode = e.target.value;
        updateStateCallback();
    });
    document.getElementById("dt-b-auto-align").addEventListener("change", (e) => {
        const activeLayer = getActiveLayer();
        if (activeLayer) activeLayer.auto_align = e.target.value;
        state.bg.auto_align = e.target.value;
        updateStateCallback();
    });
    document.getElementById("dt-ui-conn-feet").addEventListener("change", drawCanvas);

    // ================= 🌟 核心：拖拽外部图片至模态框与画布的全局拦截与监听 =================
    const setBgHighlight = (active) => {
        const bgBox = document.getElementById("dt-bg-layer-panel-box");
        const listEl = document.getElementById("dt-layer-list");
        if (bgBox) {
            if (active) {
                bgBox.style.borderColor = "#2196F3";
                bgBox.style.boxShadow = "0 0 14px rgba(33, 150, 243, 0.7), inset 0 0 10px rgba(33, 150, 243, 0.25)";
                if (listEl) listEl.style.background = "#142230";
            } else {
                bgBox.style.borderColor = "#444";
                bgBox.style.boxShadow = "none";
                if (listEl) listEl.style.background = "#181818";
            }
        }
    };

    const isFileDragEvent = (e) => {
        if (!e.dataTransfer) return false;
        if (e.dataTransfer.types) {
            const types = Array.from(e.dataTransfer.types);
            return types.some(t => t.toLowerCase() === "files" || t === "application/x-moz-file");
        }
        return e.dataTransfer.files && e.dataTransfer.files.length > 0;
    };

    const handleDropFiles = (e) => {
        e.preventDefault();
        e.stopPropagation();
        setBgHighlight(false);
        const cwEl = document.getElementById("dt-canvas-wrapper");
        if (cwEl) cwEl.style.boxShadow = "none";
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleExternalImageFiles(e.dataTransfer.files);
        }
    };

    // 全模态框范围的拖拽交互 (涵盖所有子面板与内部区域)
    if (modalContainer) {
        modalContainer.addEventListener("dragenter", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                setBgHighlight(true);
            }
        });

        modalContainer.addEventListener("dragover", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                setBgHighlight(true);
            }
        });

        modalContainer.addEventListener("dragleave", (e) => {
            // 只有当鼠标光标真正离开整个模态框范围时才解除高亮
            if (!e.relatedTarget || !modalContainer.contains(e.relatedTarget)) {
                setBgHighlight(false);
                const cwEl = document.getElementById("dt-canvas-wrapper");
                if (cwEl) cwEl.style.boxShadow = "none";
            }
        });

        modalContainer.addEventListener("drop", handleDropFiles);
    }

    const canvasWrapperEl = document.getElementById("dt-canvas-wrapper");
    if (canvasWrapperEl) {
        canvasWrapperEl.addEventListener("dragenter", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                canvasWrapperEl.style.boxShadow = "inset 0 0 0 2px #2196F3";
                setBgHighlight(true);
            }
        });

        canvasWrapperEl.addEventListener("dragover", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                canvasWrapperEl.style.boxShadow = "inset 0 0 0 2px #2196F3";
                setBgHighlight(true);
            }
        });

        canvasWrapperEl.addEventListener("dragleave", (e) => {
            if (!e.relatedTarget || !canvasWrapperEl.contains(e.relatedTarget)) {
                canvasWrapperEl.style.boxShadow = "none";
            }
        });

        canvasWrapperEl.addEventListener("drop", handleDropFiles);
    }

    const layerListEl = document.getElementById("dt-layer-list");
    if (layerListEl) {
        layerListEl.addEventListener("dragenter", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                setBgHighlight(true);
            }
        });

        layerListEl.addEventListener("dragover", (e) => {
            if (isFileDragEvent(e)) {
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
                setBgHighlight(true);
            }
        });

        layerListEl.addEventListener("drop", handleDropFiles);
    }

    // 绑定 window 顶层事件，解决刚刷新页面后浏览器全局拖拽被外部拦截或计数错乱导致的偶发失效问题
    const onWindowGlobalDragOver = (e) => {
        if (!document.getElementById("dt-pose-editor-modal")) {
            window.removeEventListener("dragover", onWindowGlobalDragOver);
            window.removeEventListener("drop", onWindowGlobalDrop);
            return;
        }
        if (isFileDragEvent(e)) {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
            setBgHighlight(true);
        }
    };

    const onWindowGlobalDrop = (e) => {
        if (!document.getElementById("dt-pose-editor-modal")) {
            window.removeEventListener("dragover", onWindowGlobalDragOver);
            window.removeEventListener("drop", onWindowGlobalDrop);
            return;
        }
        if (isFileDragEvent(e)) {
            handleDropFiles(e);
        }
    };

    window.addEventListener("dragover", onWindowGlobalDragOver);
    window.addEventListener("drop", onWindowGlobalDrop);

    // ================= 🌟 核心：Canvas 鼠标与滚轮物理交互引擎 =================
    const getWPos = (e) => {
        const rect = cvs.getBoundingClientRect();
        const xOnCanvas = e.clientX - rect.left;
        const yOnCanvas = e.clientY - rect.top;
        return { x: (xOnCanvas - v_x) / v_scale, y: (yOnCanvas - v_y) / v_scale, cx: xOnCanvas, cy: yOnCanvas };
    };

    const isPointInRotatedBox = (px, py, box) => {
        if (!box) return false;
        const cos = Math.cos(bboxAngle);
        const sin = Math.sin(bboxAngle);
        const dx = px - box.cx;
        const dy = py - box.cy;
        const lx = dx * cos + dy * sin;
        const ly = -dx * sin + dy * cos;
        return Math.abs(lx) <= box.w / 2 && Math.abs(ly) <= box.h / 2;
    };

    // 🔥 右键隐藏快捷功能 (多选域/单点隐身)
    cvs.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        // 3D 自定义模式下禁用右键点位隐藏与选择
        if (custom3dState && custom3dState.active) return;

        const { x: wx, y: wy } = getWPos(e);
        let changed = false;

        // 1. 命中多选边界框
        if (outerBbox && isPointInRotatedBox(wx, wy, outerBbox)) {
            selSet.forEach(id => {
                const [p, arr, i] = id.split('|');
                let sc = workingPose.people[p][arr][i * 3 + 2];
                if (sc > 0) { workingPose.people[p][arr][i * 3 + 2] = -sc; changed = true; }
            });
            selSet.clear(); // 隐藏后清空选中，消除边界框
        } else {
            // 2. 命中单个点 (最小距离竞优算法，去除冗余缓冲，完全贴合视觉尺寸)
            let hitId = null;
            let minHitDist = Infinity;
            let hitRadius = state.ui.point_size;

            for (let pIdx = 0; pIdx < workingPose.people.length; pIdx++) {
                const p = workingPose.people[pIdx];
                for (let arr of ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d']) {
                    if (!p[arr]) continue;
                    for (let i = 0; i < p[arr].length / 3; i++) {
                        const score = p[arr][i * 3 + 2], id = `${pIdx}|${arr}|${i}`;
                        if (score <= 0 || (score < state.ui.threshold && !selSet.has(id))) continue;

                        const dist = Math.hypot(p[arr][i * 3] - wx, p[arr][i * 3 + 1] - wy);
                        // 如果在视觉圆圈内，且比之前找到的点更接近鼠标中心，则更新目标
                        if (dist <= hitRadius && dist < minHitDist) {
                            minHitDist = dist;
                            hitId = id;
                        }
                    }
                }
            }
            if (hitId) {
                const [p, arr, i] = hitId.split('|');
                const score = workingPose.people[p][arr][i * 3 + 2];
                workingPose.people[p][arr][i * 3 + 2] = -score;
                selSet.delete(hitId);
                changed = true;
            }
        }
        if (changed) { saveHistory(); calcBBox(); drawCanvas(); renderTree(); }
    });

    cvs.addEventListener("wheel", (e) => {
        e.preventDefault();
        const { x: wx, y: wy } = getWPos(e);
        const delta = -e.deltaY * 0.001;
        // 取消放大的 20 倍限制，保留极小的 0.0001 底线防止除零溢出崩溃
        const new_scale = Math.max(0.0001, v_scale * Math.exp(delta));
        v_x += wx * (v_scale - new_scale);
        v_y += wy * (v_scale - new_scale);
        v_scale = new_scale;
        drawCanvas();
    });

    // 计算二维点到线段的最短欧氏距离
    const distToSegment = (px, py, x1, y1, x2, y2) => {
        const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
        if (l2 === 0) return Math.hypot(px - x1, py - y1);
        let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
    };

    // 检测鼠标是否靠近 3D 手部的 2D 投影点或骨骼连线投影
    const isNear3DHand = (wx, wy, maxDist) => {
        if (!custom3dState || !custom3dState.active || !custom3dState.projectedPts || custom3dState.projectedPts.length !== 21) {
            return false;
        }
        const pts = custom3dState.projectedPts;
        const r = maxDist !== undefined ? maxDist : Math.max(16 / v_scale, 16);

        // 1. 检测与 21 个 2D 投影节点的距离
        for (let i = 0; i < pts.length; i++) {
            const pt = pts[i];
            if (pt && Math.hypot(wx - pt.x, wy - pt.y) <= r) {
                return true;
            }
        }

        // 2. 检测与手部骨骼连线投影的距离
        for (let i = 0; i < hand_edges.length; i++) {
            const [idx1, idx2] = hand_edges[i];
            const p1 = pts[idx1];
            const p2 = pts[idx2];
            if (p1 && p2) {
                const d = distToSegment(wx, wy, p1.x, p1.y, p2.x, p2.y);
                if (d <= r) {
                    return true;
                }
            }
        }

        return false;
    };

    cvs.addEventListener("mousedown", (e) => {
        const { x: wx, y: wy } = getWPos(e);
        lastMx = e.clientX; lastMy = e.clientY;
        startMx = wx; startMy = wy;
        isDragging = true;
        window._dt_pts_moved = false;

        if (e.button === 1 || e.buttons === 4) { dragType = 'pan'; return; }
        if (state.bg.drag_mode) { dragType = 'bg'; return; }

        // 3D 模式下仅允许拖拽相机拍摄中心 (十字点位) 或手部整体 2D 投影，禁用所有其他点位/框选交互
        if (custom3dState && custom3dState.active) {
            const cw = workingPose.canvas_width || 512;
            const ch = workingPose.canvas_height || 512;
            const cx = custom3dState.camCenterX !== undefined ? custom3dState.camCenterX : (cw / 2);
            const cy = custom3dState.camCenterY !== undefined ? custom3dState.camCenterY : (ch / 2);
            const hitR = Math.max(16 / v_scale, 16);
            if (Math.hypot(wx - cx, wy - cy) <= hitR) {
                dragType = 'camCenter';
                return;
            }
            if (isNear3DHand(wx, wy, hitR)) {
                dragType = 'hand3dRoot';
                return;
            }
            // 其余空白区域或点位不触发任何常规拖动或多选框选
            return;
        }

        const pivotHitRadius = 14 / v_scale;
        const pointHitRadius = state.ui.point_size;

        // 1. 命中测试：锚点 (Pivot)
        if (pivot && Math.hypot(pivot.x - wx, pivot.y - wy) <= pivotHitRadius) {
            dragType = 'pivot'; return;
        }

        // 2. 命中测试：8 个控制柄 (Handles)
        if (outerBbox && innerBbox) {
            const ob = outerBbox, ib = innerBbox, hr = 12 / v_scale;
            const w = ob.w, h = ob.h;
            const iw = ib.w, ih = ib.h;

            const localHandles = [
                { id: 'nw', lx: -w / 2, ly: -h / 2, lax: iw / 2, lay: ih / 2 },
                { id: 'n', lx: 0, ly: -h / 2, lax: 0, lay: ih / 2 },
                { id: 'ne', lx: w / 2, ly: -h / 2, lax: -iw / 2, lay: ih / 2 },
                { id: 'w', lx: -w / 2, ly: 0, lax: iw / 2, lay: 0 },
                { id: 'e', lx: w / 2, ly: 0, lax: -iw / 2, lay: 0 },
                { id: 'sw', lx: -w / 2, ly: h / 2, lax: iw / 2, lay: -ih / 2 },
                { id: 's', lx: 0, ly: h / 2, lax: 0, lay: -ih / 2 },
                { id: 'se', lx: w / 2, ly: h / 2, lax: -iw / 2, lay: -ih / 2 }
            ];

            const cos = Math.cos(bboxAngle);
            const sin = Math.sin(bboxAngle);

            let clickedH = null;
            for (let hSpec of localHandles) {
                const hx = ob.cx + hSpec.lx * cos - hSpec.ly * sin;
                const hy = ob.cy + hSpec.lx * sin + hSpec.ly * cos;
                if (Math.abs(wx - hx) <= hr && Math.abs(wy - hy) <= hr) {
                    clickedH = hSpec;
                    break;
                }
            }

            if (clickedH) {
                dragType = 'handle'; activeHandle = clickedH.id;
                const anchorX = ib.cx + clickedH.lax * cos - clickedH.lay * sin;
                const anchorY = ib.cy + clickedH.lax * sin + clickedH.lay * cos;
                transformAnchor = { x: anchorX, y: anchorY };

                // 锚点(Pivot)在起始 OBB 局部坐标系中的相对位置
                const dx = pivot.x - ib.cx;
                const dy = pivot.y - ib.cy;
                const lx_pivot = dx * cos + dy * sin;
                const ly_pivot = -dx * sin + dy * cos;
                pivotRelativeX = ib.w === 0 ? 0.5 : (lx_pivot + ib.w / 2) / ib.w;
                pivotRelativeY = ib.h === 0 ? 0.5 : (ly_pivot + ib.h / 2) / ib.h;

                createSnapshot();
                startBboxAngle = bboxAngle;
                startBboxCenter = { x: ib.cx, y: ib.cy };
                startBboxWidth = ib.w;
                startBboxHeight = ib.h;
                startPivot = { x: pivot.x, y: pivot.y };
                startBboxScaleX = bboxScaleX;
                startBboxScaleY = bboxScaleY;
                return;
            }

            // 3. 命中测试：旋转触发区 (四个角点向外 30 像素)
            const rotDist = 30 / v_scale;
            const corners = [
                { lx: -w / 2, ly: -h / 2 },
                { lx: w / 2, ly: -h / 2 },
                { lx: -w / 2, ly: h / 2 },
                { lx: w / 2, ly: h / 2 }
            ];
            let hitRotate = false;
            for (let c of corners) {
                const cx_world = ob.cx + c.lx * cos - c.ly * sin;
                const cy_world = ob.cy + c.lx * sin + c.ly * cos;
                if (Math.hypot(wx - cx_world, wy - cy_world) < rotDist) {
                    hitRotate = true;
                    break;
                }
            }
            if (hitRotate) {
                dragType = 'rotate';
                startAngle = Math.atan2(wy - pivot.y, wx - pivot.x);
                createSnapshot();
                startBboxAngle = bboxAngle;
                startBboxCenter = { x: ib.cx, y: ib.cy };
                startBboxWidth = ib.w;
                startBboxHeight = ib.h;
                startPivot = { x: pivot.x, y: pivot.y };
                startBboxScaleX = bboxScaleX;
                startBboxScaleY = bboxScaleY;
                return;
            }
        }

        // 4. 命中测试：具体点位
        let hitId = null; let minHitDist = Infinity;
        for (let pIdx = 0; pIdx < workingPose.people.length; pIdx++) {
            for (let arr of ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d']) {
                if (!workingPose.people[pIdx][arr]) continue;
                for (let i = 0; i < workingPose.people[pIdx][arr].length / 3; i++) {
                    const score = workingPose.people[pIdx][arr][i * 3 + 2], id = `${pIdx}|${arr}|${i}`;
                    if (score <= 0 || (score < state.ui.threshold && !selSet.has(id))) continue;
                    const dist = Math.hypot(workingPose.people[pIdx][arr][i * 3] - wx, workingPose.people[pIdx][arr][i * 3 + 1] - wy);
                    if (dist <= pointHitRadius && dist < minHitDist) { minHitDist = dist; hitId = id; }
                }
            }
        }

        if (hitId) {
            if (e.altKey) {
                if (selSet.has(hitId)) { selSet.delete(hitId); dragType = null; }
            } else if (e.shiftKey) {
                selSet.add(hitId); dragType = 'points';
            } else {
                if (!selSet.has(hitId)) { selSet.clear(); selSet.add(hitId); }
                dragType = 'points';
            }
            calcBBox(); drawCanvas(); renderTree(); return;
        }

        // 5. 命中边界框内部 (整体拖拽)
        if (outerBbox && isPointInRotatedBox(wx, wy, outerBbox)) {
            dragType = 'points';
            startBboxAngle = bboxAngle;
            startBboxCenter = { x: innerBbox.cx, y: innerBbox.cy };
            startBboxWidth = innerBbox.w;
            startBboxHeight = innerBbox.h;
            startPivot = { x: pivot.x, y: pivot.y };
            startBboxScaleX = bboxScaleX;
            startBboxScaleY = bboxScaleY;
            return;
        }

        // 6. 空白处框选
        dragType = 'marquee';
        marqueeMode = e.altKey ? 'sub' : (e.shiftKey ? 'add' : 'new');
        if (marqueeMode === 'new') selSet.clear();
        calcBBox(); marqueeStart = { x: wx, y: wy }; marqueeEnd = { x: wx, y: wy };
        drawCanvas(); renderTree();
    });

    // 🌟 SVG 数据驱动：纯代码生成四向弯曲旋转箭头光标
    const getRotCursor = (deg) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' style='transform:rotate(${deg}deg); filter:drop-shadow(0px 0px 2px black);'%3E%3Cpath d='M4.93 4.93A10 10 0 0 1 19.07 19.07 M19.07 19.07A10 10 0 0 1 4.93 4.93 M4.93 4.93L9 5 M4.93 4.93L5 9 M19.07 19.07L15 19 M19.07 19.07L19 15'/%3E%3C/svg>") 12 12, crosshair`;

    // 根据包围盒旋转角度计算八个手柄的最优标准拉伸光标
    const getResizingCursor = (handleId, angleRad) => {
        const baseAngles = {
            'e': 0,
            'se': 45,
            's': 90,
            'sw': 135,
            'w': 180,
            'nw': 225,
            'n': 270,
            'ne': 315
        };
        const baseAngle = baseAngles[handleId] || 0;
        const angleDeg = (angleRad * 180 / Math.PI) + baseAngle;
        let normalizedAngle = ((angleDeg % 180) + 180) % 180;

        if (normalizedAngle >= 22.5 && normalizedAngle < 67.5) {
            return 'nwse-resize';
        } else if (normalizedAngle >= 67.5 && normalizedAngle < 112.5) {
            return 'ns-resize';
        } else if (normalizedAngle >= 112.5 && normalizedAngle < 157.5) {
            return 'nesw-resize';
        } else {
            return 'ew-resize';
        }
    };

    cvs.addEventListener("mousemove", (e) => {
        const { x: wx, y: wy } = getWPos(e);

        // 非拖拽悬停状态下的光标智能感应
        if (!isDragging) {
            // 3D 自定义模式下的专属光标感应：仅响应拍摄中心和手部
            if (custom3dState && custom3dState.active) {
                let hoverCursor = 'default';
                const cw = workingPose.canvas_width || 512;
                const ch = workingPose.canvas_height || 512;
                const cx = custom3dState.camCenterX !== undefined ? custom3dState.camCenterX : (cw / 2);
                const cy = custom3dState.camCenterY !== undefined ? custom3dState.camCenterY : (ch / 2);
                if (Math.hypot(wx - cx, wy - cy) <= Math.max(16 / v_scale, 16)) {
                    hoverCursor = 'grab';
                } else if (isNear3DHand(wx, wy)) {
                    hoverCursor = 'grab';
                }
                cvs.style.cursor = hoverCursor;
                return;
            }

            const checkHitPoint = (wx, wy) => {
                let hitRadius = Math.max(10 / v_scale, state.ui.point_size);
                for (let pIdx = 0; pIdx < workingPose.people.length; pIdx++) {
                    const p = workingPose.people[pIdx];
                    for (let arr of ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d']) {
                        if (!p[arr]) continue;
                        for (let i = 0; i < p[arr].length / 3; i++) {
                            const score = p[arr][i * 3 + 2];
                            if (score <= 0 || (score < state.ui.threshold && !selSet.has(`${pIdx}|${arr}|${i}`))) continue;
                            if (Math.hypot(p[arr][i * 3] - wx, p[arr][i * 3 + 1] - wy) <= hitRadius) return true;
                        }
                    }
                }
                return false;
            };

            let hoverCursor = 'default';
            if (state.bg.drag_mode) {
                hoverCursor = 'move';
            } else if (outerBbox && innerBbox && pivot) {
                // 🔥 hr 控制悬停感应半径(现为12)，rotDist 控制旋转感应半径(现为30)
                const ob = outerBbox, hr = 12 / v_scale, rotDist = 30 / v_scale;
                const w = ob.w, h = ob.h;

                const localHandles = [
                    { id: 'nw', lx: -w / 2, ly: -h / 2, cur: getResizingCursor('nw', bboxAngle) },
                    { id: 'n', lx: 0, ly: -h / 2, cur: getResizingCursor('n', bboxAngle) },
                    { id: 'ne', lx: w / 2, ly: -h / 2, cur: getResizingCursor('ne', bboxAngle) },
                    { id: 'w', lx: -w / 2, ly: 0, cur: getResizingCursor('w', bboxAngle) },
                    { id: 'e', lx: w / 2, ly: 0, cur: getResizingCursor('e', bboxAngle) },
                    { id: 'sw', lx: -w / 2, ly: h / 2, cur: getResizingCursor('sw', bboxAngle) },
                    { id: 's', lx: 0, ly: h / 2, cur: getResizingCursor('s', bboxAngle) },
                    { id: 'se', lx: w / 2, ly: h / 2, cur: getResizingCursor('se', bboxAngle) }
                ];

                const cos = Math.cos(bboxAngle);
                const sin = Math.sin(bboxAngle);

                let hitH = false;
                for (let hSpec of localHandles) {
                    const hx = ob.cx + hSpec.lx * cos - hSpec.ly * sin;
                    const hy = ob.cy + hSpec.lx * sin + hSpec.ly * cos;
                    if (Math.abs(wx - hx) <= hr && Math.abs(wy - hy) <= hr) {
                        hoverCursor = hSpec.cur;
                        hitH = true;
                        break;
                    }
                }

                if (!hitH) {
                    if (Math.hypot(pivot.x - wx, pivot.y - wy) <= hr + (5 / v_scale)) {
                        hoverCursor = 'move';
                    } else if (checkHitPoint(wx, wy)) {
                        hoverCursor = 'pointer';
                    } else {
                        // 对 4 个旋转角点进行旋转范围感应
                        const corners = [
                            { lx: -w / 2, ly: -h / 2, deg: -45 },
                            { lx: w / 2, ly: -h / 2, deg: 45 },
                            { lx: -w / 2, ly: h / 2, deg: -135 },
                            { lx: w / 2, ly: h / 2, deg: 135 }
                        ];
                        let hitRot = false;
                        for (let c of corners) {
                            const cx_world = ob.cx + c.lx * cos - c.ly * sin;
                            const cy_world = ob.cy + c.lx * sin + c.ly * cos;
                            if (Math.hypot(wx - cx_world, wy - cy_world) < rotDist) {
                                const totalDeg = Math.round(c.deg + bboxAngle * (180 / Math.PI));
                                hoverCursor = getRotCursor(totalDeg);
                                hitRot = true;
                                break;
                            }
                        }

                        if (!hitRot) {
                            if (isPointInRotatedBox(wx, wy, ob)) {
                                hoverCursor = 'grab';
                            }
                        }
                    }
                }
            } else {
                if (checkHitPoint(wx, wy)) hoverCursor = 'pointer';
            }
            cvs.style.cursor = hoverCursor;
            return; // 非拖拽状态到此为止
        }

        const rect = cvs.getBoundingClientRect();
        const dxCanvas = (e.clientX - lastMx);
        const dyCanvas = (e.clientY - lastMy);
        lastMx = e.clientX; lastMy = e.clientY;

        if (dragType === 'pan') {
            v_x += dxCanvas; v_y += dyCanvas; drawCanvas();
            cvs.style.cursor = 'grabbing';
        } else if (dragType === 'camCenter') {
            custom3dState.camCenterX = wx;
            custom3dState.camCenterY = wy;
            update3DHandProjection();
            update3DCenterInputs();
            drawCanvas();
            cvs.style.cursor = 'grabbing';
        } else if (dragType === 'hand3dRoot') {
            const dxWorld = dxCanvas / v_scale;
            const dyWorld = dyCanvas / v_scale;
            if (custom3dState.root2d) {
                custom3dState.root2d.x += dxWorld;
                custom3dState.root2d.y += dyWorld;
                update3DHandProjection();
                update3DHandPosInputs();
                drawCanvas();
            }
            cvs.style.cursor = 'grabbing';
        } else if (dragType === 'bg') {
            const activeLayer = getActiveLayer();
            const dx = dxCanvas / v_scale;
            const dy = dyCanvas / v_scale;
            if (activeLayer) {
                activeLayer.x = (activeLayer.x || 0) + dx;
                activeLayer.y = (activeLayer.y || 0) + dy;
                state.bg.x = activeLayer.x;
                state.bg.y = activeLayer.y;
            } else {
                state.bg.x += dx;
                state.bg.y += dy;
            }
            document.getElementById("dt-b-x").value = Math.round(state.bg.x);
            document.getElementById("dt-b-y").value = Math.round(state.bg.y);
            updateStateCallback(); drawCanvas();
            cvs.style.cursor = 'move';
        } else if (dragType === 'pivot') {
            window._dt_pts_moved = true;
            pivot.x = wx; pivot.y = wy;
            // Shift 吸附逻辑
            if (e.shiftKey && innerBbox) {
                const ib = innerBbox;
                const iw = ib.w, ih = ib.h;
                const localTargets = [
                    { lx: -iw / 2, ly: -ih / 2 }, { lx: iw / 2, ly: -ih / 2 },
                    { lx: -iw / 2, ly: ih / 2 }, { lx: iw / 2, ly: ih / 2 },
                    { lx: 0, ly: -ih / 2 }, { lx: 0, ly: ih / 2 },
                    { lx: -iw / 2, ly: 0 }, { lx: iw / 2, ly: 0 },
                    { lx: 0, ly: 0 }
                ];
                const cos = Math.cos(bboxAngle);
                const sin = Math.sin(bboxAngle);
                let snapTargets = localTargets.map(t => ({
                    x: ib.cx + t.lx * cos - t.ly * sin,
                    y: ib.cy + t.lx * sin + t.ly * cos
                }));
                workingPose.people.forEach(p => {
                    ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d'].forEach(arr => {
                        if (!p[arr]) return;
                        for (let i = 0; i < p[arr].length / 3; i++) { if (p[arr][i * 3 + 2] > 0) snapTargets.push({ x: p[arr][i * 3], y: p[arr][i * 3 + 1] }); }
                    });
                });
                let closest = null, minDist = 20 / v_scale;
                snapTargets.forEach(t => { const d = Math.hypot(t.x - wx, t.y - wy); if (d < minDist) { minDist = d; closest = t; } });
                if (closest) { pivot.x = closest.x; pivot.y = closest.y; }
            }
            updateFloatPanelUI(); drawCanvas();
            cvs.style.cursor = 'move';
        } else if (dragType === 'handle') {
            window._dt_pts_moved = true;
            let sx = 1, sy = 1;

            const cos0 = Math.cos(startBboxAngle);
            const sin0 = Math.sin(startBboxAngle);

            const dx_start = startMx - transformAnchor.x;
            const dy_start = startMy - transformAnchor.y;
            const w0 = dx_start * cos0 + dy_start * sin0;
            const h0 = -dx_start * sin0 + dy_start * cos0;

            const dx_curr = wx - transformAnchor.x;
            const dy_curr = wy - transformAnchor.y;
            const w_curr = dx_curr * cos0 + dy_curr * sin0;
            const h_curr = -dx_curr * sin0 + dy_curr * cos0;

            if (activeHandle.includes('w') || activeHandle.includes('e')) {
                sx = (w0 === 0) ? 1 : w_curr / w0;
                sx = Math.max(0.001, sx);
            }
            if (activeHandle.includes('n') || activeHandle.includes('s')) {
                sy = (h0 === 0) ? 1 : h_curr / h0;
                sy = Math.max(0.001, sy);
            }

            // 统一缩放逻辑：默认直接拖拽手柄为自由拉伸，按住 Shift 统一为保持比例缩放
            if (activeHandle.length === 2) {
                // 角点手柄 (nw, ne, sw, se)：默认自由拉伸，按住 Shift 保持比例
                if (e.shiftKey) {
                    const uniformScale = (sx + sy) / 2;
                    sx = Math.max(0.001, uniformScale);
                    sy = Math.max(0.001, uniformScale);
                }
            } else if (activeHandle.length === 1) {
                // 边点手柄 (n, s, w, e)：默认单轴拉伸，按住 Shift 以对边中点为中心按比例缩放
                if (e.shiftKey) {
                    if (activeHandle === 'w' || activeHandle === 'e') {
                        sy = sx;
                    } else if (activeHandle === 'n' || activeHandle === 's') {
                        sx = sy;
                    }
                }
            }
            applyTransform(transformSnapshot, sx, sy, 0, transformAnchor);
            bboxScaleX = startBboxScaleX * sx;
            bboxScaleY = startBboxScaleY * sy;
            document.getElementById("dt-fp-sx").value = bboxScaleX.toFixed(3);
            document.getElementById("dt-fp-sy").value = bboxScaleY.toFixed(3);

            // 解析地更新 innerBbox 和 outerBbox:
            innerBbox.w = Math.abs(startBboxWidth * sx);
            innerBbox.h = Math.abs(startBboxHeight * sy);
            outerBbox.w = innerBbox.w + 30;
            outerBbox.h = innerBbox.h + 30;

            // 中心点计算:
            let lax = 0, lay = 0;
            const iw = startBboxWidth, ih = startBboxHeight;
            if (activeHandle === 'nw') { lax = iw / 2; lay = ih / 2; }
            else if (activeHandle === 'n') { lax = 0; lay = ih / 2; }
            else if (activeHandle === 'ne') { lax = -iw / 2; lay = ih / 2; }
            else if (activeHandle === 'w') { lax = iw / 2; lay = 0; }
            else if (activeHandle === 'e') { lax = -iw / 2; lay = 0; }
            else if (activeHandle === 'sw') { lax = iw / 2; lay = -ih / 2; }
            else if (activeHandle === 's') { lax = 0; lay = -ih / 2; }
            else if (activeHandle === 'se') { lax = -iw / 2; lay = -ih / 2; }

            const lc_new_x = -lax * sx;
            const lc_new_y = -lay * sy;
            const offset_x = lax + lc_new_x;
            const offset_y = lay + lc_new_y;

            innerBbox.cx = startBboxCenter.x + offset_x * cos0 - offset_y * sin0;
            innerBbox.cy = startBboxCenter.y + offset_x * sin0 + offset_y * cos0;
            outerBbox.cx = innerBbox.cx;
            outerBbox.cy = innerBbox.cy;

            calcBBox(); drawCanvas();
            cvs.style.cursor = getResizingCursor(activeHandle, bboxAngle);
        } else if (dragType === 'rotate') {
            window._dt_pts_moved = true;
            const currAngle = Math.atan2(wy - pivot.y, wx - pivot.x);
            const deltaAngle = currAngle - startAngle;
            applyTransform(transformSnapshot, 1, 1, deltaAngle * (180 / Math.PI), pivot);

            bboxAngle = startBboxAngle + deltaAngle;
            document.getElementById("dt-fp-rot").value = (bboxAngle * (180 / Math.PI)).toFixed(3);

            // 解析地更新:
            bboxAngle = startBboxAngle + deltaAngle;
            const dx = startBboxCenter.x - pivot.x;
            const dy = startBboxCenter.y - pivot.y;
            const cos_rot = Math.cos(deltaAngle);
            const sin_rot = Math.sin(deltaAngle);
            innerBbox.cx = pivot.x + dx * cos_rot - dy * sin_rot;
            innerBbox.cy = pivot.y + dx * sin_rot + dy * cos_rot;
            outerBbox.cx = innerBbox.cx;
            outerBbox.cy = innerBbox.cy;

            calcBBox(); drawCanvas();
        } else if (dragType === 'points') {
            window._dt_pts_moved = true;
            const dxWorld = dxCanvas / v_scale, dyWorld = dyCanvas / v_scale;
            selSet.forEach(id => {
                if (lockSet.has(id)) return;
                const [p, arr, i] = id.split('|');
                workingPose.people[p][arr][i * 3] += dxWorld;
                workingPose.people[p][arr][i * 3 + 1] += dyWorld;
                const inX = document.querySelector(`.pt-inp[data-id="${id}"][data-comp="0"]`);
                const inY = document.querySelector(`.pt-inp[data-id="${id}"][data-comp="1"]`);
                if (inX) inX.value = Math.round(workingPose.people[p][arr][i * 3]);
                if (inY) inY.value = Math.round(workingPose.people[p][arr][i * 3 + 1]);
            });
            // 拖拽时保证锚点相对位置绝对同步
            if (pivot) { pivot.x += dxWorld; pivot.y += dyWorld; }
            if (innerBbox) { innerBbox.cx += dxWorld; innerBbox.cy += dyWorld; }
            if (outerBbox) { outerBbox.cx += dxWorld; outerBbox.cy += dyWorld; }
            calcBBox(); drawCanvas();
            cvs.style.cursor = 'grabbing';
        } else if (dragType === 'marquee') {
            marqueeEnd = { x: wx, y: wy }; drawCanvas();
            cvs.style.cursor = 'crosshair';
        }
    });

    cvs.addEventListener("mouseup", (e) => {
        if (!isDragging) return;
        isDragging = false;

        if (window._dt_pts_moved) {
            saveHistory();
            window._dt_pts_moved = false;
        } else if (dragType === 'marquee') {
            const minX = Math.min(marqueeStart.x, marqueeEnd.x), maxX = Math.max(marqueeStart.x, marqueeEnd.x);
            const minY = Math.min(marqueeStart.y, marqueeEnd.y), maxY = Math.max(marqueeStart.y, marqueeEnd.y);
            if (marqueeMode === 'new') selSet.clear();

            workingPose.people.forEach((p, pIdx) => {
                ['pose_keypoints_2d', 'foot_keypoints_2d', 'face_keypoints_2d', 'hand_left_keypoints_2d', 'hand_right_keypoints_2d'].forEach(arr => {
                    if (!p[arr]) return;
                    for (let i = 0; i < p[arr].length / 3; i++) {
                        if (p[arr][i * 3 + 2] <= 0 || p[arr][i * 3 + 2] < state.ui.threshold) continue;
                        const px = p[arr][i * 3], py = p[arr][i * 3 + 1];
                        if (px >= minX && px <= maxX && py >= minY && py <= maxY) {
                            const ptId = `${pIdx}|${arr}|${i}`;
                            if (marqueeMode === 'sub') {
                                selSet.delete(ptId);
                            } else {
                                selSet.add(ptId);
                            }
                        }
                    }
                });
            });
            marqueeStart = null; marqueeEnd = null;
            calcBBox(); drawCanvas(); renderTree();
        }
        dragType = null;
    });

    // 绑定浮动面板数值输入确认事件
    ['dt-fp-px', 'dt-fp-py', 'dt-fp-sx', 'dt-fp-sy', 'dt-fp-rot', 'dt-fp-ox', 'dt-fp-oy'].forEach(id => {
        const inp = document.getElementById(id);
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
        inp.addEventListener("change", (e) => {
            if (selSet.size <= 1) return;

            let deltaOx = 0;
            let deltaOy = 0;
            let rel_sx = 1.0;
            let rel_sy = 1.0;
            let rel_rot = 0.0;
            let pivotChanged = false;

            const px = parseFloat(document.getElementById("dt-fp-px").value) || (pivot ? pivot.x : 0);
            const py = parseFloat(document.getElementById("dt-fp-py").value) || (pivot ? pivot.y : 0);
            const sx = parseFloat(document.getElementById("dt-fp-sx").value) || 1.0;
            const sy = parseFloat(document.getElementById("dt-fp-sy").value) || 1.0;
            const rot = parseFloat(document.getElementById("dt-fp-rot").value) || 0;

            if (id === 'dt-fp-ox' || id === 'dt-fp-oy') {
                const targetOx = parseFloat(document.getElementById("dt-fp-ox").value) || 0;
                const targetOy = parseFloat(document.getElementById("dt-fp-oy").value) || 0;
                const currentOx = innerBbox && initialBboxCenter ? innerBbox.cx - initialBboxCenter.x : 0.0;
                const currentOy = innerBbox && initialBboxCenter ? innerBbox.cy - initialBboxCenter.y : 0.0;
                deltaOx = targetOx - currentOx;
                deltaOy = targetOy - currentOy;
            }

            if (id === 'dt-fp-sx' || id === 'dt-fp-sy') {
                // 如果开启了同步缩放，且当前修改的是缩放 X 或 Y 框
                const syncScale = document.getElementById("dt-fp-sync-scale").checked;
                if (syncScale) {
                    if (id === 'dt-fp-sx') {
                        document.getElementById("dt-fp-sy").value = sx.toFixed(3);
                    } else if (id === 'dt-fp-sy') {
                        document.getElementById("dt-fp-sx").value = sy.toFixed(3);
                    }
                }
                const finalSx = parseFloat(document.getElementById("dt-fp-sx").value) || 1.0;
                const finalSy = parseFloat(document.getElementById("dt-fp-sy").value) || 1.0;
                rel_sx = bboxScaleX === 0 ? 1.0 : finalSx / bboxScaleX;
                rel_sy = bboxScaleY === 0 ? 1.0 : finalSy / bboxScaleY;
            }

            if (id === 'dt-fp-rot') {
                rel_rot = rot - (bboxAngle * (180 / Math.PI));
            }

            if (id === 'dt-fp-px' || id === 'dt-fp-py') {
                pivotChanged = pivot && (pivot.x !== px || pivot.y !== py);
            }

            if (pivot) { pivot.x = px; pivot.y = py; }

            let hasTranslated = false;
            if (deltaOx !== 0 || deltaOy !== 0) {
                selSet.forEach(id => {
                    if (lockSet.has(id)) return;
                    const [p, arr, i] = id.split('|');
                    workingPose.people[p][arr][i * 3] += deltaOx;
                    workingPose.people[p][arr][i * 3 + 1] += deltaOy;
                    const inX = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="0"]`);
                    const inY = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="1"]`);
                    if (inX) inX.value = Math.round(workingPose.people[p][arr][i * 3]);
                    if (inY) inY.value = Math.round(workingPose.people[p][arr][i * 3 + 1]);
                });
                if (pivot) { pivot.x += deltaOx; pivot.y += deltaOy; }
                if (innerBbox) { innerBbox.cx += deltaOx; innerBbox.cy += deltaOy; }
                if (outerBbox) { outerBbox.cx += deltaOx; outerBbox.cy += deltaOy; }
                hasTranslated = true;

                // 偏移后，同步更新 DOM 中锚点输入框的值，避免后面误判 pivotChanged
                if (pivot) {
                    document.getElementById("dt-fp-px").value = parseFloat(pivot.x.toFixed(3));
                    document.getElementById("dt-fp-py").value = parseFloat(pivot.y.toFixed(3));
                }
            }

            if (rel_sx !== 1.0 || rel_sy !== 1.0 || rel_rot !== 0) {
                // 保存初始包围盒参数，使 applyTransform 与 包围盒更新使用相同的基准
                startBboxAngle = bboxAngle;
                startBboxCenter = { x: innerBbox.cx, y: innerBbox.cy };
                startBboxWidth = innerBbox.w;
                startBboxHeight = innerBbox.h;
                startPivot = { x: pivot.x, y: pivot.y };

                createSnapshot();
                applyTransform(transformSnapshot, rel_sx, rel_sy, rel_rot, pivot);

                // 1. 更新包围盒尺寸
                innerBbox.w = Math.abs(startBboxWidth * rel_sx);
                innerBbox.h = Math.abs(startBboxHeight * rel_sy);
                outerBbox.w = innerBbox.w + 30;
                outerBbox.h = innerBbox.h + 30;

                // 2. 更新包围盒中心点 cx, cy (绕 origin/pivot 的变换数学模型)
                const dx = startBboxCenter.x - pivot.x;
                const dy = startBboxCenter.y - pivot.y;
                const cos0 = Math.cos(startBboxAngle);
                const sin0 = Math.sin(startBboxAngle);
                // 投影到起始局部坐标系
                const lx = dx * cos0 + dy * sin0;
                const ly = -dx * sin0 + dy * cos0;
                // 在局部坐标系下进行缩放
                const lx_scaled = lx * rel_sx;
                const ly_scaled = ly * rel_sy;
                // 转回世界坐标
                const nx = pivot.x + lx_scaled * cos0 - ly_scaled * sin0;
                const ny = pivot.y + lx_scaled * sin0 + ly_scaled * cos0;

                // 进行旋转
                const rad = rel_rot * (Math.PI / 180);
                const cos_rot = Math.cos(rad);
                const sin_rot = Math.sin(rad);
                innerBbox.cx = pivot.x + (nx - pivot.x) * cos_rot - (ny - pivot.y) * sin_rot;
                innerBbox.cy = pivot.y + (nx - pivot.x) * sin_rot + (ny - pivot.y) * cos_rot;
                outerBbox.cx = innerBbox.cx;
                outerBbox.cy = innerBbox.cy;

                // 3. 更新旋转角
                bboxAngle = startBboxAngle + rad;
                bboxScaleX = sx;
                bboxScaleY = sy;

                saveHistory();
                calcBBox(true); drawCanvas(); renderTree();
            } else {
                if (pivotChanged || hasTranslated) {
                    saveHistory();
                }
                calcBBox(true); drawCanvas();
            }
        });
    });

    // 绑定多选变换控制面板的“重设”与“归位”按钮
    const resetBtn = document.getElementById("dt-fp-btn-reset");
    if (resetBtn) {
        resetBtn.addEventListener("click", () => {
            if (selSet.size <= 1) return;
            saveHistory();
            lastSelKey = ""; // 强制标记为全新选择
            calcBBox(false); // 重新计算包围盒（不保留旧的旋转、缩放、偏移等状态，全部规正）
            saveHistory();
            drawCanvas();
            renderTree();
        });
    }

    const revertBtn = document.getElementById("dt-fp-btn-revert");
    if (revertBtn) {
        revertBtn.addEventListener("click", () => {
            if (selSet.size <= 1 || !selectionStartPointsSnapshot) return;
            saveHistory();

            // 恢复所有被选中点到初始选中的快照点位
            let hasReverted = false;
            for (const id in selectionStartPointsSnapshot) {
                if (selSet.has(id)) {
                    const [p, arr, i] = id.split('|');
                    const startPt = selectionStartPointsSnapshot[id];
                    workingPose.people[p][arr][i * 3] = startPt.x;
                    workingPose.people[p][arr][i * 3 + 1] = startPt.y;

                    const inX = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="0"]`);
                    const inY = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="1"]`);
                    if (inX) inX.value = Math.round(startPt.x);
                    if (inY) inY.value = Math.round(startPt.y);
                    hasReverted = true;
                }
            }

            if (hasReverted) {
                lastSelKey = ""; // 强制标记为全新选择以重新初始化包围盒及相关变换基准
                calcBBox(false);
                saveHistory();
                drawCanvas();
                renderTree();
            }
        });
    }

    // 绑定多选控制面板数值输入框的“拖拽滑块”功能
    const bindDragToSlide = (id) => {
        const inp = document.getElementById(id);
        if (!inp) return;

        inp.title = T("按住并左右拖拽可快速调整数值（左小右大）");
        inp.style.cursor = "ew-resize";

        inp.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return; // 仅限鼠标左键
            if (document.activeElement === inp) {
                // 如果当前输入框已经处于获取焦点（输入模式）状态，则不要启动拖拽滑动，让用户能正常拖选/修改数字
                return;
            }

            const startX = e.clientX;
            const startVal = parseFloat(inp.value) || (id.includes('sx') || id.includes('sy') ? 1.0 : 0.0);
            let hasMoved = false;

            // 快照记录开始拖拽时所有相关的面板数值，作为变化计算基准
            const startOx = parseFloat(document.getElementById("dt-fp-ox").value) || 0;
            const startOy = parseFloat(document.getElementById("dt-fp-oy").value) || 0;
            const startSx = parseFloat(document.getElementById("dt-fp-sx").value) || 1.0;
            const startSy = parseFloat(document.getElementById("dt-fp-sy").value) || 1.0;
            const startRot = parseFloat(document.getElementById("dt-fp-rot").value) || 0;

            // 对关键点进行绝对位置快照及变换参数重置，防累计误差
            createSnapshot();
            startBboxAngle = bboxAngle;
            startBboxCenter = innerBbox ? { x: innerBbox.cx, y: innerBbox.cy } : null;
            startBboxWidth = innerBbox ? innerBbox.w : 0;
            startBboxHeight = innerBbox ? innerBbox.h : 0;
            startPivot = pivot ? { x: pivot.x, y: pivot.y } : null;
            startBboxScaleX = bboxScaleX;
            startBboxScaleY = bboxScaleY;

            const onMouseMove = (ev) => {
                const deltaX = ev.clientX - startX;
                if (!hasMoved && Math.abs(deltaX) > 3) {
                    hasMoved = true;
                    inp.blur(); // 模糊焦点防止触发原生输入选中/文字操作
                    document.body.style.cursor = 'ew-resize';
                    inp.style.cursor = 'ew-resize';
                }

                if (hasMoved) {
                    ev.preventDefault();

                    let step = 0.05; // 浮动面板小数数值框步长统一为 0.05

                    // 左小右大：向左拖拽（deltaX为负）时数值减少，向右拖拽（deltaX为正）时数值增加
                    let targetValue = startVal + deltaX * step;
                    if (id === 'dt-fp-sx' || id === 'dt-fp-sy') {
                        targetValue = Math.max(0.001, targetValue); // 缩放值防归零或为负
                    }

                    inp.value = targetValue.toFixed(3);

                    if (id === 'dt-fp-px' || id === 'dt-fp-py') {
                        const px = parseFloat(document.getElementById("dt-fp-px").value) || 0;
                        const py = parseFloat(document.getElementById("dt-fp-py").value) || 0;
                        if (pivot) {
                            pivot.x = px;
                            pivot.y = py;
                        }
                    }

                    const syncScale = document.getElementById("dt-fp-sync-scale").checked;
                    if (syncScale) {
                        if (id === 'dt-fp-sx') {
                            document.getElementById("dt-fp-sy").value = targetValue.toFixed(3);
                        } else if (id === 'dt-fp-sy') {
                            document.getElementById("dt-fp-sx").value = targetValue.toFixed(3);
                        }
                    }

                    // 初始化本次运动增量
                    let deltaOx = 0;
                    let deltaOy = 0;
                    let rel_sx = 1.0;
                    let rel_sy = 1.0;
                    let rel_rot = 0.0;

                    if (id === 'dt-fp-ox' || id === 'dt-fp-oy') {
                        const targetOx = parseFloat(document.getElementById("dt-fp-ox").value) || 0;
                        const targetOy = parseFloat(document.getElementById("dt-fp-oy").value) || 0;
                        deltaOx = targetOx - startOx;
                        deltaOy = targetOy - startOy;
                    }

                    if (id === 'dt-fp-sx' || id === 'dt-fp-sy') {
                        const targetSx = parseFloat(document.getElementById("dt-fp-sx").value) || 1.0;
                        const targetSy = parseFloat(document.getElementById("dt-fp-sy").value) || 1.0;
                        rel_sx = startBboxScaleX === 0 ? 1.0 : targetSx / startBboxScaleX;
                        rel_sy = startBboxScaleY === 0 ? 1.0 : targetSy / startBboxScaleY;
                    }

                    if (id === 'dt-fp-rot') {
                        const targetRot = parseFloat(document.getElementById("dt-fp-rot").value) || 0;
                        rel_rot = targetRot - (startBboxAngle * (180 / Math.PI));
                    }

                    // 1. 进行缩放和旋转
                    applyTransform(transformSnapshot, rel_sx, rel_sy, rel_rot, startPivot);

                    // 2. 叠加位移偏移量
                    if (deltaOx !== 0 || deltaOy !== 0) {
                        selSet.forEach(id => {
                            if (lockSet.has(id)) return;
                            const [p, arr, i] = id.split('|');
                            workingPose.people[p][arr][i * 3] += deltaOx;
                            workingPose.people[p][arr][i * 3 + 1] += deltaOy;
                            const inX = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="0"]`);
                            const inY = document.querySelector(`.pt-inp[data-id="${p}|${arr}|${i}"][data-comp="1"]`);
                            if (inX) inX.value = Math.round(workingPose.people[p][arr][i * 3]);
                            if (inY) inY.value = Math.round(workingPose.people[p][arr][i * 3 + 1]);
                        });
                    }

                    // 3. 更新辅助锚点
                    if (startPivot) {
                        pivot.x = startPivot.x + deltaOx;
                        pivot.y = startPivot.y + deltaOy;
                        document.getElementById("dt-fp-px").value = parseFloat(pivot.x.toFixed(3));
                        document.getElementById("dt-fp-py").value = parseFloat(pivot.y.toFixed(3));
                    }

                    // 4. 更新有向包围盒 (OBB) 中心及长宽
                    if (startBboxCenter) {
                        const dx = startBboxCenter.x - startPivot.x;
                        const dy = startBboxCenter.y - startPivot.y;
                        const cos0 = Math.cos(startBboxAngle);
                        const sin0 = Math.sin(startBboxAngle);
                        const lx = dx * cos0 + dy * sin0;
                        const ly = -dx * sin0 + dy * cos0;
                        const lx_scaled = lx * rel_sx;
                        const ly_scaled = ly * rel_sy;
                        const nx = startPivot.x + lx_scaled * cos0 - ly_scaled * sin0;
                        const ny = startPivot.y + lx_scaled * sin0 + ly_scaled * cos0;

                        const rad = rel_rot * (Math.PI / 180);
                        const cos_rot = Math.cos(rad);
                        const sin_rot = Math.sin(rad);
                        const rotatedCx = startPivot.x + (nx - startPivot.x) * cos_rot - (ny - startPivot.y) * sin_rot;
                        const rotatedCy = startPivot.y + (nx - startPivot.x) * sin_rot + (ny - startPivot.y) * cos_rot;

                        innerBbox.cx = rotatedCx + deltaOx;
                        innerBbox.cy = rotatedCy + deltaOy;
                        outerBbox.cx = innerBbox.cx;
                        outerBbox.cy = innerBbox.cy;
                    }

                    innerBbox.w = Math.abs(startBboxWidth * rel_sx);
                    innerBbox.h = Math.abs(startBboxHeight * rel_sy);
                    outerBbox.w = innerBbox.w + 30;
                    outerBbox.h = innerBbox.h + 30;
                    bboxAngle = startBboxAngle + (rel_rot * (Math.PI / 180));
                    bboxScaleX = parseFloat(document.getElementById("dt-fp-sx").value) || 1.0;
                    bboxScaleY = parseFloat(document.getElementById("dt-fp-sy").value) || 1.0;

                    calcBBox(true);
                    drawCanvas();
                }
            };

            const onMouseUp = () => {
                window.removeEventListener("mousemove", onMouseMove);
                window.removeEventListener("mouseup", onMouseUp);
                if (hasMoved) {
                    document.body.style.cursor = '';
                    inp.style.cursor = 'ew-resize';
                    saveHistory();
                    calcBBox(true);
                    drawCanvas();
                    renderTree();
                }
            };

            window.addEventListener("mousemove", onMouseMove);
            window.addEventListener("mouseup", onMouseUp);
        });
    };

    // 为需要拖拽调整的七个输入框绑定事件
    ['dt-fp-px', 'dt-fp-py', 'dt-fp-ox', 'dt-fp-oy', 'dt-fp-sx', 'dt-fp-sy', 'dt-fp-rot'].forEach(bindDragToSlide);

    // 绑定多选控制面板的全局“拖拽移动”功能
    const panel = document.getElementById("dt-float-panel");
    if (panel) {
        panel.addEventListener("mousedown", (e) => {
            // 点击的是输入框、选择框、按钮等交互元件，或者光标是 pointer，则不执行面板拖动
            const tagName = e.target.tagName.toLowerCase();
            if (
                tagName === "input" ||
                tagName === "button" ||
                tagName === "select" ||
                e.target.closest("button") ||
                window.getComputedStyle(e.target).cursor === "pointer"
            ) {
                return;
            }

            e.preventDefault(); // 阻止默认的文本选择高亮行为

            const wrapper = document.getElementById("dt-canvas-wrapper");
            if (!wrapper) return;

            const startPanelX = panel.offsetLeft;
            const startPanelY = panel.offsetTop;
            const startMouseX = e.clientX;
            const startMouseY = e.clientY;

            const onPanelMouseMove = (ev) => {
                const dx = ev.clientX - startMouseX;
                const dy = ev.clientY - startMouseY;
                let targetLeft = startPanelX + dx;
                let targetTop = startPanelY + dy;

                // 边界限制：卡住画布容器 boundaries
                const maxLeft = Math.max(0, wrapper.clientWidth - panel.offsetWidth);
                const maxTop = Math.max(0, wrapper.clientHeight - panel.offsetHeight);
                targetLeft = Math.max(0, Math.min(targetLeft, maxLeft));
                targetTop = Math.max(0, Math.min(targetTop, maxTop));

                panel.style.right = "auto";
                panel.style.left = targetLeft + "px";
                panel.style.top = targetTop + "px";
            };

            const onPanelMouseUp = () => {
                window.removeEventListener("mousemove", onPanelMouseMove);
                window.removeEventListener("mouseup", onPanelMouseUp);

                // 持久化记录面板位置，确保再次多选或重开编辑器能恢复
                state.ui = state.ui || {};
                state.ui.float_panel_pos = {
                    left: parseInt(panel.style.left),
                    top: parseInt(panel.style.top)
                };
                if (updateStateCallback) {
                    updateStateCallback();
                }
            };

            window.addEventListener("mousemove", onPanelMouseMove);
            window.addEventListener("mouseup", onPanelMouseUp);
        });
    }

    // ================= 🧍 程序化骨架生成算法 (Procedural Skeleton Generator) =================
    document.getElementById("dt-t-add").onclick = () => {
        // 1. 获取当前画布真实尺寸
        const cw = workingPose.canvas_width || state.zoom.w || 512;
        const ch = workingPose.canvas_height || state.zoom.h || 512;

        // 2. 自适应 (Fit) 缩放映射器
        const aw = 512, ah = 1024; // 抽象模型基准尺寸
        const scale = Math.min(cw / aw, ch / ah) * 0.85; // 0.85 留出安全边距

        const ox = (cw - aw * scale) / 2;
        const oy = (ch - ah * scale) / 2;

        const tx = (x) => x * scale + ox;
        const ty = (y) => y * scale + oy;

        // 3. 构建极度对称的标准身体 (18点)
        const bodyRaw = [
            [256, 120], [256, 228], [195, 228], [176, 358], [157, 476],  // 鼻, 颈, 右臂(肩肘腕)
            [317, 228], [336, 358], [355, 476], [211, 465], [219, 695],  // 左臂(肩肘腕), 右腿(髋膝)
            [229, 934], [301, 465], [293, 695], [283, 934], [240, 112],  // 右踝, 左腿(髋膝踝), 右眼(精确对齐瞳孔)
            [272, 112], [223, 121], [289, 121]                           // 左眼(精确对齐瞳孔), 右耳, 左耳
        ];

        let body = new Array(18 * 3).fill(0);
        for (let i = 0; i < 18; i++) {
            body[i * 3] = tx(bodyRaw[i][0]); body[i * 3 + 1] = ty(bodyRaw[i][1]); body[i * 3 + 2] = 0.9;
        }

        let newPerson = { pose_keypoints_2d: body };

        // 4. 程序化手部 (五指自然张开面向镜头)
        if (state.add_pose.hand) {
            const makeHand = (cx, cy, isL) => {
                let pts = new Array(21 * 3).fill(0);
                pts[0] = cx; pts[1] = cy; pts[2] = 0.9; // 根节点(手腕)
                const sign = isL ? 1 : -1;
                // 拇指到小指的辐射基础角度
                const angles = [Math.PI * 0.8, Math.PI * 0.6, Math.PI * 0.5, Math.PI * 0.4, Math.PI * 0.25];
                const lengths = [12, 16, 18, 17, 13].map(l => l * scale); // 骨骼比例长

                for (let f = 0; f < 5; f++) {
                    let baseAngle = isL ? angles[f] : Math.PI - angles[f];
                    for (let j = 1; j <= 4; j++) {
                        const idx = 1 + f * 4 + (j - 1);
                        const curAngle = baseAngle + (j * 0.05 * sign); // 关节微弯曲自然化
                        const r = lengths[f] * j;
                        pts[idx * 3] = cx + Math.cos(curAngle) * r;
                        pts[idx * 3 + 1] = cy + Math.sin(curAngle) * r;
                        pts[idx * 3 + 2] = 0.9;
                    }
                }
                return pts;
            };
            newPerson.hand_right_keypoints_2d = makeHand(body[4 * 3], body[4 * 3 + 1], false);
            newPerson.hand_left_keypoints_2d = makeHand(body[7 * 3], body[7 * 3 + 1], true);
        }

        // 5. 程序化面部 (纯数学几何构造标准脸)
        if (state.add_pose.face) {
            const count = parseInt(state.add_pose.face_pts);
            let pts = new Array(count * 3).fill(0);
            const setPt = (i, x, y) => { if (i < count) { pts[i * 3] = tx(x); pts[i * 3 + 1] = ty(y); pts[i * 3 + 2] = 0.9; } };

            const fx = 256, fy = 120, fw = 35, fh = 45; // 脸部中心点与宽幅
            // U型下颌线
            for (let i = 0; i <= 16; i++) {
                let a = Math.PI * (1 - i / 16);
                setPt(i, fx + Math.cos(a) * fw, fy + 10 + Math.sin(a) * fh);
            }
            // 左右眉毛
            for (let i = 0; i < 5; i++) setPt(17 + i, fx - 28 + i * 6, fy - 20 - Math.sin((i / 4) * Math.PI) * 4);
            for (let i = 0; i < 5; i++) setPt(22 + i, fx + 4 + i * 6, fy - 20 - Math.sin((i / 4) * Math.PI) * 4);
            // 鼻子
            for (let i = 0; i < 4; i++) setPt(27 + i, fx, fy - 10 + i * 7);
            for (let i = 0; i < 5; i++) setPt(31 + i, fx - 12 + i * 6, fy + 15 + (i == 2 ? 2 : 0));

            // 左右眼
            const reX = fx - 16, reY = fy - 8, leX = fx + 16, leY = fy - 8;
            setPt(36, reX - 8, reY); setPt(37, reX - 4, reY - 3); setPt(38, reX + 4, reY - 3); setPt(39, reX + 8, reY); setPt(40, reX + 4, reY + 3); setPt(41, reX - 4, reY + 3);
            setPt(42, leX - 8, leY); setPt(43, leX - 4, leY - 3); setPt(44, leX + 4, leY - 3); setPt(45, leX + 8, leY); setPt(46, leX + 4, leY + 3); setPt(47, leX - 4, leY + 3);

            // 微笑唇形
            const mx = fx, my = fy + 28;
            setPt(48, mx - 18, my); setPt(49, mx - 10, my - 5); setPt(50, mx - 4, my - 6); setPt(51, mx, my - 5); setPt(52, mx + 4, my - 6); setPt(53, mx + 10, my - 5); setPt(54, mx + 18, my);
            setPt(55, mx + 10, my + 6); setPt(56, mx + 4, my + 7); setPt(57, mx, my + 7); setPt(58, mx - 4, my + 7); setPt(59, mx - 10, my + 6);
            setPt(60, mx - 14, my); setPt(61, mx - 5, my - 2); setPt(62, mx, my - 2); setPt(63, mx + 5, my - 2); setPt(64, mx + 14, my);
            setPt(65, mx + 5, my + 2); setPt(66, mx, my + 2); setPt(67, mx - 5, my + 2);

            // 附加双瞳孔
            if (count === 70) { setPt(68, reX, reY); setPt(69, leX, leY); }
            newPerson.face_keypoints_2d = pts;
        }

        // 6. 程序化脚部 (支持 1 点与 3 点脚)
        if (state.add_pose.foot) {
            const count = parseInt(state.add_pose.foot_pts);
            let pts = new Array((count === 1 ? 2 : 6) * 3).fill(0);
            const setPt = (i, x, y) => { pts[i * 3] = tx(x); pts[i * 3 + 1] = ty(y); pts[i * 3 + 2] = 0.9; };
            // L_toe1, L_toe2, L_heel  |  R_toe1, R_toe2, R_heel (左右严格区分)
            if (count === 1) {
                setPt(0, 278, 993); // 左脚尖
                setPt(1, 234, 993); // 右脚尖
            } else {
                setPt(0, 267, 996); setPt(1, 289, 990); setPt(2, 276, 946); // 左脚
                setPt(3, 245, 996); setPt(4, 223, 990); setPt(5, 236, 946); // 右脚
            }
            newPerson.foot_keypoints_2d = pts;
        }

        workingPose.people.push(newPerson);
        state.ui.tree_expanded[`dt-p-${workingPose.people.length - 1}`] = true; // 强制新人物默认展开
        if (updateStateCallback) updateStateCallback();
        renderTree(); drawCanvas();
    };

    // ================= ↕️ 分割线拖拽改变左右比例 =================
    const splitter = document.getElementById("dt-splitter");
    const leftPanel = document.getElementById("dt-left-panel");
    const modalInner = leftPanel.parentElement;
    let isResizingSplitter = false;

    splitter.addEventListener("mousedown", (e) => {
        isResizingSplitter = true;
        e.preventDefault();
    });
    document.addEventListener("mousemove", (e) => {
        if (!isResizingSplitter) return;
        const rect = modalInner.getBoundingClientRect();
        let newWidth = e.clientX - rect.left;

        let maxAllowed = Math.min(PANEL_CONFIG.MAX_WIDTH, rect.width - 350);
        if (maxAllowed < PANEL_CONFIG.MIN_WIDTH) maxAllowed = PANEL_CONFIG.MIN_WIDTH;

        if (newWidth < PANEL_CONFIG.MIN_WIDTH) newWidth = PANEL_CONFIG.MIN_WIDTH;
        if (newWidth > maxAllowed) newWidth = maxAllowed;

        leftPanel.style.width = newWidth + "px";
        state.ui.left_panel_width = newWidth;
        if (updateStateCallback) updateStateCallback();
        drawCanvas(); // 必须实时重绘以自动校准 Canvas 宽高！
    });
    document.addEventListener("mouseup", () => {
        if (isResizingSplitter) {
            isResizingSplitter = false;
            let curWidth = parseInt(leftPanel.style.width);
            if (curWidth) {
                if (curWidth < PANEL_CONFIG.MIN_WIDTH) curWidth = PANEL_CONFIG.MIN_WIDTH;
                if (curWidth > PANEL_CONFIG.MAX_WIDTH) curWidth = PANEL_CONFIG.MAX_WIDTH;
                state.ui.left_panel_width = curWidth;
                if (updateStateCallback) updateStateCallback();
            }
        }
    });


    // ================= 严格的流转初始化 =================
    document.getElementById("dt-z-w").value = workingPose.canvas_width || 512;
    document.getElementById("dt-z-h").value = workingPose.canvas_height || 512;
    document.getElementById("dt-z-x").value = 0;
    document.getElementById("dt-z-y").value = 0;

    renderTree();

    const resetBgToZero = () => {
        document.getElementById("dt-b-w").value = 0;
        document.getElementById("dt-b-h").value = 0;
        document.getElementById("dt-b-x").value = 0;
        document.getElementById("dt-b-y").value = 0;
        bgImgObject = null;
        updateStateCallback();
        drawCanvas();
    };

    // 先同步已有图层参数到输入框，再执行状态写回，防止空输入框默认值覆盖已有图层宽高
    renderLayerList();
    syncActiveLayerToUI();
    updateStateCallback();

    const getUrl = (path) => window.location.pathname.replace(/\/$/, '') + path;

    if (state.bg_layers && state.bg_layers.length > 0) {
        // 已有图层状态，加载各图层的 Image 实例
        state.bg_layers.forEach((layer, idx) => {
            if (layer.filename) {
                const img = new Image();
                img.onload = () => {
                    layer.imgObject = img;
                    if (idx === state.active_bg_layer_idx) {
                        bgImgObject = img;
                    }
                    renderLayerList();
                    drawCanvas();
                };
                const typeParam = layer.filetype ? `&type=${encodeURIComponent(layer.filetype)}` : '&type=temp';
                const subParam = layer.subfolder ? `&subfolder=${encodeURIComponent(layer.subfolder)}` : '';
                img.onerror = () => {
                    if (!layer.filetype || layer.filetype === 'temp') {
                        img.src = getUrl(`/view?filename=${encodeURIComponent(layer.filename)}&type=input${subParam}`);
                    }
                };
                img.src = getUrl(`/view?filename=${encodeURIComponent(layer.filename)}${typeParam}${subParam}`);
            }
        });
    } else if (node.properties.bg_image_paths && node.properties.bg_image_paths.length > 0) {
        // 从节点属性中的多图列表初始化图层
        const loadPromises = node.properties.bg_image_paths.map((fn, idx) => {
            return new Promise((resolve) => {
                const imgObj = new Image();
                imgObj.onload = () => {
                    const mat = calcMatrix(state.zoom.w, state.zoom.h, imgObj.naturalWidth, imgObj.naturalHeight, "自适应", "居中");
                    resolve({
                        id: `layer_${Date.now()}_${idx}`,
                        filename: fn,
                        name: `${T("图")}${idx + 1}`,
                        imgObject: imgObj,
                        visible: true,
                        opacity: 1.0,
                        w: Math.round(imgObj.naturalWidth * mat.sx),
                        h: Math.round(imgObj.naturalHeight * mat.sy),
                        x: Math.round(mat.ax),
                        y: Math.round(mat.ay),
                        auto_mode: "自适应",
                        auto_align: "居中"
                    });
                };
                imgObj.onerror = () => resolve(null);
                imgObj.src = getUrl(`/view?filename=${encodeURIComponent(fn)}&type=temp`);
            });
        });
        Promise.all(loadPromises).then(loaded => {
            const valid = loaded.filter(Boolean);
            if (valid.length > 0) {
                state.bg_layers = valid;
                state.active_bg_layer_idx = 0;
                bgImgObject = valid[0].imgObject;
                renderLayerList();
                syncActiveLayerToUI();
                drawCanvas();
            } else {
                resetBgToZero();
            }
        });
    } else if (node.properties.bg_image_path) {
        // 单张旧格式底图回退兼容
        const fn = node.properties.bg_image_path;
        bgImgObject = new Image();
        bgImgObject.onload = () => {
            const mat = calcMatrix(state.zoom.w, state.zoom.h, bgImgObject.naturalWidth, bgImgObject.naturalHeight, state.bg.auto_mode || "自适应", state.bg.auto_align || "居中");
            const w = state.bg.w || Math.round(bgImgObject.naturalWidth * mat.sx);
            const h = state.bg.h || Math.round(bgImgObject.naturalHeight * mat.sy);
            const x = state.bg.x !== undefined ? state.bg.x : Math.round(mat.ax);
            const y = state.bg.y !== undefined ? state.bg.y : Math.round(mat.ay);
            state.bg_layers = [{
                id: `layer_${Date.now()}_0`,
                filename: fn,
                name: `${T("图")}1`,
                imgObject: bgImgObject,
                visible: true,
                opacity: state.bg.opacity !== undefined ? state.bg.opacity : 1.0,
                w: w,
                h: h,
                x: x,
                y: y,
                auto_mode: state.bg.auto_mode || "自适应",
                auto_align: state.bg.auto_align || "居中"
            }];
            state.active_bg_layer_idx = 0;
            renderLayerList();
            syncActiveLayerToUI();
            drawCanvas();
        };
        bgImgObject.onerror = resetBgToZero;
        bgImgObject.src = getUrl(`/view?filename=${encodeURIComponent(fn)}&type=temp`);
    } else {
        resetBgToZero();
    }
    // ================= 💾 终极数据回写 (保存引擎) =================
    document.getElementById("dt-btn-save").onclick = () => {
        // 1. 将内部内存中的工作数据，序列化为带有层级缩进的易读 JSON 字符串
        const finalJson = JSON.stringify(workingPose, null, 2);

        // 2. 寻找到当前节点的文本框 Widget 并回填数据
        const jsonWidget = node.widgets.find(w => w.name === "pose_json");
        if (jsonWidget) {
            jsonWidget.value = finalJson;
            // 若节点有内置回调，安全触发以防万一
            if (jsonWidget.callback) {
                jsonWidget.callback(finalJson);
            }
        }

        // 3. 核心：标记工作流已变动，提示 ComfyUI 的执行图进行拓扑重算
        app.graph.setDirtyCanvas(true);

        // 4. 模拟点击取消按钮以销毁整个弹窗 DOM，完成闭环
        document.getElementById("dt-btn-cancel").click();
    };
};

// =========================================================================
// 🧩 通用型 Pose 编辑器节点本体注册与统一前端通信引擎 (DataTool.PoseEditor)
// =========================================================================
function chainPoseCallback(object, property, callback) {
    if (object == undefined) return;
    if (property in object && object[property]) {
        const callbackOrig = object[property];
        object[property] = function () {
            const r = callbackOrig.apply(this, arguments);
            return callback.apply(this, arguments) ?? r;
        };
    } else {
        object[property] = callback;
    }
}

function normalizePoseJsonOutput(val) {
    if (Array.isArray(val)) {
        if (val.length > 1 && val.every(item => typeof item === "string" && item.length === 1)) {
            return val.join("");
        }
        return val[0];
    }
    return val;
}

const POSE_PENDING_QUEUE_KEY = "__dtPoseEditorPendingQueuePrompts";
const POSE_API_HOOK_KEY = "__dtPoseEditorApiHookInstalled";

function getPosePendingQueue() {
    if (!window[POSE_PENDING_QUEUE_KEY]) {
        window[POSE_PENDING_QUEUE_KEY] = [];
    }
    return window[POSE_PENDING_QUEUE_KEY];
}

function ensurePoseEditorApiHook() {
    if (typeof api === "undefined" || !api || typeof api.queuePrompt !== "function") {
        return false;
    }
    if (api[POSE_API_HOOK_KEY]) {
        return true;
    }

    const origApiQueuePrompt = api.queuePrompt;
    api.queuePrompt = async function (index, prompt, ...args) {
        const queue = getPosePendingQueue();
        const options = args[0];
        const targets = options && Array.isArray(options.partialExecutionTargets)
            ? options.partialExecutionTargets.map((id) => String(id))
            : null;

        let matchedIdx = -1;
        if (queue.length > 0 && targets && targets.length === 1 && prompt && prompt.output) {
            const targetId = targets[0];
            matchedIdx = queue.findIndex((task) => !task.consumed && task.targetKey === targetId);
        }

        let matchedTask = null;
        let nextPrompt = prompt;
        if (matchedIdx !== -1) {
            matchedTask = queue[matchedIdx];
            matchedTask.consumed = true;
            matchedTask.dispatched = true;
            queue.splice(matchedIdx, 1);

            const targetKey = matchedTask.targetKey;
            const currentNodeOut = prompt.output[targetKey];
            if (currentNodeOut && currentNodeOut.inputs && !Array.isArray(currentNodeOut.inputs.pose_json)) {
                const rawInputVal = currentNodeOut.inputs.pose_json;
                const basePoseJson = typeof rawInputVal === "string"
                    ? rawInputVal
                    : matchedTask.fallbackBasePoseJson;
                nextPrompt = {
                    ...prompt,
                    output: {
                        ...prompt.output,
                        [targetKey]: {
                            ...currentNodeOut,
                            inputs: {
                                ...currentNodeOut.inputs,
                                pose_json: `${basePoseJson}\n#__DATA_TOOL_ACTION__:${matchedTask.actionMode}:${matchedTask.requestId}`
                            }
                        }
                    }
                };
            }
        }

        try {
            const res = await origApiQueuePrompt.apply(api, [index, nextPrompt, ...args]);
            if (matchedTask) {
                matchedTask.onSubmitted?.(res);
            }
            return res;
        } catch (err) {
            if (matchedTask) {
                matchedTask.onError?.(err);
            }
            throw err;
        }
    };

    api[POSE_API_HOOK_KEY] = true;
    return true;
}

app.registerExtension({
    name: "DataTool.PoseEditor",

    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "UniversalPoseEditor") return;

        chainPoseCallback(nodeType.prototype, "onNodeCreated", function () {
            const node = this;

            // 初始化全量状态持久化记忆树（保留现有 editor_state 结构）
            node.properties = node.properties || {};
            node.properties.editor_state = node.properties.editor_state || {
                zoom: { w: 512, h: 512, mode: "自适应", align: "居中", x: 0, y: 0, collapsed: false },
                bg: { opacity: 0.5, w: 512, h: 512, x: 0, y: 0, auto_mode: "自适应", auto_align: "居中", collapsed: false, drag_mode: false },
                ui: {
                    point_size: 4,
                    threshold: 0.3,
                    connect_feet: true,
                    pose_opacity: 1.0,
                    left_panel_width: (window.DataTool && window.DataTool.PANEL_CONFIG ? window.DataTool.PANEL_CONFIG.DEFAULT_WIDTH : 520),
                    tree_expanded: {}
                },
                add_pose: { hand: false, face: false, face_pts: "70", foot: false, foot_pts: "3" }
            };

            // 🌟 统一动作触发器（同时服务“更新关键点”与“加载背景底图”）
            // 走官方 app.queuePrompt + queueNodeIds 局部执行链路（支持惰性分支与前端状态更新），
            // 仅在 api.queuePrompt 发送阶段对临时执行副本注入一次性动作令牌，不污染画布控件
            node.triggerPoseEditorAction = async (mode) => {
                if (node._pose_action_in_flight) {
                    throw new Error("已有更新请求正在执行");
                }
                node._pose_action_in_flight = true;

                // 先主动失焦当前输入控件并等待一帧，确保刚改完的内容已写入节点参数
                try {
                    const activeEl = document.activeElement;
                    if (activeEl && activeEl.id !== "dt-b-load" && typeof activeEl.blur === "function") {
                        activeEl.blur();
                    }
                } catch (e) { }
                await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 35)));

                const actionMode = String(mode || "KEYPOINT").toUpperCase();
                const requestId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
                node._pose_active_req_id = requestId;

                const targetId = String(node.id);
                const matchNodeId = (id) => {
                    if (id == null) return false;
                    const s = String(id);
                    return s === targetId || s.endsWith(`:${targetId}`);
                };

                return await new Promise(async (resolve, reject) => {
                    let settled = false;
                    let safetyTimer = null;
                    let executedGraceTimer = null;
                    let sentPromptId = null;
                    let pendingTask = null;

                    const cleanup = () => {
                        if (safetyTimer) {
                            clearTimeout(safetyTimer);
                            safetyTimer = null;
                        }
                        if (executedGraceTimer) {
                            clearTimeout(executedGraceTimer);
                            executedGraceTimer = null;
                        }
                        if (pendingTask) {
                            const queue = getPosePendingQueue();
                            const idx = queue.indexOf(pendingTask);
                            if (idx !== -1) {
                                queue.splice(idx, 1);
                            }
                            pendingTask = null;
                        }
                        if (typeof api !== "undefined" && api.removeEventListener) {
                            api.removeEventListener("data_tool_pose_editor_update", wsHandler);
                            api.removeEventListener("executed", executeHandler);
                            api.removeEventListener("execution_error", errorHandler);
                            api.removeEventListener("execution_interrupted", errorHandler);
                        }
                        if (node._pose_active_req_id === requestId) {
                            node._pose_active_req_id = null;
                        }
                        node._pose_action_in_flight = false;
                    };

                    const finishResolve = (payload) => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        resolve(payload);
                    };

                    const finishReject = (err) => {
                        if (settled) return;
                        settled = true;
                        cleanup();
                        reject(err instanceof Error ? err : new Error(String(err)));
                    };

                    const wsHandler = (e) => {
                        const detail = e.detail;
                        if (!detail) return;
                        const matchByReq = Boolean(detail.request_id && String(detail.request_id) === requestId);
                        const matchByNode = detail.node_id != null && matchNodeId(detail.node_id) && node._pose_active_req_id === requestId;
                        if (!matchByReq && !matchByNode) return;
                        if (detail.mode && String(detail.mode).toUpperCase() !== actionMode) return;
                        finishResolve(detail);
                    };

                    const executeHandler = (e) => {
                        const detail = e.detail;
                        if (!detail) return;
                        if (pendingTask && !pendingTask.dispatched) return;
                        if (sentPromptId && detail.prompt_id && String(detail.prompt_id) !== sentPromptId) return;
                        if (matchNodeId(detail.node) || matchNodeId(detail.display_node)) {
                            const out = detail.output;
                            if (actionMode === "KEYPOINT" && out?.keypoint_json) {
                                finishResolve({
                                    mode: "KEYPOINT",
                                    request_id: requestId,
                                    has_data: true,
                                    keypoint_json: normalizePoseJsonOutput(out.keypoint_json),
                                });
                            } else if (actionMode === "BACKGROUND" && out?.background_image) {
                                finishResolve({
                                    mode: "BACKGROUND",
                                    request_id: requestId,
                                    has_data: true,
                                    background_image: out.background_image,
                                });
                            } else if (!executedGraceTimer) {
                                // 若节点已执行完毕但无回传内容（例如未连上游输入），留出短暂窗口给 WebSocket 消息，之后直接结束
                                executedGraceTimer = setTimeout(() => {
                                    finishResolve({
                                        mode: actionMode,
                                        request_id: requestId,
                                        has_data: false,
                                    });
                                }, 120);
                            }
                        }
                    };

                    const errorHandler = (e) => {
                        const detail = e.detail;
                        if (pendingTask && !pendingTask.dispatched) return;
                        if (sentPromptId && detail?.prompt_id && String(detail.prompt_id) !== sentPromptId) {
                            return;
                        }
                        finishReject(detail?.exception_message || "工作流执行中断或报错");
                    };

                    safetyTimer = setTimeout(() => {
                        finishReject("执行超时");
                    }, 30000);

                    try {
                        if (typeof app?.queuePrompt !== "function" || !ensurePoseEditorApiHook()) {
                            throw new Error("官方队列接口不可用");
                        }

                        if (typeof api !== "undefined" && api.addEventListener) {
                            api.addEventListener("data_tool_pose_editor_update", wsHandler);
                            api.addEventListener("executed", executeHandler);
                            api.addEventListener("execution_error", errorHandler);
                            api.addEventListener("execution_interrupted", errorHandler);
                        }

                        const p = await app.graphToPrompt();
                        const oldOutput = p?.output || {};
                        const targetKey = oldOutput[targetId]
                            ? targetId
                            : Object.keys(oldOutput).find((k) => k === targetId || k.endsWith(`:${targetId}`));

                        if (!targetKey) {
                            throw new Error("未在当前工作流中找到目标节点");
                        }

                        const jsonWidget = node.widgets?.find(w => w.name === "pose_json");
                        const fallbackBasePoseJson = typeof jsonWidget?.value === "string" ? jsonWidget.value : "";

                        pendingTask = {
                            targetKey,
                            actionMode,
                            requestId,
                            fallbackBasePoseJson,
                            consumed: false,
                            dispatched: false,
                            onSubmitted: (resJson) => {
                                if (resJson?.prompt_id) {
                                    sentPromptId = String(resJson.prompt_id);
                                }
                                if (resJson?.node_errors && Object.keys(resJson.node_errors).length > 0) {
                                    finishReject(new Error("节点校验错误"));
                                }
                            },
                            onError: (err) => {
                                finishReject(err);
                            },
                        };
                        getPosePendingQueue().push(pendingTask);

                        let queuedAccepted = false;
                        const queueingListener = () => {
                            queuedAccepted = true;
                        };
                        api?.addEventListener?.("promptQueueing", queueingListener, { once: true });
                        let ok = false;
                        try {
                            ok = await app.queuePrompt(0, 1, { queueNodeIds: [targetKey] });
                        } finally {
                            api?.removeEventListener?.("promptQueueing", queueingListener);
                        }

                        if (!settled && pendingTask && !pendingTask.dispatched && !queuedAccepted && !ok) {
                            throw new Error("排队请求被前端拦截或未入队");
                        }
                    } catch (err) {
                        finishReject(err);
                    }
                });
            };

            // 注入更新关键点按钮（仅主动点击时才会拉取上游关键点并覆写文本框）
            let keypointBtnBusy = false;
            const updateBtn = node.addWidget("button", T("🔄 更新关键点"), "update_pose_btn", async () => {
                if (keypointBtnBusy) return;
                keypointBtnBusy = true;
                const oldText = updateBtn.label || updateBtn.name || T("🔄 更新关键点");
                updateBtn.label = T("获取中...");
                app.canvas.draw(true, true);

                try {
                    const result = await node.triggerPoseEditorAction("KEYPOINT");
                    if (result && result.has_data && result.keypoint_json != null) {
                        const jsonVal = normalizePoseJsonOutput(result.keypoint_json);
                        const jsonWidget = node.widgets?.find(w => w.name === "pose_json");
                        if (jsonWidget && typeof jsonVal === "string") {
                            jsonWidget.value = jsonVal;
                            if (jsonWidget.inputEl) {
                                jsonWidget.inputEl.value = jsonVal;
                            }
                            if (jsonWidget.callback) {
                                jsonWidget.callback(jsonWidget.value);
                            }
                            node.graph?.setDirtyCanvas(true, true);
                        }
                    }
                } catch (e) {
                    console.error("[UniversalPoseEditor] 更新关键点失败:", e);
                } finally {
                    keypointBtnBusy = false;
                    updateBtn.label = oldText;
                    app.canvas.draw(true, true);
                    node.graph?.setDirtyCanvas(true, true);
                }
            });

            // 注入打开编辑器按钮
            node.addWidget("button", T("✏️ 编辑关键点"), "edit_pose_btn", () => {
                const jsonWidget = node.widgets?.find(w => w.name === "pose_json");
                if (!jsonWidget) return;

                let poseData;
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

                if (Array.isArray(poseData)) {
                    if (poseData.length === 1) {
                        poseData = poseData[0];
                    } else {
                        alert(T("❌ 无法打开编辑器：检测到多帧序列(批次)数据！目前仅支持编辑单帧 JSON。"));
                        return;
                    }
                }

                if (!poseData || typeof poseData !== "object" || !poseData.people) {
                    alert(T("❌ 无法打开编辑器：数据格式不正确，缺少 'people' 键。"));
                    return;
                }

                window.DataTool.openUniversalPoseEditor(node, poseData);
            });

            setTimeout(() => {
                const sz = node.computeSize();
                if (node.size[0] < sz[0] || node.size[1] < sz[1]) {
                    node.setSize([Math.max(node.size[0], sz[0]), Math.max(node.size[1], sz[1])]);
                }
            }, 100);
        });
    }
});