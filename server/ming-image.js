// Native ComfyUI text-to-image recipe, with the optional prompt rewriter off.
// https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_ming_image_01_design_t2i.json
import { engineBases, findShelfModel, modelLeaf, modelName, scanBases } from "./localmodels.js";

export const MING_IMAGE_ENGINE = "ming-image";
export const MING_IMAGE_PRESET = Object.freeze({ steps: 12, size: 1024, cfg: 1, sampler: "euler", scheduler: "simple" });
export const MING_IMAGE_REV = "6d403d8d73dcad7de33d60c856ceeb1e6a90e591";
export const MING_IMAGE_FILES = Object.freeze({
  dit: { file: "diffusion_models/ming_image_0.2_design_int8_convrot.safetensors", bytes: 6_175_239_953, sha256: "40732a86d99e47df8decc99acdee45ee42fd5d7ea6d3c70d5b6d40ec999a55a1" },
  encoder: { file: "text_encoders/ming_image_0.2_ling_mini_2.0_int8_convrot.safetensors", bytes: 19_507_670_525, sha256: "ea4403f8b20a46585273e277ea3ce505e0b96469e0b6ff3e9884654691fd9310" },
  vae: { file: "vae/ming_image_vae_bf16.safetensors", bytes: 253_816_696, sha256: "7f5bed402dc8c77dc2e0ab1929a85d4df433b7cf7b599dfa8c353da98db0b90a" },
});

export function mingImageOptions(options = {}) {
  const { prompt, seed = 0, count = 1, width = MING_IMAGE_PRESET.size, height = MING_IMAGE_PRESET.size,
    steps = MING_IMAGE_PRESET.steps, cfg, negative, sampler, scheduler, refImages, persona,
    transparent, dit, encoder, vae, checkpoint, loras, clipSkip } = options;
  if (typeof prompt !== "string" || !prompt.trim()) throw new TypeError("Describe the picture first.");
  if ((refImages != null && (!Array.isArray(refImages) || refImages.length)) || persona) {
    throw new RangeError("Choose Qwen Image 2.1 to use reference pictures or a persona.");
  }
  if ((negative != null && (typeof negative !== "string" || negative.trim())) || (cfg != null && cfg !== MING_IMAGE_PRESET.cfg)) {
    throw new RangeError("Ming Image uses CFG 1. Put anything to avoid in the main prompt.");
  }
  if ((sampler && sampler !== MING_IMAGE_PRESET.sampler) || (scheduler && scheduler !== MING_IMAGE_PRESET.scheduler)) {
    throw new RangeError("Ming Image uses the Euler sampler and Simple schedule.");
  }
  if (transparent != null && typeof transparent !== "boolean") throw new TypeError("Transparent must be true or false.");
  if (dit || encoder || vae || checkpoint || loras?.length || clipSkip) {
    throw new RangeError("Ming Image uses the three files on its Models card.");
  }
  if (!Number.isSafeInteger(seed) || seed < 0) throw new RangeError("Seed must be a non-negative integer.");
  if (!Number.isInteger(steps) || steps < 1 || steps > 30) throw new RangeError("Steps must be from 1 to 30.");
  if (!Number.isInteger(count) || count < 1 || count > 4) throw new RangeError("Choose 1 to 4 pictures.");
  if ([width, height].some(side => !Number.isInteger(side) || side < 256 || side > 2048 || side % 8)) {
    throw new RangeError("Width and height must be multiples of 8 from 256 to 2048.");
  }
  return { prompt: prompt.trim(), width, height, seed, steps, count, transparent: transparent === true };
}

export function mingImageGraph(options = {}) {
  const o = mingImageOptions(options);
  const prefix = options.prefix || "aiplay_image";
  const thumbSize = options.thumbSize || 256;
  const name = key => modelLeaf(MING_IMAGE_FILES[key].file);
  const text = o.transparent ? "RGBA, 4-channel, transparent background. " + o.prompt : o.prompt;
  return {
    1: { class_type: "UNETLoader", inputs: { unet_name: name("dit"), weight_dtype: "default" } },
    2: { class_type: "CLIPLoader", inputs: { clip_name: name("encoder"), type: "qwen_image", device: "default" } },
    3: { class_type: "VAELoader", inputs: { vae_name: name("vae") } },
    4: { class_type: "CLIPTextEncode", inputs: { clip: ["2", 0], text } },
    5: { class_type: "ModelSamplingFlux", inputs: { model: ["1", 0], max_shift: 1.15, base_shift: 0.5, width: o.width, height: o.height } },
    6: { class_type: "BasicScheduler", inputs: { model: ["5", 0], scheduler: MING_IMAGE_PRESET.scheduler, steps: o.steps, denoise: 1 } },
    7: { class_type: "EmptyLatentImage", inputs: { width: o.width, height: o.height, batch_size: o.count } },
    8: { class_type: "RandomNoise", inputs: { noise_seed: o.seed } },
    9: { class_type: "BasicGuider", inputs: { model: ["5", 0], conditioning: ["4", 0] } },
    10: { class_type: "KSamplerSelect", inputs: { sampler_name: MING_IMAGE_PRESET.sampler } },
    11: { class_type: "SamplerCustomAdvanced", inputs: { noise: ["8", 0], guider: ["9", 0], sampler: ["10", 0], sigmas: ["6", 0], latent_image: ["7", 0] } },
    12: { class_type: "VAEDecode", inputs: { samples: ["11", 0], vae: ["3", 0] } },
    13: { class_type: "SaveImage", inputs: { images: ["12", 0], filename_prefix: prefix } },
    14: { class_type: "ImageScale", inputs: { image: ["12", 0], upscale_method: "area", width: thumbSize, height: thumbSize, crop: "center" } },
    15: { class_type: "SaveImage", inputs: { images: ["14", 0], filename_prefix: prefix + "_thumb" } },
  };
}

/** Resolve the generated loader inputs from Studio's shelf and ComfyUI's options.
 * Paths and overrides come from the server at render time. */
export function resolveMingImageGraph(graph, { shelf, info, overrides }) {
  const required = new Set(["TextEncodeMingImageEdit", ...Object.values(graph).map(node => node.class_type)]);
  const missing = [...required].filter(name => !info?.[name]);
  if (missing.length) {
    throw new Error("Update ComfyUI for Ming Image. Missing nodes: " + missing.join(", ") + ".");
  }
  const resolved = { ...graph };
  for (const [id, input, key] of [[1, "unet_name", "dit"], [2, "clip_name", "encoder"], [3, "vae_name", "vae"]]) {
    const node = graph[id];
    const stock = MING_IMAGE_FILES[key];
    const override = overrides?.[modelLeaf(stock.file)];
    const wanted = override || modelLeaf(stock.file);
    const file = findShelfModel(shelf, stock.file.split("/")[0], wanted);
    if (!file || (!override && file.bytes !== stock.bytes)) {
      const error = new Error("Install the Ming Image file in Models: " + wanted + ".");
      error.needsModel = MING_IMAGE_ENGINE;
      throw error;
    }
    const names = info[node.class_type]?.input?.required?.[input]?.[0];
    const relative = modelName(file.name);
    const selected = relative && Array.isArray(names) ? names.find(name => modelName(name) === relative) : null;
    if (!selected) {
      throw new Error("ComfyUI cannot see the Ming Image file " + file.name + ". Check the model folders in Engine.");
    }
    resolved[id] = { ...node, inputs: { ...node.inputs, [input]: selected } };
  }
  return resolved;
}

export async function readMingImageGraph(options, { config, engine }) {
  const graph = mingImageGraph(options);
  const [shelf, info] = await Promise.all([engineBases(config).then(scanBases), engine.objectInfo()]);
  return resolveMingImageGraph(graph, { shelf, info, overrides: config.modelOverrides });
}
