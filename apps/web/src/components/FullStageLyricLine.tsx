import type { LyricLine } from '@auramix/shared';
import { Fragment, memo } from 'react';

type Props = {
  line: LyricLine;
  index: number;
  position: 'past' | 'current' | 'next' | 'later' | undefined;
  timed: boolean;
  showTranslation: boolean;
  selecting: boolean;
  selected: boolean;
  onActivate: (line: LyricLine, index: number) => void;
  registerRow: (index: number, element: HTMLDivElement | null) => void;
  registerWord: (index: number, wordIndex: number, element: HTMLSpanElement | null) => void;
  registerMeter: (index: number, element: HTMLSpanElement | null) => void;
};

export const FullStageLyricLine = memo(function FullStageLyricLine({
  line, index, position, timed, showTranslation, selecting, selected,
  onActivate, registerRow, registerWord, registerMeter,
}: Props) {
  const content = (
    <>
      <span className="lyrics-stage-copy">
        {line.words?.length && timed ? line.words.map((word, wordIndex) => (
          <Fragment key={wordIndex}>
            {wordIndex > 0 ? ' ' : ''}
            <span className="lyrics-stage-word" ref={(element) => registerWord(index, wordIndex, element)}>{word.text}</span>
          </Fragment>
        )) : line.text}
      </span>
      {showTranslation && (line.romanized || line.translation) && (
        <span className="lyrics-stage-translation">
          {line.romanized && <span>{line.romanized}</span>}
          {line.translation && <span>{line.translation}</span>}
        </span>
      )}
    </>
  );

  return (
    <div
      ref={(element) => registerRow(index, element)}
      className="lyrics-stage-line"
      aria-current={position === 'current' || undefined}
      data-position={position}
    >
      {timed || selecting ? (
        <button
          type="button"
          className="lyrics-stage-line-content"
          aria-pressed={selecting ? selected : undefined}
          onClick={() => onActivate(line, index)}
        >
          {content}
        </button>
      ) : (
        <div className="lyrics-stage-line-content">{content}</div>
      )}
      {timed && (
        <span aria-hidden="true" className="lyrics-stage-line-meter">
          <span ref={(element) => registerMeter(index, element)} />
        </span>
      )}
    </div>
  );
});
