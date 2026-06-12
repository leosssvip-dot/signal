import { songToMidi } from "@signal-app/core"
import { FC, useEffect } from "react"
import { useSetSong } from "../../actions"
import { songFromArrayBuffer } from "../../actions/file"
import { useHistory } from "../../hooks/useHistory"
import { usePianoRoll } from "../../hooks/usePianoRoll"
import { useSong } from "../../hooks/useSong"
import { useTrack } from "../../hooks/useTrack"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const isNote = (e: any) => e?.subtype === "note"

/**
 * Bridge for embedding signal in a host page via an iframe (my-ai-music).
 * Over window.postMessage the host can:
 *  - open a MIDI (signal:load-midi) and read the song as SMF (signal:export-request),
 *  - read the selected track's notes (signal:request-notes) and replace them
 *    (signal:set-track-notes) — this powers the host's AI Assist.
 */
export const WebMessageBridge: FC = () => {
  const setSong = useSetSong()
  const { getSong } = useSong()
  const { selectedTrackId } = usePianoRoll()
  const { pushHistory } = useHistory()
  // Plain callbacks (not the hook-backed getters), safe to call in a handler.
  const { getEvents, addEvents, removeEvents } = useTrack(selectedTrackId)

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
      } else if (msg.type === "signal:request-notes") {
        const notes = (getEvents() as any[])
          .filter(isNote)
          .map((event: any, index: number) => ({
            id: `note-${index}`,
            pitch: event.noteNumber,
            startTick: event.tick,
            durationTicks: event.duration,
            velocity: event.velocity,
          }))
        window.parent.postMessage(
          {
            type: "signal:notes",
            requestId: msg.requestId,
            notes,
            ppq: getSong().timebase,
          },
          "*",
        )
      } else if (msg.type === "signal:set-track-notes" && Array.isArray(msg.notes)) {
        try {
          pushHistory()
          const noteIds = (getEvents() as any[])
            .filter(isNote)
            .map((event: any) => event.id)
          removeEvents(noteIds)
          const newEvents = msg.notes.map((note: any) => ({
            type: "channel",
            subtype: "note",
            tick: Math.max(0, Math.round(note.startTick)),
            noteNumber: Math.max(0, Math.min(127, Math.round(note.pitch))),
            duration: Math.max(1, Math.round(note.durationTicks)),
            velocity: Math.max(1, Math.min(127, Math.round(note.velocity))),
          }))
          addEvents(newEvents as any)
          window.parent.postMessage(
            { type: "signal:notes-applied", requestId: msg.requestId },
            "*",
          )
        } catch {
          window.parent.postMessage(
            { type: "signal:notes-error", requestId: msg.requestId },
            "*",
          )
        }
      }
    }

    window.addEventListener("message", onMessage)
    window.parent.postMessage({ type: "signal:ready" }, "*")
    return () => window.removeEventListener("message", onMessage)
  }, [setSong, getSong, pushHistory, getEvents, addEvents, removeEvents])

  return null
}
