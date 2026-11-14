/** A conservative guard for QC-only edits. Normal user-directed style changes remain allowed. */
export function rejectQcStyleDrift(original:string, proposed:string):string|undefined {
 const photoreal=/\b(?:photoreal(?:istic)?|ultra[\s-]*realistic|live[\s-]*action|hyper[\s-]*realistic)\b/i;
 const animation=/\b(?:stylized[\s-]*3d|3d[\s-]*animation|cartoon|anime|not[\s-]*photoreal|non[\s-]*photoreal)\b/i;
 const originallyPhotoreal=photoreal.test(original)&&!/not[\s-]*photoreal/i.test(original);
 const originallyAnimated=animation.test(original)&&!originallyPhotoreal;
 if(originallyPhotoreal && (animation.test(proposed)||!photoreal.test(proposed)))
  return 'QC_STYLE_DRIFT';
 if(originallyAnimated && photoreal.test(proposed)&&!animation.test(proposed))
  return 'QC_STYLE_DRIFT';
 return undefined;
}