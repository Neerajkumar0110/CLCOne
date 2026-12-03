// A frame from a live camera / screen-share track as a JPEG data URL — the
// evidence sent with a proctoring event (2026-12-03: camera photo + screenshot
// for every event, emailed to the learner when the test is ended).
const MAX = 440000; // the server keeps a data URL up to ~450 KB

function toJpeg(src, sw, sh, maxW, q) {
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * scale);
  c.height = Math.round(sh * scale);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  let d = c.toDataURL('image/jpeg', q);
  if (d.length > MAX) d = c.toDataURL('image/jpeg', 0.4);
  return d.length <= MAX ? d : undefined;
}

const videos = new WeakMap();
export async function grabFrame(stream, maxW = 1100, q = 0.6) {
  const track = stream && stream.getVideoTracks && stream.getVideoTracks()[0];
  if (!track || track.readyState !== 'live') return undefined;
  try {
    if (window.ImageCapture) {
      const bmp = await new window.ImageCapture(track).grabFrame();
      return toJpeg(bmp, bmp.width, bmp.height, maxW, q);
    }
    let v = videos.get(stream);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.srcObject = stream;
      videos.set(stream, v);
      await v.play().catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!v.videoWidth) return undefined;
    return toJpeg(v, v.videoWidth, v.videoHeight, maxW, q);
  } catch (e) {
    return undefined;
  }
}
