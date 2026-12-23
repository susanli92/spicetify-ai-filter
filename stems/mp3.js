// 在后台线程里把声音压成 MP3，发给 AI 时小很多（4 分钟约 4 MB）
import { Mp3Encoder } from "https://cdn.jsdelivr.net/npm/@breezystack/lamejs@1.2.7/+esm";
self.onmessage = ({ data: { L, R, rate } }) => {
  const enc = new Mp3Encoder(2, rate, 128), parts = [], N = 1152 * 50;
  const pcm = (x) => Int16Array.from(x, (v) => Math.max(-1, Math.min(1, v)) * 32767);
  for (let i = 0; i < L.length; i += N) parts.push(new Uint8Array(enc.encodeBuffer(pcm(L.subarray(i, i + N)), pcm(R.subarray(i, i + N)))));
  parts.push(new Uint8Array(enc.flush()));
  postMessage(new Blob(parts, { type: "audio/mpeg" }));
};
