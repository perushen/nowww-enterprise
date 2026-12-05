/** Official NOWWW N, cropped with CSS so the original asset stays intact. */
export function NoahMark({ size = 24 }: { size?: number; strokeWidth?: number }) {
  return <span className="noah-mark" aria-hidden="true" style={{ display: "inline-block", flexShrink: 0, width: size * 180 / 200, height: size, background: "currentColor", maskImage: "url(/nowww-icon.png)", maskRepeat: "no-repeat", maskSize: `${size * 625 / 200}px ${size * 625 / 200}px`, maskPosition: `${-size * 226 / 200}px ${-size * 218 / 200}px` }} />;
}
