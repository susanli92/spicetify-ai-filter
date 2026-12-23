// 在后台线程里跑分离模型，页面不会卡。
import * as ort from "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.webgpu.min.mjs";
import { SEG } from "./dsp.js";

ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;

// 6 轨版 HT-Demucs。用这一份是因为里面的 ConstantOfShape 已经算成常量；原版在浏览器里建不起来（显卡、处理器都不支持那个算子）。
const MODEL = { url: "https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/main/htdemucs_6s.onnx", mb: 285 };
const CACHE = "stem-models-v1";
let session = null, backend = "";

async function modelBytes() {
  const { url, mb } = MODEL;
  let cache = null;
  try { cache = await caches.open(CACHE); } catch (_) {}
  const hit = await cache?.match(url);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(url);
  if (!res.ok) throw new Error(`模型下载失败（${res.status}）`);
  const total = +res.headers.get("content-length") || mb * 1e6;
  const parts = [], rd = res.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); got += value.length;
    postMessage({ type: "download", got, total: Math.max(total, got) });
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  try { await cache?.put(url, new Response(out)); } catch (_) {} // 存不下就下次再下载
  return out;
}

async function load(kind) {
  const bytes = await modelBytes();
  postMessage({ type: "stage", text: "正在启动模型…" });
  session = await ort.InferenceSession.create(bytes, { executionProviders: [kind] });
  backend = kind;
}
async function pickBackend() {
  try { if (await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" })) return "webgpu"; } catch (_) {}
  return "wasm";
}
async function infer(mix) {
  const input = new ort.Tensor("float32", mix, [1, 2, SEG]);
  const out = await session.run({ [session.inputNames[0]]: input });
  const t = out.stems || out[session.outputNames[0]];
  const data = new Float32Array(await t.getData());
  t.dispose?.();
  for (let i = 0; i < data.length; i += 997) if (!Number.isFinite(data[i])) throw new Error("模型输出异常");
  return data;
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === "init") {
      if (!session) {
        const kind = m.force || (await pickBackend());
        try { await load(kind); }
        catch (e) {
          if (kind !== "webgpu") throw e;
          console.warn("显卡加速启动失败，改用处理器", e);
          await load("wasm");
        }
      }
      postMessage({ type: "ready", backend });
    } else if (m.type === "run") {
      let data;
      try { data = await infer(m.mix); }
      catch (e) {
        if (backend !== "webgpu") throw e;
        console.warn("显卡加速出错，改用处理器", e);
        try { await session.release(); } catch (_) {}
        await load("wasm");
        postMessage({ type: "ready", backend });
        data = await infer(m.mix);
      }
      postMessage({ type: "result", i: m.i, data }, [data.buffer]);
    }
  } catch (e) {
    postMessage({ type: "error", message: e?.message || String(e) });
  }
};
