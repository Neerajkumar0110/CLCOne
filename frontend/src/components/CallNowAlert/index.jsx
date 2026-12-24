import { useEffect } from "react";
import { notification } from "antd";
import { useSelector } from "react-redux";
import { getSocket } from "@/socket";
import { selectCurrentAdmin } from "@/redux/auth/selectors";

// A customer tapped "Just Call Now" in the no-response WhatsApp from this
// Team Leader's number (backend services/calling/noResponseNudge.js emits
// `callnow:request` to that leader). A callback is already on them, due now —
// their dialer rings this customer before any other call.
export default function CallNowAlert() {
  const me = useSelector(selectCurrentAdmin);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return undefined;
    const onReq = (p) => {
      if (!p) return;
      const when = p.soon
        ? "Your dialer is calling them first, right now — keep the Auto Dialer on and your headset ready."
        : `It is outside calling hours — your dialer calls them first at ${new Date(p.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}.`;
      notification.open({
        key: `callnow-${p.callbackId}`,
        placement: "top",
        duration: 30,
        message: `📞 Just Call Now — ${p.name || "Customer"}`,
        description: `${p.phone || ""} tapped "Just Call Now" on WhatsApp. ${when} You can transfer the call to anyone in your team.`,
        style: { borderLeft: "4px solid #16a34a" },
      });
      try {
        // short double beep so it isn't missed
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          [0, 0.25].forEach((t) => {
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.frequency.value = 880;
            g.gain.value = 0.08;
            o.connect(g).connect(ctx.destination);
            o.start(ctx.currentTime + t);
            o.stop(ctx.currentTime + t + 0.15);
          });
          setTimeout(() => ctx.close().catch(() => {}), 1000);
        }
      } catch (_) {
        /* sound is optional */
      }
    };
    socket.on("callnow:request", onReq);
    return () => socket.off("callnow:request", onReq);
  }, [me?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
