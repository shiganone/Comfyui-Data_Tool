window.DataTool_I18N = window.DataTool_I18N || { ZH: {}, EN: {} };

Object.assign(window.DataTool_I18N.ZH, {
    "TensorExtractor": {
        title: "✂️ 张量截取",
        widgets: {
            "slice_dim": "切片维度",
            "start_index": "起始索引",
            "length": "提取长度",
            "reverse_direction": "反向提取",
            "split_to_list": "输出为列表"
        },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">✂️ 节点功能说明</h3>
    从输入张量中，选择指定维度提取出数据。<br>
    <b>输入</b><br>data：原始纯张量数据（图像/遮罩等），支持latent直连，若是latent直连noise_mask将被舍弃。<br>
    <b>输出</b><br>data：提取出的切片数据。<br>
    <b>参数</b><br>
    • <b>切片维度</b>: 切片操作发生在哪一维。<br>
    • <b>起始索引</b>: 提取起点的索引。支持负数，负数为反向查找索引（如 -1 为最后1块）。<br>
    • <b>提取长度</b>: 要截取的长度。设为 0 时代表截取到末尾，开启反向提取则从开头提取到 起始索引。<br>
    • <b>反向提取</b>: 开启后，从起始索引向前倒推提取长度 进行截取（如起始索引5，长度3，则截取3、4、5）。<br>
    • <b>输出为列表</b>: 开启后将提取出的张量按长度1拆分为列表输出，关闭则输出合并好的单一整块大张量。
</div>`
    },
    "TensorReplacer": {
        title: "💉 张量替换",
        widgets: {
            "slice_dim": "替换维度",
            "start_index": "起始索引",
            "reverse_replace": "反向替换"
        },
        slot_labels: { "target_data": "目标数据", "replacement_data": "替换数据" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💉 节点功能说明</h3>
    在目标张量的指定维度上，用新的张量数据块进行精准的覆盖替换。<br>
    <b>输入</b><br>
    目标数据：被替换的原始纯张量数据，支持latent直连，若是latent直连noise_mask将被舍弃。<br>
    替换数据：用来替换的新张量数据块（支持单块张量或张量列表）。<br>
    <b>输出</b><br>data：被覆盖替换后的目标数据。<br>
    <b>参数</b><br>
    • <b>替换维度</b>: 替换操作发生在哪一维。<br>
    • <b>起始索引</b>: 开始进行覆盖的起点索引（如起始索引5，替换数据长度3，覆盖目标数据的5、6、7），支持负数，负数为反向查找索引（如 -1 为最后1个）。<br>
    • <b>反向替换</b>: 开启后，以起始索引为终点，向前倒推覆盖替换（如起始索引5，替换数据的长度3，则覆盖目标数据的3、4、5）。
</div>`
    },
    "TensorFolder": {
        title: "🗂️ 张量折叠",
        widgets: {
            "target_dim": "目标维度",
            "new_length": "维度长度",
            "interleaved": "交织排列",
            "output_as_list": "输出为列表"
        },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">🗂️ 节点功能说明</h3>
    将某一维度的超长数据，按照指定的固定长度进行切割、折叠并升维。尾部无法整除的多余数据会被安全截断丢弃。<br>
    <b>输入</b><br>data：原始纯张量数据（图像/遮罩等），支持latent直连，若是latent直连noise_mask将被舍弃。<br>
    <b>输出</b><br>data：升维重排后的数据。<br>
    <b>参数</b><br>
    • <b>目标维度</b>: 要进行切分和折叠的维度索引。<br>
    • <b>维度长度</b>: 折叠升维后，内部每个子块的固定长度。（如目标维度[6]张量，维度长度3，折叠后变成[2,3]张量）<br>
    • <b>交织排列</b>: 开启为交织抓取排列，关闭为顺序硬切断（如目标维度[6]张量，维度长度3，折叠成[2,3]张量。开启时，2个长度3的维度数据分别为 0、2、4 和 1、3、5，关闭时分别为 0、1、2 和 3、4、5）。<br>
    • <b>输出为列表</b>: 开启则输出降一级的张量列表，关闭则输出升维后的多维大张量（如折叠成[2,3]张量。开启后输出2个[3]，关闭后输出[2,3]）。
</div>`
    },
    "TensorCombiner": {
        title: "🔗 张量组合",
        widgets: {
            "slice_dim": "组合维度"
        },
        slot_labels: { "data_1": "数据_1", "data": "数据" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">🔗 节点功能说明</h3>
    在指定的维度上把多个张量或 Latent 组合拼接，严格校验非拼接维度的形状一致性。<br>
    <b>输入</b><br>
    data_1：原始纯张量数据（图像/遮罩等），支持latent直连，若是latent直连noise_mask将被舍弃。<br>
    <b>输出</b><br>data：在选定维度拼接组合后的整块数据。<br>
    <b>参数</b><br>
    • <b>组合维度</b>: 拼接组合发生在哪一维。支持负数索引（如 -1 为最后一维）。<br>
    • <b>动态端口</b>: 连入 data_1 后会自动动态扩展出 data_2、data_3... 拔掉连线自动收缩。
</div>`
    },

    "ExtraMaskDraw": {
        title: "附加遮罩绘制",
        widgets: {
            "mask_color": "遮罩颜色"
        },
        slot_labels: { "mask": "遮罩", "extra_mask": "附加遮罩" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">节点功能说明</h3>
    连接 遮罩绘制颜色节点，允许渲染更多颜色不同的遮罩，支持串联。<br>
    <b>输入</b><br>
    遮罩：被绘制的遮罩。<br>
    附加遮罩 (可选)：串联 附加遮罩绘制节点 。<br>
    <b>输出</b><br>
    附加遮罩：连接 遮罩绘制颜色节点 ，或者串联 附加遮罩绘制节点 。<br>
    <b>参数</b><br>
    • <b>遮罩颜色</b>: 遮罩的渲染颜色。支持 十六进制(#000000), RGB(0,0,0) 或 十进制整数。
</div>`
    },

    "MaskDrawColor": {
        title: "🎨 遮罩绘制颜色",
        widgets: {
            "bg_color": "背景颜色",
            "mask_color": "遮罩颜色"
        },
        slot_labels: { "mask": "遮罩", "extra_mask": "附加遮罩", "background_image": "背景图像", "IMAGE": "图像" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">🎨 节点功能说明</h3>
    在背景（纯色或图片）上绘制遮罩以及上层多重附加遮罩。<br>
    <b>输入</b><br>
    遮罩：被绘制的遮罩。<br>
    背景图像 (可选)：背景图像。连入则无视背景颜色。<br>
    附加遮罩 (可选)：接收 附加遮罩绘制 节点，渲染更多遮罩（后来居上顺序渲染）。<br>
    <b>输出</b><br>
    图像：渲染后图像。<br>
    <b>参数</b><br>
    • <b>背景颜色 / 遮罩颜色</b>: 背景与遮罩的渲染颜色。支持 十六进制(#000000), RGB(0,0,0) 或 十进制整数。
</div>`
    },

    "TensorDimensionLength": {
        title: "🧮 张量维度长度",
        widgets: {
            "dim": "维度索引",
            "shape_preview": "张量形状"
        },
        slot_labels: { "data": "数据", "len": "维度长度" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">🧮 节点功能说明</h3>
    获取输入张量在指定维度上的具体长度，并可实时预览完整的张量形状结构。<br>
    <b>输入</b><br>数据：要查询维度长度的张量数据（图像/遮罩/Latent等）。<br>
    <b>输出</b><br>维度长度：指定维度对应的整型长度数值。<br>
    <b>参数</b><br>
    • <b>维度索引</b>: 欲获取长度的维度索引（如 0 为第 1 维，支持负数索引，如 -1 为最后一维）。<br>
    • <b>张量形状</b>: 运行节点后，在此处自动显示输入张量的完整维度形状列表。
</div>`
    },

    "TensorRepeater": {
        title: "🔁 张量复制",
        widgets: {
            "repeat_dim": "复制维度",
            "repeats": "复制数量"
        },
        slot_labels: { "data": "数据" },
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">🔁 节点功能说明</h3>
    在指定的维度轴上将输入的张量进行复制并拼接。<br>
    <b>输入</b><br>
    数据：要复制的张量数据（图像/遮罩等），支持 Latent 紫线直连。若为 Latent 直连，将自动从 samples 提取数据处理，并丢弃 noise_mask 噪波遮罩。<br>
    <b>输出</b><br>
    数据：复制并拼接后的张量或 Latent。<br>
    <b>参数</b><br>
    • <b>复制维度</b>: 要复制拼接的目标维度轴（如 0 为第 1 维，支持负数索引，如 -1 为最后一维）。<br>
    • <b>复制数量</b>: 沿指定维度重复复制的次数。设置为 0 时输出空张量（目标维度长度为 0），不会报错中断，后续节点在进行拼接或批处理时可无缝忽略。
</div>`
    },
});