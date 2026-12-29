import { useTranslation } from "react-i18next";

type Props = {
  text: string;
  kind: "word" | "example";
  playing: boolean;
  error: boolean;
  onClick: () => void;
};

export default function AudioPlayButton({ text, kind, playing, error, onClick }: Props) {
  const { t } = useTranslation();
  const label = t(playing ? "audio.stop" : kind === "word" ? "audio.playWord" : "audio.playExample", { text });

  return (
    <span className="inline-flex items-center align-middle">
      <button type="button" onClick={onClick} aria-label={label} title={label}
        className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue ${playing ? "bg-brand-blue text-white" : "text-brand-blue hover:bg-brand-light"}`}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
          {playing
            ? <rect x="6" y="6" width="12" height="12" fill="currentColor" stroke="none" />
            : <path strokeLinecap="round" strokeLinejoin="round" d="M11 5 6 9H3v6h3l5 4V5ZM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" />}
        </svg>
      </button>
      {error && <span role="alert" className="text-sm font-normal text-red-700">{t("audio.error")}</span>}
    </span>
  );
}
