import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { createAudioRecorder, type AcceptRecording, type RecorderState, type Recording } from "../audioRecorder";

type Props = {
  text: string;
  limitSeconds: number;
  acceptedRecording: Recording | null;
  onAccept: AcceptRecording;
  onRemove: () => void;
};

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function AudioRecorder({ text, limitSeconds, acceptedRecording, onAccept, onRemove }: Props) {
  const { t } = useTranslation();
  const [state, setState] = useState<RecorderState>({ phase: "idle" });
  const [controller] = useState(() => createAudioRecorder(setState));
  useEffect(() => controller.dispose, [controller]);

  const { phase } = state;
  const ready = phase === "idle" || phase === "error";
  const showAccepted = ready && acceptedRecording !== null;
  const acceptedPlayer = useCallback((player: HTMLAudioElement | null) => {
    if (!player || !acceptedRecording) return;
    const url = URL.createObjectURL(acceptedRecording.blob);
    player.src = url;
    return () => {
      player.pause();
      URL.revokeObjectURL(url);
    };
  }, [acceptedRecording]);
  const start = () => controller.start(limitSeconds);
  const button = (action: string, handler: () => void) => (
    <button key={action} type="button" onClick={handler} disabled={phase === "accepting"}
      className="min-h-11 rounded-lg bg-brand-blue px-4 py-2 text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:opacity-60">
      {t(`recorder.${action}`)}
    </button>
  );

  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-brand-blue p-4">
      <legend className="max-w-full break-words px-2 font-semibold">{text}</legend>
      {phase === "error" && <p role="alert">{t(`recorder.${state.error}`)}</p>}
      <p role={phase === "retry" ? "alert" : "status"}>
        {t(`recorder.${showAccepted ? "accepted" : ready ? "idle" : phase}`, { text })}
      </p>
      <div className="min-h-[54px]">
        {"elapsed" in state ? (
          <div
            role="progressbar"
            aria-label={t("recorder.recording", { text })}
            aria-valuemin={0}
            aria-valuemax={limitSeconds}
            aria-valuenow={state.elapsed}
            aria-valuetext={t("recorder.time", { elapsed: state.elapsed, limit: limitSeconds })}
            className="flex h-[54px] items-center gap-3 rounded-full bg-gray-100 px-5 text-sm text-gray-900"
          >
            <span className="size-3 shrink-0 rounded-full bg-red-600" />
            <span className="whitespace-nowrap tabular-nums">
              {formatTime(state.elapsed)} / {formatTime(limitSeconds)}
            </span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-gray-300">
              <div className="h-full bg-brand-blue" style={{ width: `${state.elapsed / limitSeconds * 100}%` }} />
            </div>
          </div>
        ) : "url" in state ? (
          <audio controls className="block w-full focus-visible:outline-brand-blue" src={state.url}
            aria-label={t("recorder.preview", { text })} />
        ) : showAccepted ? (
          <audio key="accepted" controls ref={acceptedPlayer} className="block w-full focus-visible:outline-brand-blue"
            aria-label={t("recorder.accepted", { text })} />
        ) : (
          <p>{t("recorder.limit", { limit: limitSeconds })}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {phase === "recording" && button("stop", controller.stop)}
        {(phase === "recording" || phase === "requesting" || phase === "stopping") && button("cancel", controller.cancel)}
        {"url" in state && <>
          {button("accept", () => controller.accept(onAccept))}
          {button("discard", controller.cancel)}
          {button("again", start)}
        </>}
        {ready && button(showAccepted ? "replace" : "start", start)}
        {showAccepted && button("remove", () => {
          controller.cancel();
          onRemove();
        })}
      </div>
    </fieldset>
  );
}
