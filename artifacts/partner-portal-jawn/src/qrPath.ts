// The QR code, drawn in the browser so no outside service sees the secret. It is apart from secondFactor.ts so that
// the QR library downloads with the second factor screens and stays out of the front page.
import qrcode from 'qrcode-generator';

const QUIET_ZONE = 4;

// The QR code for `text` as one SVG path: a 1x1 square for each dark module, inside a 4 module quiet zone.
// Error correction level M, the version chosen to fit the text.
export function qrPath(text: string): {size: number; path: string} {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  const indexes = Array.from({length: count}, (_, index) => index);
  const path = indexes
    .flatMap(row =>
      indexes
        .filter(column => code.isDark(row, column))
        .map(column => `M${column + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`),
    )
    .join('');
  return {size: count + QUIET_ZONE + QUIET_ZONE, path};
}
