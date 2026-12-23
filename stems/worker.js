// 在后台线程里跑分离模型，页面不会卡。
import * as ort from "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.mjs";
import { SEG } from "./dsp.js?v=0.9.19";
import { splitDrums, splitVocals, splitCymbals } from "./spec.js?v=0.9.19";

ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;

// 6 轨版 HT-Demucs。用这一份是因为里面的 ConstantOfShape 已经算成常量；原版在浏览器里建不起来（显卡、处理器都不支持那个算子）。
// 后两个是二次拆分：drums 把鼓拆成底鼓、军鼓、镲片、通鼓（DrumSep v2，MIT）；vocals 把人声拆成主唱、和声（UVR-MDX-NET Karaoke 2，MIT）。
const MODELS = {
  main: { url: "https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx", mb: 285, name: "模型" },
  drums: { url: "https://huggingface.co/b33zy/drumsep-v2-onnx/resolve/main/drumsep_v2_w10_f16w.onnx", mb: 168, name: "细分鼓的模型" },
  vocals: { url: "https://huggingface.co/Politrees/UVR_resources/resolve/main/models/MDXNet/UVR_MDXNET_KARA_2.onnx", mb: 53, name: "细分人声的模型" },
};
const CACHE = "stem-models-v1";
const sessions = {}; // 名字 → { s, kind }
let backend = "";

async function modelBytes({ url, mb, name }) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (_) {}
  const hit = await cache?.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}下载失败（${res.status}）`);
  const total = +res.headers.get("content-length") || mb * 1e6;
  const parts = [], rd = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    postMessage({ type: "download", name, got, total: Math.max(total, got) });
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  try { await cache?.put(url, new Response(out)); } catch (_) {} // 存不下就下次再下载
  return out;
}

async function load(id, kind) {
  const bytes = await modelBytes(MODELS[id]);
  postMessage({ type: "stage", text: `正在启动${MODELS[id].name}…` });
  sessions[id] = { s: await ort.InferenceSession.create(bytes, { executionProviders: [kind] }), kind };
}
// 先用显卡，建不起来或跑出错就换处理器
async function ensure(id, kind) {
  if (sessions[id]) return;
  try { await load(id, kind); }
  catch (e) {
    if (kind !== "webgpu") throw e;
    console.warn(`${id}：显卡加速启动失败，改用处理器`, e);
    await load(id, "wasm");
  }
}
// feeds：{ 名字: [数据, 形状] }，返回 { 名字: Float32Array }
async function runOnce(id, feeds) {
  const { s } = sessions[id], input = {};
  for (const k in feeds) input[k] = new ort.Tensor("float32", ...feeds[k]);
  const res = await s.run(input), out = {};
  for (const k in res) {
    const d = out[k] = new Float32Array(await res[k].getData());
    res[k].dispose?.();
    for (let i = 0; i < d.length; i += 997) if (!Number.isFinite(d[i])) throw new Error("模型输出异常");
  }
  return out;
}
async function run(id, feeds) {
  try { return await runOnce(id, feeds); }
  catch (e) {
    if (sessions[id].kind !== "webgpu") throw e;
    console.warn(`${id}：显卡加速出错，改用处理器`, e);
    try { await sessions[id].s.release(); } catch (_) {}
    await load(id, "wasm");
    return runOnce(id, feeds);
  }
}
async function pickBackend() {
  try { if (await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" })) return "webgpu"; } catch (_) {}
  return "wasm";
}
async function sub(kind, L, R) {
  await ensure(kind, backend);
  const step = (p) => postMessage({ type: "stage", text: kind === "drums" ? "6 轨已经可以听了，正在继续细分鼓：底鼓、军鼓、镲片" : "正在继续细分人声：主唱、和声", p });
  step(0);
  if (kind === "vocals") return splitVocals(L, R, async (f) => {
    const o = await run("vocals", f);
    return { output: Object.values(o)[0] };
  }, step);
  const { cym, ...t } = await splitDrums(L, R, async (f) => {
    const o = await run("drums", f);
    return { freq: o.freq_out, time: o.time_out };
  }, step);
  const two = splitCymbals(cym[0], cym[1]);
  return two ? { ...t, hatShort: two.short, hatLong: two.long } : { ...t, cym };
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === "init") {
      if (!sessions.main) await ensure("main", backend = m.force || (await pickBackend()));
      backend = sessions.main.kind;
      postMessage({ type: "ready", backend });
    } else if (m.type === "run") {
      const data = (await run("main", { mix: [m.mix, [1, 2, SEG]] })).stems;
      if (backend !== sessions.main.kind) postMessage({ type: "ready", backend: backend = sessions.main.kind });
      postMessage({ type: "result", i: m.i, data }, [data.buffer]);
    } else if (m.type === "sub") {
      const tracks = await sub(m.kind, m.L, m.R);
      postMessage({ type: "tracks", tracks }, Object.values(tracks).flat().map((x) => x.buffer));
    }
  } catch (e) {
    postMessage({ type: "error", message: e?.message || String(e) });
  }
};
