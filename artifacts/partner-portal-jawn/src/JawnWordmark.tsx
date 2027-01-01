import {useEffect, useId, useRef, useState} from 'react';
import {useProductBranding} from './ProductBrandingContext';

export function JawnWordmark({productName}: {productName: string}) {
  const {jawnWordmarkEnabled} = useProductBranding();
  const [expanded, setExpanded] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const activatedByClick = useRef(false);
  const noteId = useId();

  useEffect(() => {
    if (!expanded) return;
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !root.current?.contains(event.target)
      ) {
        activatedByClick.current = false;
        setExpanded(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        activatedByClick.current = false;
        setExpanded(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [expanded]);

  // The switch hides only the JAWN suffix and its note. The product name always shows.
  if (jawnWordmarkEnabled !== true)
    return (
      <span className="jawn-wordmark">
        <span className="jawn-wordmark__name">{productName}</span>
      </span>
    );

  return (
    <span
      ref={root}
      className="jawn-wordmark"
      onMouseEnter={() => {
        activatedByClick.current = false;
        setExpanded(true);
      }}
      onMouseLeave={() => {
        if (!root.current?.contains(document.activeElement)) {
          activatedByClick.current = false;
          setExpanded(false);
        }
      }}
    >
      <button
        className="jawn-wordmark__trigger"
        type="button"
        aria-expanded={expanded}
        aria-describedby={expanded ? noteId : undefined}
        onClick={() => {
          if (expanded && activatedByClick.current) {
            activatedByClick.current = false;
            setExpanded(false);
            return;
          }
          activatedByClick.current = true;
          setExpanded(true);
        }}
        onFocus={() => {
          activatedByClick.current = false;
          setExpanded(true);
        }}
        onBlur={event => {
          if (!root.current?.contains(event.relatedTarget as Node | null)) {
            activatedByClick.current = false;
            setExpanded(false);
          }
        }}
      >
        <span>{productName}</span>{' '}
        <span className="jawn-wordmark__jawn">JAWN</span>
      </button>
      {expanded && (
        <span className="jawn-wordmark__note" id={noteId} role="tooltip">
          Jawn is Philadelphia slang for “thing.” {productName} Jawn is one of
          the JAWN (Joint Access Welfare Network) family of benefit and tax
          products.
        </span>
      )}
    </span>
  );
}
