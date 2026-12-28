window.DataTool_I18N = window.DataTool_I18N || { ZH: {}, EN: {} };

Object.assign(window.DataTool_I18N.EN, {
    "SaveNLFPose": {
        title: "💾 Save NLF Pose",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💾 Node Functionality</h3>
    Serializes skeleton data into standard JSON format files.<br>
    <b>Inputs</b><br>nlf_poses: Skeleton data to save.<br>
    <b>Outputs</b><br>NLFPRED: Unchanged output data stream.<br>
    <b>Parameters</b><br>
    • <b>filename_prefix</b>: Default saves to output/nlfpose_data. Input 'Folder/File' to auto-create subfolders. Input absolute path to save directly to that path.<br>
    • <b>save_mode</b>: Append adds an auto-incrementing 5-digit counter; Overwrite saves directly using the prefix name and overwrites any existing file with the same name.
</div>`
    },
    "SaveKeypoints": {
        title: "💾 Save Keypoints",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💾 Node Functionality</h3>
    Serializes skeleton data into standard JSON format files.<br>
    <b>Inputs</b><br>keypoints: Skeleton data to save.<br>
    <b>Outputs</b><br>POSE_KEYPOINT: Unchanged output data stream.<br>
    <b>Parameters</b><br>
    • <b>filename_prefix</b>: Default saves to output/keypoints_data. Input 'Folder/File' to auto-create subfolders. Input absolute path to save directly to that path.<br>
    • <b>save_mode</b>: Append adds an auto-incrementing 5-digit counter; Overwrite saves directly using the prefix name and overwrites any existing file with the same name.
</div>`
    },
    "SaveImageBinTensor": {
        title: "💾 Save Image (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💾 Node Functionality</h3>
    Serializes image batches into .pkl format binary tensors.<br>
    <b>Inputs</b><br>images: Image batch to save.<br>
    <b>Outputs</b><br>image: Unchanged output image data stream.<br>
    <b>Parameters</b><br>
    • <b>filename_prefix</b>: Default saves to output/image_bin_tensor_data. Input 'Folder/File' to auto-create subfolders. Input absolute path to save directly to that path.<br>
    • <b>save_mode</b>: Append adds an auto-incrementing 5-digit counter; Overwrite saves directly using the prefix name and overwrites any existing file with the same name.<br>
    • <b>precision</b>: Tensor precision. Lower precision reduces size but is lossy. For images, 8-bit (uint8) is lossless.<br>
    • <b>use_blosc</b>: Use Blosc library to shuffle memory. If Zstd is enabled, overlays Zstd algorithm for compression.<br>
    • <b>use_zstd</b>: Use Zstd compression algorithm.<br>
    • <b>zstd_level</b>: Zstd compression level (1-22). Max is 9 when Blosc is enabled. Too high causes slow speeds, 3 is recommended.<br>
    • <b>max_chunk_mb</b>: Max size limit per chunk to prevent OOM or algorithm limits.
</div>`
    },
    "SaveMaskBinTensor": {
        title: "💾 Save Mask (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💾 Node Functionality</h3>
    Serializes mask batches into .pkl format binary tensors.<br>
    <b>Inputs</b><br>mask: Mask batch to save.<br>
    <b>Outputs</b><br>mask: Unchanged output mask data stream.<br>
    <b>Parameters</b><br>
    • <b>filename_prefix</b>: Default saves to output/mask_bin_tensor_data. Input 'Folder/File' to auto-create subfolders. Input absolute path to save directly to that path.<br>
    • <b>save_mode</b>: Append adds an auto-incrementing 5-digit counter; Overwrite saves directly using the prefix name and overwrites any existing file with the same name.<br>
    • <b>precision</b>: Tensor precision. Lower precision reduces size but is lossy. For masks with alpha, 8-bit (uint8) is lossless; for binary masks, boolean is lossless.<br>
    • <b>use_blosc</b>: Use Blosc library to shuffle memory. If Zstd is enabled, overlays Zstd algorithm for compression.<br>
    • <b>use_zstd</b>: Use Zstd compression algorithm.<br>
    • <b>zstd_level</b>: Zstd compression level (1-22). Max is 9 when Blosc is enabled. Too high causes slow speeds, 3 is recommended.<br>
    • <b>max_chunk_mb</b>: Max size limit per chunk to prevent OOM or algorithm limits.
</div>`
    },
    "SaveLatentBinTensor": {
        title: "💾 Save Latent (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">💾 Node Functionality</h3>
    Serializes Latent batches into .pkl format binary tensors.<br>
    <b>Inputs</b><br>latent: Latent batch to save.<br>
    <b>Outputs</b><br>latent: Unchanged output Latent data stream.<br>
    <b>Parameters</b><br>
    • <b>filename_prefix</b>: Default saves to output/latent_bin_tensor_data. Input 'Folder/File' to auto-create subfolders. Input absolute path to save directly to that path.<br>
    • <b>save_mode</b>: Append adds an auto-incrementing 5-digit counter; Overwrite saves directly using the prefix name and overwrites any existing file with the same name.<br>
    • <b>use_blosc</b>: Use Blosc library to shuffle memory. If Zstd is enabled, overlays Zstd algorithm for compression.<br>
    • <b>use_zstd</b>: Use Zstd compression algorithm.<br>
    • <b>zstd_level</b>: Zstd compression level (1-22). Max is 9 when Blosc is enabled. Too high causes slow speeds, 3 is recommended.<br>
    • <b>max_chunk_mb</b>: Max size limit per chunk to prevent OOM or algorithm limits.
</div>`
    },
    "LoadNLFPose": {
        title: "📂 Load NLF Pose",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">📂 Node Functionality</h3>
    Loads saved NLF Pose .json files.<br>
    <b>Outputs</b><br>NLFPRED: Loaded batch.<br>
    <b>Parameters</b><br>
    • <b>pose_file</b>: Dropdown menu to select file, auto-scans input/nlfpose_data and output/nlfpose_data.<br>
    • <b>absolute_path</b>: If filled with an absolute path, this node ignores the dropdown menu and reads directly from this path. Prints warning and auto-fallbacks if invalid.<br>
    • <b>frame_start_index</b>: Starting frame to load. Supports negative indexing (e.g., -1 is the last frame).<br>
    • <b>frame_count</b>: Length to load. 0 means loading to the end.<br>
    • <b>reverse_direction</b>: If enabled, extracts backward from the start index for the specified length.
</div>`
    },
    "LoadKeypoints": {
        title: "📂 Load Keypoints",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">📂 Node Functionality</h3>
    Loads saved Keypoint .json files.<br>
    <b>Outputs</b><br>POSE_KEYPOINT: Loaded batch.<br>
    <b>Parameters</b><br>
    • <b>keypoints_file</b>: Dropdown menu to select file, auto-scans input/keypoints_data and output/keypoints_data.<br>
    • <b>absolute_path</b>: If filled with an absolute path, this node ignores the dropdown menu and reads directly from this path. Prints warning and auto-fallbacks if invalid.<br>
    • <b>frame_start_index</b>: Starting frame to load. Supports negative indexing (e.g., -1 is the last frame).<br>
    • <b>frame_count</b>: Length to load. 0 means loading to the end.<br>
    • <b>reverse_direction</b>: If enabled, extracts backward from the start index for the specified length.
</div>`
    },
    "LoadImageBinTensor": {
        title: "📂 Load Image (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">📂 Node Functionality</h3>
    Loads saved image binary tensor .pkl files.<br>
    <b>Outputs</b><br>image: Loaded batch.<br>
    <b>Parameters</b><br>
    • <b>image_file</b>: Dropdown menu to select file, auto-scans input/image_bin_tensor_data and output/image_bin_tensor_data.<br>
    • <b>absolute_path</b>: Takes priority when non-empty. Supports absolute/drive paths as well as paths starting with output/ or input/ (optional .pkl extension). Raises an explicit error if invalid or missing.<br>
    • <b>frame_start_index</b>: Starting frame to load. Supports negative indexing (e.g., -1 is the last frame).<br>
    • <b>frame_count</b>: Length to load. 0 means loading to the end.<br>
    • <b>reverse_direction</b>: If enabled, extracts backward from the start index for the specified length.
</div>`
    },
    "LoadMaskBinTensor": {
        title: "📂 Load Mask (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">📂 Node Functionality</h3>
    Loads saved mask binary tensor .pkl files.<br>
    <b>Outputs</b><br>mask: Loaded batch.<br>
    <b>Parameters</b><br>
    • <b>mask_file</b>: Dropdown menu to select file, auto-scans input/mask_bin_tensor_data and output/mask_bin_tensor_data.<br>
    • <b>absolute_path</b>: Takes priority when non-empty. Supports absolute/drive paths as well as paths starting with output/ or input/ (optional .pkl extension). Raises an explicit error if invalid or missing.<br>
    • <b>frame_start_index</b>: Starting frame to load. Supports negative indexing (e.g., -1 is the last frame).<br>
    • <b>frame_count</b>: Length to load. 0 means loading to the end.<br>
    • <b>reverse_direction</b>: If enabled, extracts backward from the start index for the specified length.
</div>`
    },
    "LoadLatentBinTensor": {
        title: "📂 Load Latent (Bin Tensor)",
        widgets: {},
        help: `
<div style="font-family: Arial, sans-serif;">
    <h3 style="margin-top: 0; color: #4af;">📂 Node Functionality</h3>
    Loads saved latent binary tensor .pkl files.<br>
    <b>Outputs</b><br>latent: Loaded batch.<br>
    <b>Parameters</b><br>
    • <b>latent_file</b>: Dropdown menu to select file, auto-scans input/latent_bin_tensor_data and output/latent_bin_tensor_data.<br>
    • <b>absolute_path</b>: Takes priority when non-empty. Supports absolute/drive paths as well as paths starting with output/ or input/ (optional .pkl extension). Raises an explicit error if invalid or missing.<br>
    • <b>frame_start_index</b>: Starting batch index to load. Supports negative indexing (e.g., -1 is the last item).<br>
    • <b>frame_count</b>: Length to load. 0 means loading to the end.<br>
    • <b>reverse_direction</b>: If enabled, extracts backward from the start index for the specified length.
</div>`
    },
});