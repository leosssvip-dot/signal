import { songToMidi } from "@signal-app/core"
import { FC, useEffect } from "react"
import { useSetSong } from "../../actions"
import { songFromArrayBuffer } from "../../actions/file"
import { useSong } from "../../hooks/useSong"

/**
 * Bridge for embedding signal in a host page via an iframe (my-ai-music).
 * The host posts a MIDI to open (Audio→MIDI handoff) and requests the current
 * song as SMF bytes (Save to My Music). Mirrors ElectronCallbackHandler, but
 * over window.postMessage instead of Electron IPC.
 */
export const WebMessageBridge: FC = () => {
  const setSong = useSetSong()
  const { getSong } = useSong()

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const msg = e.data
      if (msg == null || typeof msg !== "object") {
        return
      }
      if (msg.type === "signal:load-midi" && msg.payload instanceof ArrayBuffer) {
        try {
          setSong(songFromArrayBuffer(msg.payload, undefined, msg.name))
        } catch {
          // Ignore malformed payloads; the editor keeps its current song.
        }
      } else if (msg.type === "signal:export-request") {
        try {
          const bytes = songToMidi(getSong()).buffer as ArrayBuffer
          window.parent.postMessage(
            { type: "signal:exported", payload: bytes, requestId: msg.requestId },
            "*",
          )
        } catch {
          window.parent.postMessage(
            { type: "signal:export-error", requestId: msg.requestId },
            "*",
          )
        }
      }
    }

    window.addEventListener("message", onMessage)
    // Tell the host the editor is ready to receive a MIDI to open.
    window.parent.postMessage({ type: "signal:ready" }, "*")
    return () => window.removeEventListener("message", onMessage)
  }, [setSong, getSong])

  return null
}
