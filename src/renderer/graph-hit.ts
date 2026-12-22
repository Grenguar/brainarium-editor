/** Where a note's label was drawn in the last frame, in viewport pixels. */
export type LabelBox = {
  bottom: number;
  key: string;
  left: number;
  right: number;
  top: number;
};

/**
 * The note whose drawn label contains a point. Sigma only treats the node
 * disc as clickable, but people click the title they can read. Later labels
 * are drawn on top, so they win.
 */
export const noteAtLabel = (
  boxes: readonly LabelBox[],
  x: number,
  y: number,
): string | undefined => {
  for (let index = boxes.length - 1; index >= 0; index -= 1) {
    const box = boxes[index];
    if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
      return box.key;
    }
  }
  return undefined;
};
